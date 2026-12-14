package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffSentList
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.staff.GroupMessage
import com.riadah.khotwa.features.staff.NoticeDraft
import com.riadah.khotwa.features.staff.NoticeKinds
import com.riadah.khotwa.features.staff.NoticeStore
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Notices to parents, the sent list and the group message (ios/KhotwaTests/StaffNoticeTests.swift). */
class StaffNoticeTest {
    private val lang = LanguageStore(null, AppLanguage.AR)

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

    private fun student(id: String, phone: String?, grade: String = "الأول", classroom: String = "أ", active: Int? = 1): StaffStudent =
        StaffStudent(id = id, name = "طالب $id", grade = grade, classroom = classroom, guardian = null, phone = phone, active = active, notes = null)

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    private fun requests(): List<Seen> = synchronized(seen) { seen.toList() }

    private fun firstPost(): Seen = requests().first { it.method == "POST" }

    /** A store talking to the test server: a POST gets `post` (status, body), `?id=n1` gets the notice, any other GET the sent list. */
    private fun stubbedStore(post: Pair<Int, String>): NoticeStore {
        synchronized(seen) { seen.clear() }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val method = request.method ?: "GET"
                val query = request.requestUrl?.query
                synchronized(seen) {
                    seen.add(Seen(method, request.requestUrl?.encodedPath ?: "", query, request.body.readUtf8()))
                }
                val (status, body) = when {
                    method == "POST" -> post
                    query?.contains("id=n1") == true -> 200 to noticeN1
                    else -> 200 to staffSentNotices
                }
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return NoticeStore(api, lang, null)
    }

    // MARK: The rules

    @Test
    fun theKindsAreTheWebsitesTen() {
        assertEquals(listOf("attendance", "late", "exit", "behavior", "academic", "health", "meeting", "activity", "commend", "general"), NoticeKinds.categories)
        assertEquals("التأخر", NoticeKinds.label("late", arabic = true))
        assertEquals("Health and safety", NoticeKinds.label("health", arabic = false))
        assertEquals("Invitation to visit the school", NoticeKinds.suggestedTitle("meeting", arabic = false))
        assertEquals("إشعار من المدرسة", NoticeKinds.suggestedTitle("general", arabic = true))
        assertEquals(150, NoticeKinds.studentsMax)
        assertEquals(120, NoticeKinds.titleMax)
        assertEquals(4000, NoticeKinds.bodyMax)
    }

    @Test
    fun theParentNumberRuleMatchesTheWebsite() {
        assertEquals("0501234567", NoticeKinds.parentPhone("0501234567"))
        assertEquals("0501234567", NoticeKinds.parentPhone("+966 50 123 4567"))
        assertEquals("0501234567", NoticeKinds.parentPhone("966501234567"))
        assertEquals("0501234567", NoticeKinds.parentPhone("00966501234567"))
        assertEquals("", NoticeKinds.parentPhone("9660501234567"))
        assertEquals("0501234567", NoticeKinds.parentPhone("05-0123 4567"))
        assertEquals("", NoticeKinds.parentPhone("٠٥٠١٢٣٤٥٦٧٨"))
        assertEquals("0501234567", NoticeKinds.parentPhone("٠٥٠١٢٣٤٥٦٧"))
        assertEquals("", NoticeKinds.parentPhone("0412345678"))
        assertEquals("", NoticeKinds.parentPhone("05012345"))
        assertEquals("", NoticeKinds.parentPhone(null))
        assertEquals("", NoticeKinds.parentPhone("abc"))
    }

    @Test
    fun theStudentListIsActiveNarrowedAndSortedByName() {
        val all = listOf(
            student("ب", phone = "0501111111", grade = "الأول", classroom = "أ"),
            student("أ", phone = "0502222222", grade = "الأول", classroom = "ب"),
            student("ج", phone = "", grade = "الثاني", classroom = "أ"),
            student("د", phone = "0503333333", grade = "الأول", classroom = "أ", active = 0),
        )
        assertEquals("inactive students are left out", listOf("أ", "ب", "ج"), NoticeKinds.shown(all, grade = "", classroom = "", query = "").map { it.id })
        assertEquals(listOf("أ", "ب"), NoticeKinds.shown(all, grade = "الأول", classroom = "", query = "").map { it.id })
        assertEquals(listOf("ب"), NoticeKinds.shown(all, grade = "الأول", classroom = "أ", query = "").map { it.id })
        assertEquals(listOf("ج"), NoticeKinds.shown(all, grade = "", classroom = "", query = "  طالب ج ").map { it.id })
        assertEquals(listOf("الأول", "الثاني"), NoticeKinds.grades(all))
        assertEquals(listOf("أ", "ب"), NoticeKinds.classrooms(all, grade = "الأول"))
        assertEquals(listOf("أ", "ب"), NoticeKinds.classrooms(all, grade = ""))
        assertEquals("no number, no notice; inactive is not counted", 2, NoticeKinds.reachable(all, picked = setOf("أ", "ب", "ج", "د")))
    }

