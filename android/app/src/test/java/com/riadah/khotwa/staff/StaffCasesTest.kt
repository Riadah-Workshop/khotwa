package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.features.staff.CaseDraft
import com.riadah.khotwa.features.staff.CaseKinds
import com.riadah.khotwa.features.staff.CaseMessage
import com.riadah.khotwa.features.staff.CasePayload
import com.riadah.khotwa.features.staff.StaffFigures
import com.riadah.khotwa.features.staff.StaffStore
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrl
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
import java.time.Instant

/** Cases: the nine kinds, the draft, the parent notice and saving (ios/KhotwaTests/StaffCasesTests.swift). */
class StaffCasesTest {
    private val lang = LanguageStore(null, AppLanguage.AR)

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

    private fun decode(json: String): StaffData = KhotwaJson.decodeFromString(StaffData.serializer(), json)

    /** A store that is never asked for anything over the network. */
    private fun offlineStore(): StaffStore {
        val api = ApiClient(CookieJar.NO_COOKIES, "https://example.test/".toHttpUrl(), "https://example.test", OkHttpClient())
        return StaffStore(api, lang, null)
    }

    private fun loadedStore(): StaffStore {
        val store = offlineStore()
        store.data = decode(staffCases)
        return store
    }

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    private fun payloadJSON(payload: CasePayload): JsonObject =
        Json.parseToJsonElement(KhotwaJson.encodeToString(CasePayload.serializer(), payload)).jsonObject

    /** A store talking to the test server: `handler` answers every request with (status, body). */
    private fun stubbedStore(handler: (String) -> Pair<Int, String>): StaffStore {
        seen.clear()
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
        return StaffStore(api, lang, null)
    }

    private fun posts(): List<Seen> = synchronized(seen) { seen.filter { it.method == "POST" } }

    private fun at(iso: String): Instant = DateText.instant(iso) ?: Instant.now()

    // MARK: Data

    @Test
    fun casesContactsAndSettingsDecode() {
        val data = decode(staffCases)
        assertEquals(3, data.cases.size)
        assertEquals(1, data.cases[0].revision)
        assertEquals("تمت المعالجة", data.cases[1].outcome)
        assertEquals(3, data.contacts?.size)
        assertEquals("done", data.followups?.firstOrNull()?.status)
        assertEquals("07:30", data.settings?.get("schoolStartTime"))
    }

    @Test
    fun theOlderStaffDataStillDecodes() {
        val data = decode(staffData)
        assertNull(data.contacts?.firstOrNull())
        assertEquals("التأخر الصباحي", data.cases[0].type)
    }

    @Test
    fun storeOrdersCasesAndKnowsWhoWasNotified() {
        val store = loadedStore()
        // The deleted case is never listed; the newest comes first.
        assertEquals(listOf("c2", "c1"), store.allCases.map { it.id })
        assertEquals(1, store.followUpCount)
        // Opening WhatsApp alone is not «notified»; a confirmed send is.
        assertTrue(store.isNotified("c2"))
        assertFalse(store.isNotified("c1"))
        assertEquals("sent", store.contactsByCase["c2"]?.firstOrNull()?.status)
        assertEquals("مدرسة النور", store.schoolName)
        assertEquals("07:30", store.schoolStart)
        assertEquals("منى خالد", store.student("s2")?.name)
    }

    @Test
    fun schoolStartFallsBackToTheWebsiteDefault() {
        val store = offlineStore()
        store.data = decode(staffData)
        assertEquals("07:15", store.schoolStart)
    }

    // MARK: The nine kinds

    @Test
    fun thereAreNineKindsAndEachKnowsItsFields() {
        assertEquals(9, CaseKinds.types.size)
        assertEquals(9, CaseKinds.typesEnglish.size)
        assertEquals(listOf("reason", "arrivalTime", "schoolStartTime", "customReason"), CaseKinds.fields(CaseKinds.morningLate).map { it.key })
        assertTrue(CaseKinds.fields("الملاحظات").isEmpty())
        assertTrue(CaseKinds.fields("السلوك الإيجابي").isEmpty())
        assertEquals(9, CaseKinds.fields(CaseKinds.incident).size)
    }

