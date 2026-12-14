package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffLeaveList
import com.riadah.khotwa.features.staff.LeaveReviewStore
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.CookieJar
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Leave requests from parents, the school's side (ios/KhotwaTests/StaffLeaveTests.swift). */
class StaffLeaveTest {
    // The notices the store writes are Arabic here.
    private val lang = LanguageStore(null, AppLanguage.AR)

    private lateinit var server: MockWebServer
    private val seen = mutableListOf<Seen>()

    private class Seen(val method: String, val path: String, val query: String?, val body: String)

    /** What the test server answers: (method, query) to (status, body). Tests may swap it midway. */
    @Volatile
    private var handler: (String, String?) -> Pair<Int, String> = { _, _ -> 200 to "{}" }

    @Before
    fun start() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val method = request.method ?: "GET"
                val query = request.requestUrl?.query
                synchronized(seen) {
                    seen.add(Seen(method, request.requestUrl?.encodedPath ?: "", query, request.body.readUtf8()))
                }
                val (status, body) = handler(method, query)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    private fun stubbedStore(): LeaveReviewStore {
        synchronized(seen) { seen.clear() }
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return LeaveReviewStore(api, lang, null)
    }

    private fun answers(post: Pair<Int, String>) {
        handler = { method, query ->
            when {
                method == "POST" -> post
                query?.contains("count=1") == true -> 200 to """{"pending":2}"""
                else -> 200 to staffLeaves
            }
        }
    }

    private fun requests(): List<Seen> = synchronized(seen) { seen.toList() }

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    @Test
    fun theListDecodes() {
        val list = KhotwaJson.decodeFromString(StaffLeaveList.serializer(), staffLeaves)
        assertEquals(2, list.counts.pending)
        assertEquals(listOf("l1", "l2"), list.requests.map { it.id })
        assertEquals("", list.requests[0].decidedAt)
        assertEquals("وكيل", list.requests[1].decidedBy)
        assertEquals("بالسلامة", list.requests[1].note)
    }

    @Test
    fun loadingAsksForTheWaitingRequestsFirstAndKeepsTheCount() = runTest {
        val store = stubbedStore()
        answers(post = 200 to "{}")
        store.load()
        assertEquals(2, store.list?.requests?.size)
        assertEquals(2, store.pending)
        assertEquals("/api/leave", requests().first().path)
        assertEquals("status=pending", requests().first().query)
    }

    @Test
    fun choosingAnotherStatusAsksForIt() = runTest {
        val store = stubbedStore()
        answers(post = 200 to "{}")
        store.load()
        store.select("approved")
        assertEquals("approved", store.filter)
        assertEquals("status=approved", requests().last().query)
        val before = requests().size
        store.select("approved")
        store.select("nonsense")
        assertEquals("the same or an unknown status asks nothing", before, requests().size)
        assertEquals("approved", store.filter)
    }

    @Test
    fun theMenuCountIsAskedQuietly() = runTest {
        val store = stubbedStore()
        answers(post = 200 to "{}")
        store.loadCount()
        assertEquals(2, store.pending)
        assertEquals("count=1", requests().first().query)
        handler = { _, _ -> 503 to "" }
        store.loadCount()
        assertEquals("a failure keeps the number and shows nothing", 2, store.pending)
        assertNull(store.loadError)
    }

    @Test
    fun approvingSendsTheTopLevelBodyAndShowsTheNotice() = runTest {
        val store = stubbedStore()
        answers(post = 200 to """{"ok":true,"status":"approved","notified":true}""")
        store.load()
        val done = store.decide("l1", decision = "approved", note = "  بالسلامة  ")
        assertTrue(done)
        val post = requests().first { it.method == "POST" }
        val sent = body(post)
        assertEquals("decide", sent["op"]?.jsonPrimitive?.content)
        assertEquals("l1", sent["id"]?.jsonPrimitive?.content)
        assertEquals("approved", sent["decision"]?.jsonPrimitive?.content)
        assertEquals("بالسلامة", sent["note"]?.jsonPrimitive?.content)
        assertNull("the route reads the keys at the top level", sent["data"])
        assertEquals("/api/leave", post.path)
        assertEquals("تمت الموافقة وأُرسل إشعار لولي الأمر.", store.notice)
        assertEquals("the list was loaded again", 2, requests().count { it.method == "GET" })
        assertNull(store.busy)
    }

    @Test
    fun decliningAndAnUndeliveredNotice() = runTest {
        val store = stubbedStore()
        answers(post = 200 to """{"ok":true,"status":"declined","notified":true}""")
        store.decide("l1", decision = "declined", note = "")
        assertEquals("تم الرفض وأُرسل إشعار لولي الأمر.", store.notice)
        answers(post = 200 to """{"ok":true,"status":"approved","notified":false}""")
        store.decide("l1", decision = "approved", note = "")
        assertEquals("حُفظ القرار، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.", store.notice)
    }

    @Test
    fun anAlreadyAnsweredRequestShowsTheServersMessageAndReloads() = runTest {
        val store = stubbedStore()
        answers(post = 409 to """{"error":"تم الرد على هذا الطلب مسبقًا"}""")
        val done = store.decide("l1", decision = "approved", note = "")
        assertFalse(done)
        assertEquals("تم الرد على هذا الطلب مسبقًا", store.actionError)
        assertNull(store.notice)
        assertEquals("what the server holds is shown again", 1, requests().count { it.method == "GET" })
    }

    @Test
    fun onlyApproveAndDeclineAreSent() = runTest {
        val store = stubbedStore()
        answers(post = 200 to "{}")
        val done = store.decide("l1", decision = "cancelled", note = "")
        assertFalse(done)
        assertTrue(requests().isEmpty())
    }

    companion object {
        private val staffLeaves = """
        {"counts":{"pending":2,"approved":1,"declined":0,"cancelled":1},
         "requests":[
           {"id":"l1","studentId":"s1","studentName":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","date":"2026-12-14","reason":"موعد طبي","status":"pending","createdAt":"2026-12-11T05:00:00.000Z","decidedAt":"","decidedBy":"","note":""},
           {"id":"l2","studentId":"s2","studentName":"منى خالد","grade":"الأول","classroom":"أ","phone":"","date":"2026-12-10","reason":"سفر","status":"approved","createdAt":"2026-12-09T05:00:00.000Z","decidedAt":"2026-12-10T06:00:00.000Z","decidedBy":"وكيل","note":"بالسلامة"}]}
        """.trimIndent()
    }
}