    // MARK: The draft

    @Test
    fun theSuggestedTitleFollowsTheKindUntilItIsTyped() {
        val draft = NoticeDraft(arabic = false)
        assertEquals("Notice from the school", draft.title)
        draft.choose(category = "late", arabic = false)
        assertEquals("Late arrival notice", draft.title)
        draft.writeTitle("Meeting tomorrow")
        draft.choose(category = "health", arabic = false)
        assertEquals("the person's own title stays", "Meeting tomorrow", draft.title)
        assertEquals("health", draft.category)
        draft.writeTitle("   ")
        draft.choose(category = "commend", arabic = true)
        assertEquals("an empty title is suggested again", "شكر وتقدير", draft.title)
    }

    @Test
    fun theDraftIsReadyOnlyWithPeopleAndText() {
        val draft = NoticeDraft(arabic = true)
        assertFalse(draft.ready)
        draft.toggle("s1")
        assertFalse("no text yet", draft.ready)
        draft.writeBody("ab")
        assertFalse("two letters are too few", draft.ready)
        draft.writeBody("اجتماع غدًا")
        assertTrue(draft.ready)
        draft.writeTitle("ab")
        assertFalse(draft.ready)
        draft.writeTitle("عنوان")
        draft.pick((0 until NoticeKinds.studentsMax + 1).map { student(it.toString(), phone = null) })
        assertTrue(draft.tooMany)
        assertFalse(draft.ready)
    }

    @Test
    fun theLimitsAreKeptWhileTyping() {
        val draft = NoticeDraft(arabic = true)
        draft.writeTitle("ع".repeat(200))
        assertEquals(NoticeKinds.titleMax, draft.title.length)
        draft.writeBody("ن".repeat(5000))
        assertEquals(NoticeKinds.bodyMax, draft.body.length)
    }

    @Test
    fun afterASendThePeopleAndTheTextAreClearedButTheKindStays() {
        val draft = NoticeDraft(arabic = true)
        draft.choose(category = "behavior", arabic = true)
        draft.toggle("s1")
        draft.writeBody("نص")
        draft.important = true
        assertEquals("important", draft.priority)
        draft.sentSomething()
        assertTrue(draft.picked.isEmpty())
        assertEquals("", draft.body)
        assertEquals("normal", draft.priority)
        assertEquals("behavior", draft.category)
        assertEquals("إشعار سلوكي", draft.title)
    }

    @Test
    fun choosingAGradeResetsTheClassAndTheIdsAreSorted() {
        val draft = NoticeDraft(arabic = true)
        draft.classroom = "ب"
        draft.choose(grade = "الثاني")
        assertEquals("", draft.classroom)
        draft.toggle("b")
        draft.toggle("a")
        draft.toggle("c")
        draft.toggle("c")
        assertEquals(listOf("a", "b"), draft.ids)
    }

    // MARK: The store

    @Test
    fun theSentListDecodesAndIsAskedForStudentNotices() = runTest {
        val list = KhotwaJson.decodeFromString(StaffSentList.serializer(), staffSentNotices)
        assertEquals(listOf("n1", "n2", "n3"), list.items.map { it.id })
        assertEquals("important", list.items[1].priority)
        assertFalse(list.items[1].parentHasAccount)
        assertTrue(list.items[2].withdrawn)
        val store = stubbedStore(post = 200 to "{}")
        store.loadSent()
        assertEquals(3, store.sent?.size)
        assertEquals("/api/inbox", requests().first().path)
        assertEquals("sent=student", requests().first().query)
    }