    @Test
    fun morningLateNeedsAReasonAndArrivalTime() {
        val values = mutableMapOf("arrivalTime" to "07:20")
        assertNotNull(CaseKinds.problem(CaseKinds.morningLate, values.toMap(), lang))
        values["reason"] = "أخرى"
        assertNotNull("«other» needs its explanation", CaseKinds.problem(CaseKinds.morningLate, values.toMap(), lang))
        values["customReason"] = "تعطل السيارة"
        assertNull(CaseKinds.problem(CaseKinds.morningLate, values.toMap(), lang))
        values["reason"] = "ازدحام الطريق"
        values["customReason"] = ""
        assertNull(CaseKinds.problem(CaseKinds.morningLate, values.toMap(), lang))
        values["arrivalTime"] = "7:20"
        assertNotNull("a time is HH:MM", CaseKinds.problem(CaseKinds.morningLate, values.toMap(), lang))
    }

    @Test
    fun earlyLeaveNeedsWhoCollectsAndTheirRelation() {
        val values = mutableMapOf("reason" to "مريض", "exitTime" to "10:00", "recipientName" to "أحمد")
        assertNotNull(CaseKinds.problem(CaseKinds.earlyLeave, values.toMap(), lang))
        values["relationship"] = "أخرى"
        assertNotNull(CaseKinds.problem(CaseKinds.earlyLeave, values.toMap(), lang))
        values["customRelationship"] = "جار"
        assertNull(CaseKinds.problem(CaseKinds.earlyLeave, values.toMap(), lang))
    }

    @Test
    fun incidentNeedsKindAndPlaceOnly() {
        val values = mutableMapOf("incidentKind" to "سقوط")
        assertNotNull(CaseKinds.problem(CaseKinds.incident, values.toMap(), lang))
        values["incidentLocation"] = "الساحة"
        assertNull(CaseKinds.problem(CaseKinds.incident, values.toMap(), lang))
        // The time of a contact that did not happen is not kept.
        values["parentContact"] = "تعذر التواصل"
        values["parentContactTime"] = "09:10"
        assertNull(CaseKinds.cleaned(CaseKinds.incident, values.toMap())["parentContactTime"])
        values["parentContact"] = "تم التواصل"
        assertEquals("09:10", CaseKinds.cleaned(CaseKinds.incident, values.toMap())["parentContactTime"])
    }

    @Test
    fun lessonLateEntryCannotBeBeforeTheLateTime() {
        val values = mapOf("lesson" to "الثالثة", "reason" to "دورة المياه", "teacherName" to "علي", "lateTime" to "09:30", "entryTime" to "09:10")
        assertNotNull(CaseKinds.problem(CaseKinds.lessonLate, values, lang))
        val fixed = values + ("entryTime" to "09:35")
        assertNull(CaseKinds.problem(CaseKinds.lessonLate, fixed, lang))
    }

    @Test
    fun behaviourAndVisitRules() {
        assertNotNull(CaseKinds.problem(CaseKinds.violation, mapOf("violation" to "أخرى", "actionChoice" to "تنبيه شفهي"), lang))
        assertNull(CaseKinds.problem(CaseKinds.violation, mapOf("violation" to "الغش في مهمة أو اختبار", "actionChoice" to "تنبيه شفهي"), lang))
        assertNotNull(CaseKinds.problem(CaseKinds.visit, mapOf("visitorName" to "أحمد", "visitReason" to "استفسار", "meetingWith" to "الوكيل"), lang))
        assertNull(
            CaseKinds.problem(
                CaseKinds.visit,
                mapOf("visitorName" to "أحمد", "visitReason" to "استفسار", "meetingWith" to "الوكيل", "visitTime" to "08:00"),
                lang,
            ),
        )
    }

