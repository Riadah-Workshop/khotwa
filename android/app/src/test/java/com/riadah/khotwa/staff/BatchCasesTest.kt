package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffBatchSaved
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.staff.BatchCasePayload
import com.riadah.khotwa.features.staff.BatchCaseDraft
import com.riadah.khotwa.features.staff.BatchCases
import com.riadah.khotwa.features.staff.BatchOutcome
import com.riadah.khotwa.features.staff.CaseKinds
import com.riadah.khotwa.features.staff.StaffStore
import com.riadah.khotwa.features.staff.saveBatch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.Instant
import java.util.UUID

/**
 * «التسجيل الجماعي»: the group's rules and the request it sends (ios/KhotwaTests/BatchCasesTests.swift). The sample requests were run
 * through the website's own `batchCaseSchema` (lib/batch-late.ts) and the summaries are what its `summarizeExtra` writes.
 */
class BatchCasesTest {
    private val requestID = "3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"

    /** 07:30 in Riyadh on Friday 2026-12-11. */
    private val now: Instant = DateText.instant("2026-12-11T04:30:00.000Z") ?: Instant.EPOCH

    private val ar = LanguageStore(null, AppLanguage.AR)
    private val en = LanguageStore(null, AppLanguage.EN)

    private lateinit var server: MockWebServer
    private val seen = mutableListOf<Seen>()

    private class Seen(val method: String, val path: String, val body: String)

    @Before
    fun start() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    private fun roster(): StaffData = KhotwaJson.decodeFromString(StaffData.serializer(), rosterJSON)

    private fun requests(): List<Seen> = synchronized(seen) { seen.toList() }

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    /** A store talking to the test server: `handler` answers every request (by method) with (status, body). */
    private fun stubbedStore(handler: (String) -> Pair<Int, String>): StaffStore {
        synchronized(seen) { seen.clear() }
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val method = request.method ?: "GET"
                synchronized(seen) {
                    seen.add(Seen(method, request.requestUrl?.encodedPath ?: "", request.body.readUtf8()))
                }
                val (status, body) = handler(method)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return StaffStore(api, ar, null)
    }

    private fun json(payload: BatchCasePayload): JsonObject =
        Json.parseToJsonElement(KhotwaJson.encodeToString(BatchCasePayload.serializer(), payload)).jsonObject

    /** The body the website expects, written out as JSON. */
    private fun expected(
        studentIds: List<String>,
        type: String,
        extra: Map<String, String>,
        details: String,
        action: String,
        followStatus: String,
    ): JsonObject = JsonObject(
        mapOf(
            "requestId" to JsonPrimitive(requestID),
            "studentIds" to JsonArray(studentIds.map { JsonPrimitive(it) }),
            "type" to JsonPrimitive(type),
            "occurredAt" to JsonPrimitive("2026-12-11T04:30:00.000Z"),
            "extra" to JsonObject(extra.mapValues { JsonPrimitive(it.value) }),
            "details" to JsonPrimitive(details),
            "action" to JsonPrimitive(action),
            "followStatus" to JsonPrimitive(followStatus),
        ),
    )

    // MARK: The kinds and the starting values

    @Test
    fun aGroupCanBeAnyKindButAnIncident() {
        assertEquals(8, BatchCases.types.size)
        assertFalse(BatchCases.types.contains(CaseKinds.incident))
        assertEquals(CaseKinds.types.filter { it != "الوقائع والإسعافات" }, BatchCases.types)
        assertEquals(200, BatchCases.studentsMax)
    }

    @Test
    fun theGroupWordingOfTheActionIsThePlural() {
        assertEquals("تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم", BatchCases.defaultAction("التأخر الصباحي"))
        assertEquals("تسجيل التأخر والسماح للطلاب بدخول الحصة", BatchCases.defaultAction("التأخر عن دخول الحصة"))
        assertEquals("اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور", BatchCases.defaultAction("الاستئذان"))
        assertEquals("", BatchCases.defaultAction("الملاحظات"))
        assertEquals("", BatchCases.defaultAction("المخالفات السلوكية"))
    }

    @Test
    fun aNewGroupIsMorningLatenessStartingNow() {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        assertEquals("التأخر الصباحي", draft.type)
        assertEquals(mapOf("arrivalTime" to "07:30", "schoolStartTime" to "07:15"), draft.shared.extra)
        assertEquals("تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم", draft.shared.action)
        assertEquals("none", draft.shared.followStatus)
        assertEquals(emptyList<String>(), draft.studentIds)
        assertEquals("2026-12-11", draft.day)
        assertEquals(requestID, draft.requestId)
    }