    @Test
    fun aSendPostsTheWebsitesBodyAndShowsTheResult() = runTest {
        val store = stubbedStore(
            post = 200 to """{"ok":true,"sent":2,"withoutAccount":1,"skipped":[{"studentId":"s9","name":"خالد","reason":"no_phone"}]}""",
        )
        val done = store.send(studentIDs = listOf("s1", "s3", "s9"), category = "late", priority = "important", title = "  إشعار تأخر ", body = " تأخر اليوم  ")
        assertTrue(done)
        val post = firstPost()
        assertEquals("/api/inbox", post.path)
        val sent = body(post)
        assertEquals("send-student", sent["op"]?.jsonPrimitive?.content)
        val data = sent["data"]?.jsonObject
        assertEquals(listOf("s1", "s3", "s9"), data?.get("studentIds")?.jsonArray?.map { it.jsonPrimitive.content })
        assertEquals("late", data?.get("category")?.jsonPrimitive?.content)
        assertEquals("important", data?.get("priority")?.jsonPrimitive?.content)
        assertEquals("إشعار تأخر", data?.get("title")?.jsonPrimitive?.content)
        assertEquals("تأخر اليوم", data?.get("body")?.jsonPrimitive?.content)
        assertEquals(2, store.result?.sent)
        assertEquals(1, store.result?.withoutAccount)
        assertEquals("no_phone", store.result?.skipped?.firstOrNull()?.reason)
        assertEquals("the sent list was loaded again", 3, store.sent?.size)
        assertFalse(store.sending)
    }

    @Test
    fun aSendThatReachedNobodyIsNotDone() = runTest {
        val store = stubbedStore(
            post = 200 to """{"ok":true,"sent":0,"withoutAccount":0,"skipped":[{"studentId":"s9","name":"خالد","reason":"no_phone"}]}""",
        )
        val done = store.send(studentIDs = listOf("s9"), category = "general", priority = "normal", title = "عنوان", body = "نص")
        assertFalse("the text stays so it can be sent again", done)
        assertEquals(0, store.result?.sent)
    }

    @Test
    fun theServersRefusalIsShownAndNothingIsSentForTooManyOrNoStudents() = runTest {
        val store = stubbedStore(post = 400 to """{"error":"العنوان من 3 إلى 120 حرفاً"}""")
        val done = store.send(studentIDs = listOf("s1"), category = "general", priority = "normal", title = "عنوان", body = "نص")
        assertFalse(done)
        assertEquals("العنوان من 3 إلى 120 حرفاً", store.actionError)
        assertNull(store.result)
        synchronized(seen) { seen.clear() }
        val empty = store.send(studentIDs = emptyList(), category = "general", priority = "normal", title = "عنوان", body = "نص")
        val many = store.send(studentIDs = (0..NoticeKinds.studentsMax).map { it.toString() }, category = "general", priority = "normal", title = "عنوان", body = "نص")
        assertFalse(empty)
        assertFalse(many)
        assertTrue(requests().isEmpty())
    }

    @Test
    fun openingANoticeShowsItsTextAndOpeningItAgainHidesIt() = runTest {
        val store = stubbedStore(post = 200 to "{}")
        store.toggle("n1")
        assertEquals("n1", store.openedID)
        assertEquals("تأخر الطالب اليوم عن الطابور", store.openedBody)
        assertEquals("id=n1", requests().first().query)
        store.toggle("n1")
        assertNull(store.openedID)
    }

    @Test
    fun withdrawingPostsTheIdAndLoadsTheListAgain() = runTest {
        val store = stubbedStore(post = 200 to """{"ok":true}""")
        val done = store.withdraw("n1")
        assertTrue(done)
        val sent = body(firstPost())
        assertEquals("withdraw", sent["op"]?.jsonPrimitive?.content)
        assertEquals("n1", sent["data"]?.jsonObject?.get("id")?.jsonPrimitive?.content)
        assertEquals(3, store.sent?.size)
        assertNull(store.withdrawing)
    }

    @Test
    fun aFailedWithdrawalKeepsTheListAndShowsTheMessage() = runTest {
        val store = stubbedStore(post = 403 to """{"error":"غير مسموح"}""")
        val done = store.withdraw("n1")
        assertFalse(done)
        assertEquals("غير مسموح", store.actionError)
    }

    // MARK: The group message