    @Test
    fun aChoiceOutsideTheListIsRefused() {
        assertNotNull(CaseKinds.problem(CaseKinds.morningLate, mapOf("reason" to "سبب غير معروف", "arrivalTime" to "07:20"), lang))
    }

    @Test
    fun savedExtraReadsBackAsText() {
        val values = CaseKinds.values(fromJSON = "{\"reason\":\"ازدحام الطريق\",\"durationMinutes\":5,\"studentName\":\"سارة\"}")
        assertEquals("ازدحام الطريق", values["reason"])
        assertEquals("5", values["durationMinutes"])
        assertTrue(CaseKinds.values(fromJSON = "not json").isEmpty())
        assertTrue(CaseKinds.values(fromJSON = null).isEmpty())
    }

    @Test
    fun rowsShowTheOtherReasonInPlaceOfTheWordOther() {
        val values = mapOf("reason" to "أخرى", "customReason" to "تعطل السيارة", "arrivalTime" to "07:20", "schoolStartTime" to "07:15", "durationMinutes" to "5")
        val rows = CaseKinds.rows(CaseKinds.morningLate, values, english = false)
        assertEquals("تعطل السيارة", rows.firstOrNull()?.second)
        assertEquals("مدة التأخر بالدقائق", rows.lastOrNull()?.first)
        assertEquals(
            "سبب التأخر: تعطل السيارة • وقت الوصول: 07:20 • بداية الحصة الأولى: 07:15 • مدة التأخر بالدقائق: 5",
            CaseKinds.summary(CaseKinds.morningLate, values),
        )
        val english = CaseKinds.rows(
            CaseKinds.earlyLeave,
            mapOf("reason" to "مريض", "exitTime" to "10:00", "recipientName" to "أحمد", "relationship" to "الأب"),
            english = true,
        )
        assertEquals("Sick", english.firstOrNull()?.second)
        assertEquals("Father", english.lastOrNull()?.second)
    }

    // MARK: The draft

    @Test
    fun aNewCaseStartsAsTheWebsiteStartsIt() {
        val now = at("2026-12-10T04:20:00.000Z")
        val late = CaseDraft.new(studentID = "s1", schoolStart = "07:30", now = now)
        assertEquals(CaseKinds.morningLate, late.type)
        assertEquals("تسجيل التأخر والسماح للطالب بالدخول إلى الفصل", late.action)
        assertEquals("07:20", late.extra["arrivalTime"])
        assertEquals("07:30", late.extra["schoolStartTime"])

        val incident = CaseDraft.new(type = CaseKinds.incident, now = now)
        assertEquals("open", incident.followStatus)
        assertEquals("", incident.action)

        val visit = CaseDraft.new(studentID = "s1", type = CaseKinds.visit, guardian = "أحمد", now = now)
        assertEquals("أحمد", visit.extra["visitorName"])
        assertEquals("07:20", visit.extra["visitTime"])

        val leave = CaseDraft.new(type = CaseKinds.earlyLeave, now = now)
        assertEquals("اعتماد الاستئذان وتسليم الطالب للمستلم المذكور", leave.action)
    }

    @Test
    fun changingTheKindDropsTheOldAnswers() {
        val draft = CaseDraft.new(studentID = "s1")
        draft.answer("reason", "ازدحام الطريق")
        draft.details = "كتبت شيئًا"
        draft.start(type = "الملاحظات")
        assertTrue(draft.extra.isEmpty())
        assertEquals("", draft.details)
        assertEquals("", draft.action)
    }