    @Test
    fun aRequestIdIsALowercaseUUID() {
        val id = BatchCaseDraft.makeRequestID()
        assertEquals(36, id.length)
        assertEquals(id, id.lowercase())
        assertEquals(id, UUID.fromString(id).toString())
        assertNotEquals(id, BatchCaseDraft.makeRequestID())
    }

    @Test
    fun anotherKindStartsOverAndClearsTheStudents() {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.answer("reason", "عارض صحي")
        draft.start(type = "الملاحظات", now = now)
        assertEquals(emptyList<String>(), draft.studentIds)
        assertEquals(emptyMap<String, String>(), draft.shared.extra)
        assertEquals("", draft.shared.action)
        draft.start(type = "التأخر عن دخول الحصة", now = now)
        assertEquals(mapOf("lateTime" to "07:30", "entryTime" to "07:30"), draft.shared.extra)
        assertEquals("تسجيل التأخر والسماح للطلاب بدخول الحصة", draft.shared.action)
        assertEquals("the request id only changes after a save", requestID, draft.requestId)
    }

    @Test
    fun choosingTheSameKindAgainChangesNothing() {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        draft.studentIds = listOf("s1")
        draft.shared.answer("reason", "عارض صحي")
        val before = draft.edited {}
        draft.start(type = "التأخر الصباحي", now = now)
        assertEquals(before, draft)
    }

