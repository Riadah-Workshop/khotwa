package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffMovement
import com.riadah.khotwa.core.StaffMovementList
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.staff.MovementDraft
import com.riadah.khotwa.features.staff.Movements
import com.riadah.khotwa.features.staff.MovementsStore
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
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
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.UUID

/** «القبول والنقل»: the rules, the shared text and the store (ios/KhotwaTests/MovementsTests.swift). */
class MovementsTest {
    private val ar = LanguageStore(null, AppLanguage.AR)
    private val en = LanguageStore(null, AppLanguage.EN)

    private lateinit var server: MockWebServer
    private val seen = mutableListOf<Seen>()

    private class Seen(val method: String, val path: String, val query: String?, val body: String)

    @Before
    fun start() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    private fun student(id: String, name: String, grade: String = "الصف الأول", classroom: String = "أ"): StaffStudent =
        StaffStudent(id = id, name = name, grade = grade, classroom = classroom, guardian = null, phone = null, active = 1, notes = null)

    private fun rows(): List<StaffMovement> = KhotwaJson.decodeFromString(StaffMovementList.serializer(), staffMovements).rows

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    /** A store talking to the test server: a GET gets the fixture, a POST gets `post` (status, body). */
    private fun stubbedStore(post: Pair<Int, String>): MovementsStore {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val method = request.method ?: "GET"
                synchronized(seen) {
                    seen.add(Seen(method, request.requestUrl?.encodedPath ?: "", request.requestUrl?.query, request.body.readUtf8()))
                }
                val (status, body) = if (method == "POST") post else 200 to staffMovements
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return MovementsStore(api, ar, null)
    }

    // MARK: The rules

    @Test
    fun theListDecodes() {
        val list = rows()
        assertEquals(listOf("outgoing", "admission", "incoming"), list.map { it.kind })
        assertEquals(listOf("documents", "official"), list[0].checks)
        assertEquals(2, list[0].revision)
        assertEquals("", list[1].studentId)
    }

    @Test
    fun theListIsFilteredByKindStatusAndWords() {
        val list = rows()
        assertEquals(3, Movements.filtered(list, kind = "", status = "", query = "").size)
        assertEquals(listOf("ليلى علي"), Movements.filtered(list, kind = "incoming", status = "", query = "").map { it.name })
        assertEquals(listOf("عمر خالد"), Movements.filtered(list, kind = "", status = "new", query = "").map { it.name })
        assertEquals("the other school is searched too", listOf("سارة أحمد"), Movements.filtered(list, kind = "", status = "", query = " النور ").map { it.name })
        assertEquals(
            "name, grade, class and school are searched as one text",
            listOf("ليلى علي"),
            Movements.filtered(list, kind = "", status = "", query = "الثالث ب").map { it.name },
        )
        assertTrue(Movements.filtered(list, kind = "admission", status = "completed", query = "").isEmpty())
        assertEquals(1, Movements.count(list, status = "progress"))
        assertEquals(0, Movements.count(list, status = "cancelled"))
    }

    @Test
    fun theStudentsOfferedForLinkingAreTheFirstFortyThatMatch() {
        val all = (0 until 60).map { student(it.toString(), name = "طالب $it") } + student("x", name = "منى", grade = "الصف الثاني", classroom = "ب")
        assertEquals(40, Movements.matches(all, words = "").size)
        assertEquals(40, Movements.matches(all, words = "  ").size)
        assertEquals(listOf("x"), Movements.matches(all, words = "منى").map { it.id })
        assertEquals("grade and class are part of the text", listOf("x"), Movements.matches(all, words = "الثاني ب").map { it.id })
        assertTrue(Movements.matches(all, words = "غير موجود").isEmpty())
    }

    @Test
    fun aDayMustBeARealDayBetween2020And2100() {
        for (good in listOf("2026-12-11", "2020-01-01", "2100-12-31", "2028-02-29")) assertTrue(good, Movements.validDay(good))
        for (bad in listOf("2026-02-30", "2019-12-31", "2101-01-01", "2026-1-1", "2026/12/11", "", "٢٠٢٦-١٢-١١", "2026-13-01", "2027-02-29")) {
            assertFalse(bad, Movements.validDay(bad))
        }
    }