    @Test
    fun behaviourActionChoiceBecomesTheAction() {
        val draft = CaseDraft.new(studentID = "s1", type = CaseKinds.violation)
        draft.answer("violation", "الغش في مهمة أو اختبار")
        draft.answer("actionChoice", "توجيه وإرشاد")
        assertEquals("توجيه وإرشاد", draft.actionText)
        draft.details = "تفاصيل المخالفة"
        assertNull(draft.problem(lang))
        draft.answer("actionChoice", "أخرى")
        assertEquals("", draft.actionText)
        assertEquals(lang.t("اكتب الإجراء المتخذ", "Write the action taken"), draft.problem(lang))
        draft.action = "استدعاء ولي الأمر"
        assertEquals("استدعاء ولي الأمر", draft.actionText)
        assertNull(draft.problem(lang))
    }

    @Test
    fun theFormAsksForWhatIsMissing() {
        val draft = CaseDraft.new(type = "الملاحظات")
        assertNotNull("no student yet", draft.problem(lang))
        draft.studentId = "s1"
        assertNotNull("details are missing", draft.problem(lang))
        draft.details = "ملاحظة"
        assertNotNull("the action is missing", draft.problem(lang))
        draft.action = "توجيه"
        assertNull(draft.problem(lang))
        draft.occurredAt = Instant.now().plusSeconds(3600)
        assertNotNull("a case cannot be dated in the future", draft.problem(lang))
    }

    @Test
    fun kindsWithoutAFreeTextBoxWriteTheirOwnDetails() {
        val draft = CaseDraft.new(studentID = "s1", schoolStart = "07:15")
        draft.answer("reason", "ازدحام الطريق")
        draft.answer("arrivalTime", "07:20")
        assertNull(draft.problem(lang))
        assertEquals("سبب التأخر: ازدحام الطريق • وقت الوصول: 07:20 • بداية الحصة الأولى: 07:15", draft.detailsText)
    }

    @Test
    fun payloadMatchesWhatTheServerReads() {
        val draft = CaseDraft.new(studentID = "s1", schoolStart = "07:15", now = at("2026-12-10T04:20:00.000Z"))
        draft.answer("reason", "ازدحام الطريق")
        draft.occurredAt = at("2026-12-10T04:20:00.000Z")
        val json = payloadJSON(draft.payload)
        assertEquals("s1", json["studentId"]?.jsonPrimitive?.content)
        assertEquals("2026-12-10T04:20:00.000Z", json["occurredAt"]?.jsonPrimitive?.content)
        assertEquals("none", json["followStatus"]?.jsonPrimitive?.content)
        assertNull("a new case has no id", json["id"])
        assertNull(json["revision"])
        val extra = json["extra"]?.jsonObject
        assertEquals("ازدحام الطريق", extra?.get("reason")?.jsonPrimitive?.content)
        assertNull(extra?.get("customReason"))
    }

    @Test
    fun editingKeepsTheIdAndTheRevisionItWasLoadedWith() {
        val data = decode(staffCases)
        val draft = CaseDraft.editing(data.cases[1])
        assertTrue(draft.isEditing)
        assertEquals(3, draft.revision)
        assertEquals("done", draft.followStatus)
        assertEquals("ملاحظة على الدفتر", draft.details)
        val json = payloadJSON(draft.payload)
        assertEquals("c2", json["id"]?.jsonPrimitive?.content)
        assertEquals(3, json["revision"]?.jsonPrimitive?.int)
        // The server's own fields (the student's name) are not sent back.
        val late = CaseDraft.editing(data.cases[0])
        assertEquals("ازدحام الطريق", late.extra["reason"])
        assertNull(late.payload.extra["studentName"])
    }

    // MARK: The parent notice

    @Test
    fun whatsappNumbersFollowTheWebsiteRule() {
        assertEquals("966501234567", StaffFigures.whatsappNumber("0501234567"))
        assertEquals("966501234567", StaffFigures.whatsappNumber("050 123 4567"))
        assertEquals("966501234567", StaffFigures.whatsappNumber("501234567"))
        assertEquals("966501234567", StaffFigures.whatsappNumber("00966501234567"))
        assertEquals("966501234567", StaffFigures.whatsappNumber("+966501234567"))
        assertNull(StaffFigures.whatsappNumber("123"))
        assertNull(StaffFigures.whatsappNumber(""))
        assertNull(StaffFigures.whatsappNumber(null))
    }