    @Test
    fun anotherDayClearsTheStudentsButTheSameTimeDoesNot() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.studentIds = listOf("s1", "s2")
        draft.move(to = now)
        assertEquals(listOf("s1", "s2"), draft.studentIds)
        draft.move(to = now.minusSeconds(86_400))
        assertEquals(emptyList<String>(), draft.studentIds)
        assertEquals("2026-12-10", draft.day)
    }

    @Test
    fun afterASaveTheGroupIsEmptyAndHasANewRequestId() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.studentIds = listOf("s1")
        draft.shared.answer("reason", "ازدحام الطريق")
        draft.finish()
        assertEquals(emptyList<String>(), draft.studentIds)
        assertNotEquals(requestID, draft.requestId)
        assertEquals("the shared answers stay for the next group", "ازدحام الطريق", draft.shared.extra["reason"])
    }

    // MARK: What is missing

    @Test
    fun whatIsMissingIsSaidInTheWebsitesOrder() {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        assertEquals("حدد الطلاب أولًا", draft.problem(ar, now = now))
        draft.studentIds = listOf("s1")
        assertEquals("أكمل: سبب التأخر", draft.problem(ar, now = now))
        draft.shared.answer("reason", "ازدحام الطريق")
        assertNull(draft.problem(ar, now = now))
        draft.start(type = "الملاحظات", now = now)
        draft.studentIds = listOf("s1")
        assertEquals("اكتب تفاصيل الحالة", draft.problem(ar, now = now))
        draft.shared.details = "ملاحظة"
        assertEquals("اكتب الإجراء المتخذ", draft.problem(ar, now = now))
        draft.shared.action = "توجيه"
        assertNull(draft.problem(ar, now = now))
    }

    @Test
    fun aFutureTimeIsRefusedAndTheWordsFollowTheLanguage() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.studentIds = listOf("s1")
        draft.shared.answer("reason", "عارض صحي")
        draft.shared.occurredAt = now.plusSeconds(600)
        assertEquals("The case cannot be dated in the future", draft.problem(en, now = now))
        draft.shared.occurredAt = now.plusSeconds(120)
        assertNull("up to five minutes ahead is allowed, as on the server", draft.problem(en, now = now))
        draft.studentIds = emptyList()
        assertEquals("Select students first", draft.problem(en, now = now))
    }

    // MARK: What is sent

    @Test
    fun aMorningLateGroupIsWhatTheWebsiteSends() {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.answer("reason", "ازدحام الطريق")
        val wanted = expected(
            studentIds = listOf("s1", "s2"),
            type = "التأخر الصباحي",
            extra = mapOf("arrivalTime" to "07:30", "schoolStartTime" to "07:15", "reason" to "ازدحام الطريق"),
            details = "",
            action = "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم",
            followStatus = "none",
        )
        assertEquals(wanted, json(draft.payload))
    }

    @Test
    fun anEarlyLeaveGroupLeavesTheDetailsForTheServerToWrite() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.start(type = "الاستئذان", now = now)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.answer("reason", "موعد")
        draft.shared.answer("exitTime", "10:00")
        draft.shared.answer("recipientName", "أحمد")
        draft.shared.answer("relationship", "الأب")
        draft.shared.details = "نص قديم لا يُرسل"
        val wanted = expected(
            studentIds = listOf("s1", "s2"),
            type = "الاستئذان",
            extra = mapOf("reason" to "موعد", "exitTime" to "10:00", "recipientName" to "أحمد", "relationship" to "الأب"),
            details = "",
            action = "اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور",
            followStatus = "none",
        )
        assertEquals(wanted, json(draft.payload))
        assertEquals(
            "the review shows what the website's summary writes",
            "سبب الاستئذان: موعد • وقت الخروج: 10:00 • اسم المستلم: أحمد • صلة القرابة: الأب",
            CaseKinds.summary("الاستئذان", CaseKinds.cleaned("الاستئذان", draft.shared.extra)),
        )
    }

    @Test
    fun aNoteGroupSendsItsDetailsAndFollowUp() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.start(type = "الملاحظات", now = now)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.details = "  ملاحظة للمجموعة  "
        draft.shared.action = "توجيه الطلاب"
        draft.shared.followStatus = "open"
        val wanted = expected(
            studentIds = listOf("s1", "s2"),
            type = "الملاحظات",
            extra = emptyMap(),
            details = "ملاحظة للمجموعة",
            action = "توجيه الطلاب",
            followStatus = "open",
        )
        assertEquals(wanted, json(draft.payload))
    }

    @Test
    fun aLessonLateGroupIsWhatTheWebsiteSends() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.start(type = "التأخر عن دخول الحصة", now = now)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.answer("lesson", "الثالثة")
        draft.shared.answer("reason", "دورة المياه")
        draft.shared.answer("teacherName", "خالد")
        draft.shared.answer("lateTime", "09:10")
        draft.shared.answer("entryTime", "09:15")
        val wanted = expected(
            studentIds = listOf("s1", "s2"),
            type = "التأخر عن دخول الحصة",
            extra = mapOf("lesson" to "الثالثة", "reason" to "دورة المياه", "teacherName" to "خالد", "lateTime" to "09:10", "entryTime" to "09:15"),
            details = "",
            action = "تسجيل التأخر والسماح للطلاب بدخول الحصة",
            followStatus = "none",
        )
        assertEquals(wanted, json(draft.payload))
        assertEquals(
            "الحصة: الثالثة • سبب التأخر: دورة المياه • اسم المعلم: خالد • وقت التأخر: 09:10 • وقت إذن الدخول: 09:15",
            CaseKinds.summary("التأخر عن دخول الحصة", CaseKinds.cleaned("التأخر عن دخول الحصة", draft.shared.extra)),
        )
    }

    @Test
    fun aViolationGroupTakesItsActionFromTheChoice() {
        val draft = BatchCaseDraft.new(now = now, requestId = requestID)
        draft.start(type = "المخالفات السلوكية", now = now)
        draft.studentIds = listOf("s1")
        draft.shared.answer("violation", CaseKinds.violations[0])
        draft.shared.answer("actionChoice", CaseKinds.behaviorActions[0])
        draft.shared.details = "مخالفة جماعية"
        assertEquals(CaseKinds.behaviorActions[0], draft.payload.action)
        assertNull(draft.problem(ar, now = now))
    }

    // MARK: The list of students

    @Test
    fun theListIsActiveStudentsByGradeThenClassThenName() {
        val students = roster().students
        val ids = BatchCases.visible(students, grade = "", classroom = "", query = "").map { it.id }
        assertEquals("the archived student is not listed", listOf("s1", "s2", "s5", "s7", "s3", "s6"), ids)
        assertEquals(listOf("s7", "s3"), BatchCases.visible(students, grade = "الأول", classroom = "ب", query = "").map { it.id })
        assertEquals(listOf("s6"), BatchCases.visible(students, grade = "الثاني", classroom = "", query = "").map { it.id })
        assertEquals(listOf("s2"), BatchCases.visible(students, grade = "", classroom = "", query = " منى ").map { it.id })
        assertEquals(0, BatchCases.visible(students, grade = "", classroom = "", query = "لا أحد").size)
    }

    @Test
    fun onlyMorningLatenessMarksStudentsAsAlreadyRecordedOnThatRiyadhDay() {
        val cases = roster().cases
        assertEquals(
            "s2 came at 00:30 Riyadh time; the deleted case and the other kind do not count",
            setOf("s1", "s2"),
            BatchCases.alreadyLate(cases, type = "التأخر الصباحي", day = "2026-12-11"),
        )
        assertEquals(setOf("s6"), BatchCases.alreadyLate(cases, type = "التأخر الصباحي", day = "2026-12-10"))
        assertEquals(emptySet<String>(), BatchCases.alreadyLate(cases, type = "الاستئذان", day = "2026-12-11"))
        assertEquals(emptySet<String>(), BatchCases.alreadyLate(cases, type = "الملاحظات", day = "2026-12-11"))
    }

    @Test
    fun selectingTheShownStudentsSkipsTheRecordedOnesAndKeepsTheOrder() {
        val students = roster().students
        val shown = BatchCases.visible(students, grade = "", classroom = "", query = "")
        val picked = BatchCases.adding(listOf("s6"), shown = shown, already = setOf("s1", "s2"))
        assertEquals(listOf("s6", "s5", "s7", "s3"), picked)
        assertEquals("doing it twice adds nobody twice", picked, BatchCases.adding(picked, shown = shown, already = setOf("s1", "s2")))
    }

    @Test
    fun atMostTwoHundredStudentsCanBeChosen() {
        val rows = (0 until 205).map { """{"id":"x$it","name":"طالب $it","grade":"الأول","classroom":"أ","active":1}""" }
        val students = KhotwaJson.decodeFromString(ListSerializer(StaffStudent.serializer()), "[" + rows.joinToString(",") + "]")
        val all = BatchCases.adding(emptyList(), shown = students, already = emptySet())
        assertEquals(200, all.size)
        assertEquals("x199", all.last())
        assertEquals("a 201st student is not added", all, BatchCases.toggled(all, "x200", already = emptySet()))
        assertFalse(BatchCases.canPick(all, "x200", already = emptySet()))
        assertTrue("a chosen student can always be unticked", BatchCases.canPick(all, "x5", already = emptySet()))
        assertEquals(199, BatchCases.toggled(all, "x5", already = emptySet()).size)
        assertEquals(200, BatchCases.toggled(all.take(199), "x200", already = emptySet()).size)
    }

    @Test
    fun aStudentAlreadyRecordedCannotBeTicked() {
        assertEquals(listOf("s3"), BatchCases.toggled(listOf("s3"), "s1", already = setOf("s1")))
        assertFalse(BatchCases.canPick(listOf("s3"), "s1", already = setOf("s1")))
        assertEquals(listOf("s3", "s5"), BatchCases.toggled(listOf("s3"), "s5", already = setOf("s1")))
        assertEquals(listOf("s5"), BatchCases.toggled(listOf("s3", "s5"), "s3", already = emptySet()))
    }

    // MARK: Words

    @Test
    fun theResultLineIsTheWebsitesSentence() {
        assertEquals("تم تسجيل: 3 طالب", BatchCases.resultLine(saved = 3, skipped = 0, lang = ar))
        assertEquals("تم تسجيل: 3 طالب • تم تجاوز الطلاب المسجلين مسبقًا: 2", BatchCases.resultLine(saved = 3, skipped = 2, lang = ar))
        assertEquals("Recorded: 2 students", BatchCases.resultLine(saved = 2, skipped = 0, lang = en))
        assertEquals("Recorded: 1 student • Previously recorded students skipped: 1", BatchCases.resultLine(saved = 1, skipped = 1, lang = en))
    }

    @Test
    fun theSharedListHasTheKindTheDayAndOneLinePerStudent() {
        val students = roster().students.filter { it.id in listOf("s1", "s2") }
        val text = BatchCases.listText(type = "التأخر الصباحي", day = "2026-12-11", students = students, lang = ar)
        assertEquals("التأخر الصباحي — 2026-12-11\n1. سارة أحمد — الأول / أ\n2. منى خالد — الأول / أ", text)
    }

    // MARK: Saving

    private fun lateGroup(): BatchCaseDraft {
        val draft = BatchCaseDraft.new(schoolStart = "07:15", now = now, requestId = requestID)
        draft.studentIds = listOf("s1", "s2")
        draft.shared.answer("reason", "ازدحام الطريق")
        return draft
    }

    @Test
    fun savingAGroupSendsCaseBatchAndReloads() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to savedAnswer else 200 to rosterJSON }
        val outcome = store.saveBatch(lateGroup())
        assertEquals(listOf("b1"), outcome?.saved?.map { it.id })
        assertEquals(1, outcome?.skipped)
        assertEquals(listOf("منى خالد"), outcome?.skippedNames)
        val posts = requests().filter { it.method == "POST" }
        assertEquals(1, posts.size)
        assertEquals("/api/data", posts.first().path)
        val sent = body(posts.first())
        assertEquals("case-batch", sent["op"]?.jsonPrimitive?.content)
        val data = sent["data"]?.jsonObject
        assertEquals(requestID, data?.get("requestId")?.jsonPrimitive?.content)
        assertEquals(listOf("s1", "s2"), data?.get("studentIds")?.jsonArray?.map { it.jsonPrimitive.content })
        assertEquals("the list was reloaded", 4, store.allCases.size)
        assertFalse(store.saving)
    }

    @Test
    fun aGroupWhereEveryoneWasSkippedIsStillAnAnswer() = runTest {
        val store = stubbedStore { method ->
            if (method == "POST") 200 to """{"ok":true,"records":[],"skipped":2,"skippedNames":["سارة أحمد","منى خالد"]}""" else 200 to rosterJSON
        }
        val outcome = store.saveBatch(lateGroup())
        assertEquals(0, outcome?.saved?.size)
        assertEquals(2, outcome?.skipped)
        assertEquals(listOf("سارة أحمد", "منى خالد"), outcome?.skippedNames)
    }

    @Test
    fun anAnswerWithoutTheListsStillCounts() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to """{"ok":true}""" else 200 to rosterJSON }
        val outcome = store.saveBatch(lateGroup())
        assertEquals(BatchOutcome(saved = emptyList(), skipped = 0, skippedNames = emptyList()), outcome)
    }

    @Test
    fun aRefusedGroupShowsTheReasonAndRetriesWithTheSameRequestId() = runTest {
        val store = stubbedStore { 409 to """{"error":"تغيرت قائمة الطلاب. اختر طلابًا نشطين فقط."}""" }
        val draft = lateGroup()
        val first = store.saveBatch(draft)
        assertNull(first)
        assertEquals("تغيرت قائمة الطلاب. اختر طلابًا نشطين فقط.", store.actionError)
        assertEquals("nothing was reloaded", 1, requests().size)
        val second = store.saveBatch(draft)
        assertNull(second)
        val ids = requests().mapNotNull { body(it)["data"]?.jsonObject?.get("requestId")?.jsonPrimitive?.content }
        assertEquals("a retry is the same request, so no student is recorded twice", listOf(requestID, requestID), ids)
    }

    @Test
    fun theModelDecodesWhatTheServerSends() {
        val saved = KhotwaJson.decodeFromString(StaffBatchSaved.serializer(), savedAnswer)
        assertEquals(true, saved.ok)
        assertEquals("s1", saved.records?.firstOrNull()?.studentId)
        assertEquals(1, saved.skipped)
        assertEquals(listOf("منى خالد"), saved.skippedNames)
    }

    companion object {
        private val rosterJSON = """
        {"students":[
           {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
           {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
           {"id":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","guardian":"","phone":"","active":1},
           {"id":"s4","name":"نورة علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":0},
           {"id":"s5","name":"هند عمر","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
           {"id":"s6","name":"أحمد علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":1},
           {"id":"s7","name":"باسم فهد","grade":"الأول","classroom":"ب","guardian":"","phone":"","active":1}],
         "cases":[
           {"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:20:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
           {"id":"c2","studentId":"s2","type":"التأخر الصباحي","occurredAt":"2026-12-10T21:30:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
           {"id":"c3","studentId":"s3","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:25:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":"2026-12-11T05:00:00.000Z"},
           {"id":"c4","studentId":"s5","type":"الاستئذان","occurredAt":"2026-12-11T04:10:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
           {"id":"c5","studentId":"s6","type":"التأخر الصباحي","occurredAt":"2026-12-10T05:00:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""}],
         "attendance":[],"settings":{"school":"مدرسة النور","schoolStartTime":"07:30"},"user":{"name":"وكيل","email":"x@y.z"}}
        """.trimIndent()

        private const val savedAnswer =
            """{"ok":true,"records":[{"id":"b1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:30:00.000Z","details":"d","action":"a","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"2026-12-11T04:31:00.000Z","deletedAt":""}],"skipped":1,"skippedNames":["منى خالد"]}"""
    }
}