    @Test
    fun theRequestIsCheckedBeforeItIsSent() {
        val draft = MovementDraft.new(kind = "incoming", responsible = "وكيل", today = "2026-12-11")
        assertNotNull("no name yet", Movements.problem(draft, arabic = false))
        draft.name = "عمر"
        assertEquals("a transfer names the other school", "حدد المدرسة الأخرى", Movements.problem(draft, arabic = true))
        assertEquals("Name the other school", Movements.problem(draft, arabic = false))
        draft.school = "مدرسة الأمل"
        assertNull(Movements.problem(draft, arabic = true))
        draft.status = "completed"
        assertEquals("أكمل قائمة التحقق قبل إغلاق الطلب", Movements.problem(draft, arabic = true))
        for (check in Movements.checks) draft.toggle(check)
        assertNull("a completed request has all four steps", Movements.problem(draft, arabic = true))
        val out = MovementDraft.new(kind = "outgoing", responsible = "", today = "2026-12-11")
        out.name = "سارة"
        out.school = "مدرسة النور"
        assertEquals("a transfer out needs a directory student", "اختر الطالب من دليل خطوة", Movements.problem(out, arabic = true))
        out.link(student("s1", name = "سارة أحمد"))
        assertNull(Movements.problem(out, arabic = true))
        val admission = MovementDraft.new(kind = "admission", responsible = "", today = "2026-12-11")
        admission.name = "ع"
        assertNotNull("a name has at least two letters", Movements.problem(admission, arabic = true))
        admission.name = "عمر"
        assertNull("an admission needs no other school", Movements.problem(admission, arabic = true))
        admission.date = "2026-02-30"
        assertEquals("راجع التاريخ", Movements.problem(admission, arabic = true))
    }

    @Test
    fun aNewDraftAndLinkingAStudent() {
        val draft = MovementDraft.new(kind = "outgoing", responsible = "وكيل", today = "2026-12-11")
        assertEquals(0, draft.revision)
        assertEquals("new", draft.status)
        assertEquals("2026-12-11", draft.date)
        assertEquals("وكيل", draft.responsible)
        assertEquals("the id is a UUID, as the route requires", draft.id, UUID.fromString(draft.id).toString())
        assertNotEquals(draft.id, MovementDraft.new(kind = "outgoing", responsible = "", today = "2026-12-11").id)
        draft.link(student("s1", name = "سارة أحمد", grade = "الصف الأول", classroom = "أ"))
        assertEquals(listOf("s1", "سارة أحمد", "الصف الأول", "أ"), listOf(draft.studentId, draft.name, draft.grade, draft.classroom))
        draft.link(null)
        assertEquals(listOf("", "", "", ""), listOf(draft.studentId, draft.name, draft.grade, draft.classroom))
    }

    @Test
    fun whatIsSentIsTrimmedAndTheChecksKeepTheWebsitesOrder() {
        val draft = MovementDraft.new(kind = "admission", responsible = " وكيل ", today = "2026-12-11")
        draft.name = "  عمر خالد "
        draft.notes = " ملاحظة \n"
        draft.toggle("family")
        draft.toggle("documents")
        draft.toggle("family")
        draft.toggle("official")
        val row = draft.row
        assertEquals("عمر خالد", row.name)
        assertEquals("ملاحظة", row.notes)
        assertEquals("وكيل", row.responsible)
        assertEquals(listOf("documents", "official"), row.checks)
    }

    @Test
    fun theSharedTextHasTheWebsitesColumnsAndAChecklistForOneRequest() {
        val list = rows()
        val many = Movements.report(list, school = "مدرسة الاختبار", today = "2026-12-11", lang = en)
        assertTrue(many.startsWith("مدرسة الاختبار\nAdmissions and transfers\n2026-12-11 · 3 requests"))
        assertTrue(many.contains("Transfer out · 2026-12-08 · In progress"))
        assertFalse("the checklist is only for a single request", many.contains("✓"))
        assertTrue(many.endsWith("Internal tracking record — not an official transfer approval."))
        val one = Movements.report(listOf(list[0]), school = "", today = "2026-12-11", lang = en)
        assertTrue(one.contains("✓ Review required documents"))
        assertTrue(one.contains("□ Receive / hand over student file"))
        assertTrue("no school line when there is no school name", one.startsWith("Admissions and transfers\n"))
    }

    // MARK: The store

    @Test
    fun loadingAsksForTheRequests() = runTest {
        val store = stubbedStore(200 to "{}")
        store.load()
        assertEquals(3, store.rows?.size)
        assertEquals("/api/student-movements", seen.first().path)
        assertNull(seen.first().query)
    }