    @Test
    fun theMessageAndTheLink() {
        val store = loadedStore()
        val saved = store.savedCase("c1")
        val student = store.student("s1")
        assertNotNull(saved)
        assertNotNull(student)
        if (saved == null || student == null) return
        val text = CaseMessage.text(saved, student = student, school = store.schoolName)
        assertTrue(text.startsWith("ولي أمر الطالب سارة أحمد، السلام عليكم.\nمدرسة النور\nنوع الحالة: التأخر الصباحي\n"))
        assertTrue(text.contains("الإجراء: تسجيل التأخر والسماح للطالب بالدخول إلى الفصل"))
        assertTrue(text.endsWith("مع تحيات شؤون الطلاب."))
        val url = CaseMessage.whatsappURL(number = "966501234567", text = "a b\nج&")
        assertEquals("https://wa.me/966501234567?text=a%20b%0A%D8%AC%26", url)
    }

    // MARK: Saving

    @Test
    fun savingANewCaseSendsTheCaseOpAndReloads() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to """{"ok":true,"id":"c9"}""" else 200 to staffCases }
        val draft = CaseDraft.new(studentID = "s1", type = "الملاحظات")
        draft.details = "ملاحظة"
        draft.action = "توجيه"
        val id = store.save(draft)
        assertEquals("c9", id)
        val sentPosts = posts()
        assertEquals(1, sentPosts.size)
        assertEquals("/api/data", sentPosts.first().path)
        val sent = body(sentPosts.first())
        assertEquals("case", sent["op"]?.jsonPrimitive?.content)
        assertEquals("ملاحظة", sent["data"]?.jsonObject?.get("details")?.jsonPrimitive?.content)
        assertEquals("the list was reloaded", 2, store.allCases.size)
        assertFalse(store.saving)
    }

    @Test
    fun anEditSendsCaseEditWithTheRevision() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to """{"ok":true,"id":"c2"}""" else 200 to staffCases }
        val data = decode(staffCases)
        val draft = CaseDraft.editing(data.cases[1])
        draft.details = "ملاحظة معدلة"
        store.save(draft)
        val sent = body(posts().first())
        assertEquals("case-edit", sent["op"]?.jsonPrimitive?.content)
        val payload = sent["data"]?.jsonObject
        assertEquals("c2", payload?.get("id")?.jsonPrimitive?.content)
        assertEquals(3, payload?.get("revision")?.jsonPrimitive?.int)
    }

    @Test
    fun aServerRefusalIsShownAndNothingIsReloaded() = runTest {
        val store = stubbedStore { 409 to """{"error":"تغيرت الحالة لدى مستخدم آخر. أعد تحميلها قبل التعديل."}""" }
        val draft = CaseDraft.new(studentID = "s1", type = "الملاحظات")
        val id = store.save(draft)
        assertNull(id)
        assertNotNull(store.actionError)
        assertEquals(1, synchronized(seen) { seen.size })
    }

    @Test
    fun followUpAndContactOps() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to """{"ok":true}""" else 200 to staffCases }
        val closed = store.follow("c1", status = "done", outcome = "  تم التواصل  ")
        assertTrue(closed)
        val sentContact = store.contact("c1", status = "sent", message = "نص")
        assertTrue(sentContact)
        val sent = posts().map { body(it) }
        assertEquals(2, sent.size)
        assertEquals("follow", sent[0]["op"]?.jsonPrimitive?.content)
        val follow = sent[0]["data"]?.jsonObject
        assertEquals("تم التواصل", follow?.get("outcome")?.jsonPrimitive?.content)
        assertEquals("done", follow?.get("status")?.jsonPrimitive?.content)
        assertEquals("contact", sent[1]["op"]?.jsonPrimitive?.content)
        assertEquals("c1", sent[1]["data"]?.jsonObject?.get("caseId")?.jsonPrimitive?.content)
    }

    // MARK: Times

    @Test
    fun timeHelpersUseRiyadhTime() {
        val moment = DateText.instant("2026-12-10T21:30:00.000Z")
        assertNotNull(moment)
        if (moment == null) return
        assertEquals("00:30", DateText.clock(moment))
        assertEquals("2026-12-10T21:30:00.000Z", DateText.iso(moment))
        val atClock = DateText.dateAtClock("07:20", moment.atZone(DateText.riyadh).toLocalDate())
        assertNotNull(atClock)
        if (atClock != null) assertEquals("07:20", DateText.clock(atClock))
        assertNull(DateText.dateAtClock("bad"))
        assertEquals("11 Dec 2026 • 00:30", DateText.stamp("2026-12-10T21:30:00.000Z", AppLanguage.EN))
    }

    companion object {
        // Student Affairs with cases, contacts and settings, shaped like GET /api/data (drizzle camelCase rows).
        internal val staffCases = """
        {"students":[
           {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"},
           {"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","guardian":"","phone":"123","notes":"","active":1,"createdAt":"x","updatedAt":"x"}],
         "cases":[
           {"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-09T04:20:00.000Z","details":"سبب التأخر: ازدحام الطريق • وقت الوصول: 07:20","action":"تسجيل التأخر والسماح للطالب بالدخول إلى الفصل","extra":"{\"reason\":\"ازدحام الطريق\",\"arrivalTime\":\"07:20\",\"schoolStartTime\":\"07:15\",\"durationMinutes\":\"5\",\"studentName\":\"سارة أحمد\"}","revision":1,"followStatus":"open","outcome":"","actor":"وكيل","createdAt":"2026-12-09T04:25:00.000Z","deletedAt":""},
           {"id":"c2","studentId":"s2","type":"الملاحظات","occurredAt":"2026-12-10T05:00:00.000Z","details":"ملاحظة على الدفتر","action":"توجيه","extra":"{}","revision":3,"followStatus":"done","outcome":"تمت المعالجة","actor":"وكيل","createdAt":"2026-12-10T05:05:00.000Z","deletedAt":""},
           {"id":"c3","studentId":"s1","type":"الاستئذان","occurredAt":"2026-12-01T05:10:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":"2026-12-02T00:00:00.000Z"}],
         "contacts":[
           {"id":"k1","caseId":"c2","studentId":"s2","status":"opened","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-10T06:00:00.000Z"},
           {"id":"k2","caseId":"c2","studentId":"s2","status":"sent","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-10T06:05:00.000Z"},
           {"id":"k3","caseId":"c1","studentId":"s1","status":"opened","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-09T05:00:00.000Z"}],
         "followups":[{"id":"f1","caseId":"c2","status":"done","outcome":"تمت المعالجة","actor":"وكيل","createdAt":"2026-12-10T07:00:00.000Z"}],
         "settings":{"school":"مدرسة النور","schoolStartTime":"07:30"},
         "attendance":[],"user":{"name":"وكيل","email":"x@y.z"}}
        """.trimIndent()

        private val staffData = """
        {"students":[
           {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"},
           {"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","guardian":"","phone":"","notes":"","active":0,"createdAt":"x","updatedAt":"x"}],
         "cases":[{"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-09T05:10:00.000Z","details":"","followStatus":"open","deletedAt":""},
                  {"id":"c2","studentId":"s1","type":"الاستئذان","occurredAt":"2026-12-01T05:10:00.000Z","details":"","followStatus":"closed","deletedAt":"2026-12-02"}],
         "attendance":[{"id":"a1","roundId":"r","studentId":"s1","date":"2026-12-10","status":"absent"},
                       {"id":"a2","roundId":"r","studentId":"s1","date":"2026-12-09","status":"present"}],
         "settings":{},"contacts":[],"followups":[],"user":{"name":"وكيل","email":"x@y.z"}}
        """.trimIndent()
    }
}
