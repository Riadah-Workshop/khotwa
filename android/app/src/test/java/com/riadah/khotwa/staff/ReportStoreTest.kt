package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.features.staff.PeriodPick
import com.riadah.khotwa.features.staff.ReportLogic
import com.riadah.khotwa.features.staff.ReportPeriod
import com.riadah.khotwa.features.staff.ReportScope
import com.riadah.khotwa.features.staff.ReportStore
import kotlinx.coroutines.test.runTest
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** «تقارير الحضور والغياب»: the store against a test server (ios/KhotwaTests/ReportStoreTests.swift). */
class ReportStoreTest {
    private lateinit var server: MockWebServer
    private val seen = mutableListOf<HttpUrl>()

    /** What the test server answers: (status, body) for each request's address. */
    @Volatile
    private var handler: (HttpUrl) -> Pair<Int, String> = { 200 to "{}" }

    @Before
    fun start() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val url = request.requestUrl ?: return MockResponse().setResponseCode(500)
                synchronized(seen) { seen.add(url) }
                val (status, body) = handler(url)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    private fun stubbedStore(): ReportStore {
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        synchronized(seen) { seen.clear() }
        return ReportStore(api, LanguageStore(null, AppLanguage.AR), null)
    }

    private fun last(): HttpUrl? = synchronized(seen) { seen.lastOrNull() }

    private fun answers() {
        handler = { url ->
            val query = url.query ?: ""
            when {
                url.queryParameter("op") == "setup" -> 200 to ReportFixtures.reportSetup
                url.queryParameter("op") == "students" ->
                    200 to """{"students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"}]}"""
                else -> 200 to (if (query.contains("mode=brief")) ReportFixtures.reportBrief else ReportFixtures.reportDetail)
            }
        }
    }

    private fun loaded(store: ReportStore): ReportSetup {
        val setup = store.setup
        assertNotNull(setup)
        return setup ?: error("no setup")
    }

    private fun thisMonth(setup: ReportSetup): ReportPeriod {
        val period = ReportLogic.resolve(PeriodPick(), setup.today, setup.calendar)
        assertNotNull(period)
        return period ?: error("no period")
    }

    @Test
    fun theSetupAndAReportLoadFromTheReportAddress() = runTest {
        val store = stubbedStore()
        answers()
        store.loadSetup()
        val setup = loaded(store)
        assertEquals(2, setup.grades.size)
        assertEquals("setup", last()?.queryParameter("op"))
        assertEquals("/api/attendance-report", last()?.encodedPath)
        val period = thisMonth(setup)
        store.loadReport(ReportLogic.reportQuery(period, "detail", ReportScope(grades = listOf("الصف الأول")), setup))
        val asked = last()
        assertEquals(
            listOf("2026-12-01", "2026-12-11", "detail", "الصف الأول"),
            listOf(asked?.queryParameter("from"), asked?.queryParameter("to"), asked?.queryParameter("mode"), asked?.queryParameter("grades")),
        )
        assertEquals(2, store.report?.students?.size)
        assertNull(store.reportError)
        assertFalse(store.refreshing)
    }

    @Test
    fun aBriefReportComesBackWithoutStudents() = runTest {
        val store = stubbedStore()
        answers()
        store.loadSetup()
        val setup = loaded(store)
        val period = thisMonth(setup)
        store.loadReport(ReportLogic.reportQuery(period, "brief", ReportScope(), setup))
        assertEquals("brief", store.report?.mode)
        assertNull(store.report?.students)
        assertNull(last()?.queryParameter("students"))
    }

    @Test
    fun aFailedReportKeepsWhatWasOnScreenAndSaysWhy() = runTest {
        val store = stubbedStore()
        answers()
        store.loadSetup()
        val setup = loaded(store)
        val period = thisMonth(setup)
        val items = ReportLogic.reportQuery(period, "detail", ReportScope(), setup)
        store.loadReport(items)
        handler = { 400 to """{"error":"تاريخ البداية والنهاية غير صحيحين"}""" }
        store.loadReport(items)
        assertEquals("تاريخ البداية والنهاية غير صحيحين", store.reportError)
        assertNotNull("the report loaded before stays", store.report)
        assertFalse(store.refreshing)
        answers()
        store.loadReport(items)
        assertNull("a good answer clears the message", store.reportError)
    }

    @Test
    fun clearingTheReportEmptiesTheScreen() = runTest {
        val store = stubbedStore()
        answers()
        store.loadSetup()
        val setup = loaded(store)
        val period = thisMonth(setup)
        store.loadReport(ReportLogic.reportQuery(period, "detail", ReportScope(), setup))
        store.clearReport()
        assertNull(store.report)
        assertNull(store.reportError)
    }

    @Test
    fun theStudentFinderNeedsTwoLetters() = runTest {
        val store = stubbedStore()
        answers()
        store.search("س")
        assertTrue(store.found.isEmpty())
        assertTrue("one letter asks nothing", synchronized(seen) { seen.isEmpty() })
        store.search("  سا ")
        assertEquals(listOf("سارة أحمد"), store.found.map { it.name })
        val asked = last()
        assertEquals(listOf("students", "سا"), listOf(asked?.queryParameter("op"), asked?.queryParameter("q")))
        store.search("س".repeat(ReportLogic.searchMax + 1))
        assertTrue("a text longer than the route allows asks nothing", store.found.isEmpty())
        assertEquals(1, synchronized(seen) { seen.size })
    }

    @Test
    fun aSetupThatFailsCanBeTriedAgain() = runTest {
        val store = stubbedStore()
        handler = { 503 to "" }
        store.loadSetup()
        assertNull(store.setup)
        assertNotNull(store.loadError)
        answers()
        store.loadSetup()
        assertNotNull(store.setup)
        assertNull(store.loadError)
    }
}