    @Test
    fun savingSendsTheWholeRequestAndPutsItFirst() = runTest {
        val saved = """{"row":{"id":"6f1f8c0e-0000-4000-8000-000000000009","revision":1,"studentId":"","name":"عمر","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-11","school":"","responsible":"وكيل","status":"new","checks":[],"notes":""}}"""
        val store = stubbedStore(200 to saved)
        store.load()
        val draft = MovementDraft.new(kind = "admission", responsible = "وكيل", today = "2026-12-11")
        draft.name = "عمر"
        draft.grade = "الصف الثاني"
        val done = store.save(draft)
        assertTrue(done)
        val post = seen.first { it.method == "POST" }
        assertEquals("/api/student-movements", post.path)
        val sent = body(post)
        assertEquals(
            setOf("id", "revision", "studentId", "name", "grade", "classroom", "kind", "date", "school", "responsible", "status", "checks", "notes"),
            sent.keys,
        )
        assertEquals("0", sent["revision"]?.jsonPrimitive?.content)
        assertEquals("admission", sent["kind"]?.jsonPrimitive?.content)
        assertEquals(0, sent["checks"]?.jsonArray?.size)
        assertEquals(4, store.rows?.size)
        assertEquals("عمر", store.rows?.first()?.name)
        assertEquals("تم حفظ الطلب.", store.notice)
        assertFalse(store.saving)
    }

    @Test
    fun savingAChangedRequestReplacesTheOldRow() = runTest {
        val list = rows()
        val edited = MovementDraft(list[1])
        edited.status = "progress"
        val answer = """{"row":{"id":"6f1f8c0e-0000-4000-8000-000000000002","revision":2,"studentId":"","name":"عمر خالد","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-10","school":"","responsible":"وكيل","status":"progress","checks":[],"notes":""}}"""
        val store = stubbedStore(200 to answer)
        store.load()
        val done = store.save(edited)
        assertTrue(done)
        assertEquals("the same request is replaced, not added", 3, store.rows?.size)
        assertEquals("6f1f8c0e-0000-4000-8000-000000000002", store.rows?.first()?.id)
        assertEquals("progress", store.rows?.first()?.status)
        val sent = body(seen.first { it.method == "POST" })
        assertEquals("the revision the row was read at", "1", sent["revision"]?.jsonPrimitive?.content)
    }

    @Test
    fun aConflictShowsTheServersMessageAndLoadsTheListAgain() = runTest {
        val store = stubbedStore(409 to """{"error":"تغير السجل. حدّث القائمة ثم أعد فتح الطلب"}""")
        store.load()
        val draft = MovementDraft.new(kind = "admission", responsible = "", today = "2026-12-11")
        draft.name = "عمر"
        val done = store.save(draft)
        assertFalse(done)
        assertEquals("تغير السجل. حدّث القائمة ثم أعد فتح الطلب", store.actionError)
        assertEquals("the list was loaded again", 2, seen.count { it.method == "GET" })
        assertNull(store.notice)
    }

    @Test
    fun anotherRefusalDoesNotReload() = runTest {
        val store = stubbedStore(400 to """{"error":"راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق."}""")
        store.load()
        val draft = MovementDraft.new(kind = "admission", responsible = "", today = "2026-12-11")
        draft.name = "عمر"
        val done = store.save(draft)
        assertFalse(done)
        assertEquals("راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق.", store.actionError)
        assertEquals(1, seen.count { it.method == "GET" })
    }

    companion object {
        private val staffMovements = """
        {"rows":[
          {"id":"6f1f8c0e-0000-4000-8000-000000000001","revision":2,"studentId":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","kind":"outgoing","date":"2026-12-08","school":"مدرسة النور","responsible":"وكيل","status":"progress","checks":["documents","official"],"notes":"ينتظر ملف الطالب"},
          {"id":"6f1f8c0e-0000-4000-8000-000000000002","revision":1,"studentId":"","name":"عمر خالد","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-10","school":"","responsible":"وكيل","status":"new","checks":[],"notes":""},
          {"id":"6f1f8c0e-0000-4000-8000-000000000003","revision":3,"studentId":"","name":"ليلى علي","grade":"الصف الثالث","classroom":"ب","kind":"incoming","date":"2026-11-30","school":"مدرسة الأمل","responsible":"وكيل","status":"completed","checks":["documents","official","file","family"],"notes":""}]}
        """.trimIndent()
    }
}