    @Test
    fun theNumberRuleIsTheWebsitesOnTheSameInputs() {
        // Expected values were produced by running lib/group-message.ts on these inputs.
        val expected = listOf(
            "0501234567" to "966501234567", "+966501234567" to "966501234567", "966501234567" to "966501234567",
            "00966501234567" to "966501234567", "501234567" to "966501234567", "٠٥٠١٢٣٤٥٦٧" to "966501234567",
            "05012345" to "", "0412345678" to "", "+971501234567" to "971501234567", "00971501234567" to "971501234567",
            "0096650123456" to "", "966401234567" to "", "+966 50 123 4567" to "966501234567", "050-123-4567" to "966501234567",
            "abc" to "", "" to "", "  0501234567  " to "966501234567", "9660501234567" to "966501234567",
            "1234567890" to "1234567890", "0" to "", "0012345678" to "", "+1 (415) 555-2671" to "14155552671",
            "96650123456789" to "", "٠٠٩٦٦٥٠١٢٣٤٥٦٧" to "966501234567",
        )
        for ((input, output) in expected) {
            assertEquals("input: $input", output, GroupMessage.phone(input))
        }
    }

    @Test
    fun siblingsShareOneNumberAndTheOthersAreListedForReview() {
        val all = listOf(
            student("a", phone = "0501234567"), student("b", phone = "+966501234567"), student("c", phone = ""),
            student("d", phone = "0412345678"), student("e", phone = "+971501234567"), student("f", phone = "0509999999"),
            student("g", phone = "0501234567", active = 0),
        )
        val result = GroupMessage.recipients(all, picked = setOf("a", "b", "c", "d", "e", "f", "g"))
        assertEquals("inactive students are not chosen", listOf("a", "b", "c", "d", "e", "f"), result.selected.map { it.id })
        assertEquals(listOf("966501234567", "971501234567", "966509999999"), result.recipients.map { it.phone })
        assertEquals(listOf("a", "b"), result.recipients[0].students.map { it.id })
        assertEquals(listOf("c"), result.missing.map { it.id })
        assertEquals(listOf("d"), result.invalid.map { it.id })
        assertEquals(1, result.duplicates)
        assertEquals("0501234567\n+971501234567\n0509999999", GroupMessage.numbers(result.recipients, format = "local", separator = "\n"))
        assertEquals("+966501234567, +971501234567, +966509999999", GroupMessage.numbers(result.recipients, format = "international", separator = ", "))
        assertEquals("", GroupMessage.numbers(emptyList(), format = "local", separator = "\n"))
    }

    @Test
    fun theGroupListCanShowOnlyTheChosen() {
        val all = listOf(student("a", phone = "0501234567"), student("b", phone = "0502222222"), student("c", phone = ""))
        assertEquals(3, GroupMessage.visible(all, grade = "", classroom = "", query = "", onlyPicked = false, picked = setOf("b")).size)
        assertEquals(listOf("b"), GroupMessage.visible(all, grade = "", classroom = "", query = "", onlyPicked = true, picked = setOf("b")).map { it.id })
        assertEquals(listOf("\n", ", ", "; "), GroupMessage.separators)
        assertEquals(5000, GroupMessage.messageMax)
    }

    companion object {
        private val staffSentNotices = """
        {"items":[
          {"id":"n1","category":"late","priority":"normal","title":"إشعار تأخر","preview":"تأخر الطالب اليوم","studentId":"s1","studentName":"سارة أحمد","senderName":"وكيل","createdAt":"2026-12-10T06:00:00.000Z","withdrawn":false,"read":true,"parentHasAccount":true},
          {"id":"n2","category":"general","priority":"important","title":"إشعار من المدرسة","preview":"اجتماع","studentId":"s3","studentName":"خالد علي","senderName":"وكيل","createdAt":"2026-12-09T06:00:00.000Z","withdrawn":false,"read":false,"parentHasAccount":false},
          {"id":"n3","category":"commend","priority":"normal","title":"شكر وتقدير","preview":"أحسنت","studentId":"s1","studentName":"سارة أحمد","senderName":"وكيل","createdAt":"2026-12-08T06:00:00.000Z","withdrawn":true,"read":false,"parentHasAccount":true}]}
        """.trimIndent()

        private const val noticeN1 =
            """{"item":{"id":"n1","kind":"student","category":"late","priority":"normal","title":"إشعار تأخر","body":"تأخر الطالب اليوم عن الطابور","studentName":"سارة أحمد","schoolName":"مدرسة","createdAt":"2026-12-10T06:00:00.000Z","read":true},"withdrawn":false}"""
    }
}
