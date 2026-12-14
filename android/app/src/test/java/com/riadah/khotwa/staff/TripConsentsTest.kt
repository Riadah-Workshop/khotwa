package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffTripData
import com.riadah.khotwa.features.staff.TripConsentPDF
import com.riadah.khotwa.features.staff.TripDraft
import com.riadah.khotwa.features.staff.TripLogic
import com.riadah.khotwa.features.staff.TripPayload
import com.riadah.khotwa.features.staff.TripReplyDraft
import com.riadah.khotwa.features.staff.TripReplyPayload
import com.riadah.khotwa.features.staff.TripStore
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

/**
 * «موافقات الرحلات والأنشطة»: the rules, the parent message and the requests (ios/KhotwaTests/TripConsentsTests.swift). The expected
 * times, messages and refusals were produced by running the website's own `tripInput`, `formatTripTime` and `tripMessage`.
 */
class TripConsentsTest {
    private val tripID = "3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"
    private val ar = LanguageStore(null, AppLanguage.AR)
    private val en = LanguageStore(null, AppLanguage.EN)

    private lateinit var server: MockWebServer
    private val seen = mutableListOf<Seen>()

    /** A request the server got: its method, path and body. */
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

    private fun data(): StaffTripData = KhotwaJson.decodeFromString(StaffTripData.serializer(), fixture)

    /** A store talking to the test server, which answers with `handler(method)` (status, body). */
    private fun stubbedStore(handler: (String) -> Pair<Int, String>): TripStore {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val method = request.method ?: "GET"
                synchronized(seen) {
                    seen.add(Seen(method, request.requestUrl?.encodedPath ?: "", request.requestUrl?.query, request.body.readUtf8()))
                }
                val (status, body) = handler(method)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        return TripStore(api, ar, null)
    }

    private fun body(request: Seen): JsonObject = Json.parseToJsonElement(request.body).jsonObject

    private fun draft(): TripDraft {
        val value = TripDraft.new(now = DateText.instant("2026-12-11T04:30:00.000Z")!!, id = tripID)
        value.title = "  رحلة إلى المتحف  "
        value.eventDate = DateText.dateFromDay("2026-12-20")!!
        value.meetingTime = "07:30"
        value.departureTime = "08:00"
        value.returnTime = "13:05"
        value.supervisor = "أحمد خالد"
        value.details = "يرجى إحضار وجبة خفيفة"
        value.studentIds = listOf("s1", "s2")
        return value
    }

    // MARK: Words

    @Test
    fun theWordsOfKindsAnswersAndSources() {
        assertEquals("رحلة", TripLogic.kindName("trip", ar))
        assertEquals("نشاط", TripLogic.kindName("activity", ar))
        assertEquals("بانتظار الرد", TripLogic.responseName("pending", ar))
        assertEquals("موافق", TripLogic.responseName("approved", ar))
        assertEquals("غير موافق", TripLogic.responseName("declined", ar))
        assertEquals("ورقي", TripLogic.sourceName("paper", ar))
        assertEquals("واتساب", TripLogic.sourceName("whatsapp", ar))
        assertEquals("أخرى", TripLogic.sourceName("other", ar))
        assertEquals("Trip", TripLogic.kindName("trip", en))
        assertEquals("Awaiting response", TripLogic.responseName("pending", en))
        assertEquals("Approved", TripLogic.responseName("approved", en))
        assertEquals("Declined", TripLogic.responseName("declined", en))
        assertEquals("Paper", TripLogic.sourceName("paper", en))
        assertEquals(500, TripLogic.studentsMax)
    }

    @Test
    fun arabicTimesAreWrittenWithArabicIndicDigitsAsOnTheWebsite() {
        val table = listOf(
            Triple("00:05", "١٢:٠٥ صباحًا", "12:05 AM"),
            Triple("07:30", "٧:٣٠ صباحًا", "7:30 AM"),
            Triple("12:00", "١٢:٠٠ مساءً", "12:00 PM"),
            Triple("12:45", "١٢:٤٥ مساءً", "12:45 PM"),
            Triple("13:05", "١:٠٥ مساءً", "1:05 PM"),
            Triple("23:59", "١١:٥٩ مساءً", "11:59 PM"),
            Triple("00:00", "١٢:٠٠ صباحًا", "12:00 AM"),
        )
        for ((value, arabic, english) in table) {
            assertEquals(value, arabic, TripLogic.formatTime(value, arabic = true))
            assertEquals(value, english, TripLogic.formatTime(value, arabic = false))
        }
        assertEquals("", TripLogic.formatTime("", arabic = true))
        assertEquals("غير وقت", TripLogic.formatTime("غير وقت", arabic = true))
    }

    @Test
    fun theScreensKeepTheArabicWordsButWriteLatinDigits() {
        assertEquals("1:05 مساءً", TripLogic.formatTime("13:05", arabic = true, latinDigits = true))
        assertEquals("7:30 صباحًا", TripLogic.formatTime("07:30", arabic = true, latinDigits = true))
        assertEquals("7:30 AM", TripLogic.formatTime("07:30", arabic = false, latinDigits = true))
    }

    // MARK: Rules

    @Test
    fun theDateMustBeARealDayBetween2020And2100() {
        assertTrue(TripLogic.isSchoolDate("2026-12-20"))
        assertTrue(TripLogic.isSchoolDate("2020-01-01"))
        assertTrue(TripLogic.isSchoolDate("2100-12-31"))
        assertTrue(TripLogic.isSchoolDate("2028-02-29"))
        assertFalse(TripLogic.isSchoolDate("2026-02-30"))
        assertFalse(TripLogic.isSchoolDate("2027-02-29"))
        assertFalse(TripLogic.isSchoolDate("2019-12-31"))
        assertFalse(TripLogic.isSchoolDate("2101-01-01"))
        assertFalse(TripLogic.isSchoolDate("20261220"))
        assertFalse(TripLogic.isSchoolDate("2026-12-20T00:00"))
    }

    @Test
    fun theTimesMustBeInOrderOnTheSameDay() {
        assertTrue(TripLogic.timesInOrder(meeting = "07:30", departure = "08:00", returning = "13:05"))
        assertTrue("leaving at the meeting time is allowed", TripLogic.timesInOrder(meeting = "07:30", departure = "07:30", returning = "13:05"))
        assertTrue("the server allows no departure time", TripLogic.timesInOrder(meeting = "07:30", departure = "", returning = "13:05"))
        assertFalse("back at the meeting time is refused", TripLogic.timesInOrder(meeting = "07:30", departure = "08:00", returning = "07:30"))
        assertFalse(TripLogic.timesInOrder(meeting = "07:30", departure = "07:00", returning = "13:05"))
        assertFalse("leaving when he is back is refused", TripLogic.timesInOrder(meeting = "07:30", departure = "13:05", returning = "13:05"))
        assertEquals("راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه", TripLogic.orderProblem)
    }

    @Test
    fun whatIsMissingIsSaidInTheWebsitesOrder() {
        val value = draft()
        assertNull(value.problem(ar))
        value.title = " ر "
        assertEquals("أدخل عنوان الرحلة أو النشاط", value.problem(ar))
        value.title = "رحلة"
        value.meetingTime = ""
        assertEquals("حدد موعد التجمع", value.problem(ar))
        value.meetingTime = "07:30"
        value.departureTime = ""
        assertEquals("حدد موعد الانطلاق", value.problem(ar))
        value.departureTime = "07:00"
        assertEquals("راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه", value.problem(ar))
        value.departureTime = "08:00"
        value.supervisor = "س"
        assertEquals("أدخل اسم المشرف المسؤول", value.problem(ar))
        value.supervisor = "سعد"
        value.studentIds = emptyList()
        assertEquals("اختر الطلاب أولًا", value.problem(ar))
        assertEquals("Select students first", value.problem(en))
    }

    @Test
    fun theRequestIsWhatTheWebsiteSends() {
        val sent = Json.parseToJsonElement(KhotwaJson.encodeToString(TripPayload.serializer(), draft().payload))
        val expected = Json.parseToJsonElement(
            """
            {"id":"$tripID","kind":"trip","goal":"","title":"رحلة إلى المتحف","destination":"","eventDate":"2026-12-20",
             "meetingTime":"07:30","departureTime":"08:00","returnTime":"13:05","supervisor":"أحمد خالد",
             "details":"يرجى إحضار وجبة خفيفة","studentIds":["s1","s2"]}
            """.trimIndent(),
        )
        assertEquals(expected, sent)
    }

    @Test
    fun anotherTripStartsEmptyWithANewId() {
        val value = draft()
        value.finish()
        assertNotEquals(tripID, value.id)
        assertEquals("", value.title)
        assertEquals(emptyList<String>(), value.studentIds)
        assertEquals("", value.meetingTime)
        assertEquals("trip", value.kind)
    }

    // MARK: The parent message

    @Test
    fun theParentMessageIsTheWebsitesText() {
        val trip = data().trips.first()
        val expected = listOf(
            "السلام عليكم ورحمة الله وبركاته",
            "ولي أمر الطالب: سارة أحمد",
            "مدرسة النور",
            "نرجو موافقتكم على مشاركة ابنكم في: رحلة إلى المتحف",
            "الوجهة: ",
            "التاريخ: 2026-12-20",
            "التجمع: ٧:٣٠ صباحًا",
            "الانطلاق: ٨:٠٠ صباحًا",
            "العودة: ١:٠٥ مساءً",
            "المشرف: أحمد خالد",
            "يرجى إحضار وجبة خفيفة",
            "يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.",
            "تُسجّل المدرسة الاستجابة بعد استلامها.",
        ).joinToString("\n")
        assertEquals(expected, TripLogic.message(trip, studentName = "سارة أحمد", school = "مدرسة النور"))
    }

    @Test
    fun theMessageLeavesOutTheDepartureAndNotesWhenThereAreNone() {
        val trip = data().trips.last()
        val text = TripLogic.message(trip, studentName = "منى", school = "مدرسة")
        val expected = listOf(
            "السلام عليكم ورحمة الله وبركاته",
            "ولي أمر الطالب: منى",
            "مدرسة",
            "نرجو موافقتكم على مشاركة ابنكم في: نشاط رياضي",
            "الوجهة: الملعب",
            "التاريخ: 2026-12-15",
            "التجمع: ٩:٠٠ صباحًا",
            "العودة: ١١:٠٠ صباحًا",
            "المشرف: سعد",
            "يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.",
            "تُسجّل المدرسة الاستجابة بعد استلامها.",
        ).joinToString("\n")
        assertEquals(expected, text)
        assertFalse(text.contains("الانطلاق"))
    }

    // MARK: Lists

    @Test
    fun theDataDecodesAndIgnoresWhatTheAppDoesNotRead() {
        val value = data()
        assertEquals(2, value.trips.size)
        assertEquals(4, value.participants.size)
        assertEquals("رحلة إلى المتحف", value.trips[0].title)
        assertEquals("", value.trips[1].departureTime)
        assertEquals(3, value.participants[0].revision)
    }

    @Test
    fun tripsAreNewestSavedFirst() {
        val trips = TripLogic.newestFirst(data().trips)
        assertEquals(listOf("نشاط رياضي", "رحلة إلى المتحف"), trips.map { it.title })
    }

    @Test
    fun studentsAreListedByGradeThenClassThenNameForTheirOwnTrip() {
        val rows = TripLogic.participants(data().participants, tripID)
        assertEquals(listOf("s1", "s2", "s3"), rows.map { it.studentId })
    }

    @Test
    fun anAnswerThatIsNotApprovedOrDeclinedCountsAsWaiting() {
        val rows = TripLogic.participants(data().participants, tripID)
        assertEquals(TripLogic.Counts(approved = 1, declined = 1, pending = 1), TripLogic.counts(rows))
        assertEquals(3, TripLogic.counts(rows).total)
        assertEquals(TripLogic.Counts(approved = 0, declined = 0, pending = 0), TripLogic.counts(emptyList()))
    }

    @Test
    fun answersCanBeRecordedOnlyWhileTheTripIsOpenAndPlanned() {
        val trips = data().trips
        assertTrue(TripLogic.acceptsAnswers(trips[0]))
        assertFalse("a closed trip takes no more answers", TripLogic.acceptsAnswers(trips[1]))
    }

    // MARK: The answer being written

    @Test
    fun anAnswerOtherThanWaitingNeedsItsSource() {
        val row = data().participants.first { it.studentId == "s2" && it.tripId == tripID }
        val reply = TripReplyDraft(row)
        assertEquals("pending", reply.response)
        assertNull(reply.problem(ar))
        reply.response = "approved"
        assertEquals("حدد مصدر الاستجابة", reply.problem(ar))
        reply.source = "paper"
        assertNull(reply.problem(ar))
    }

    @Test
    fun theAnswerCarriesTheRevisionOfTheStudentsRow() {
        val row = data().participants.first { it.studentId == "s1" && it.tripId == tripID }
        val reply = TripReplyDraft(row)
        assertEquals("approved", reply.response)
        assertEquals("paper", reply.source)
        reply.notes = "  وصل الرد ورقيًا  "
        assertEquals(TripReplyPayload(id = row.id, revision = 2, response = "approved", source = "paper", notes = "وصل الرد ورقيًا"), reply.payload(row))
        reply.response = "pending"
        reply.source = "whatsapp"
        assertEquals("a waiting answer has no source, as on the server", "", reply.payload(row).source)
    }

    // MARK: Requests

    @Test
    fun loadingReadsTheSchoolWorkAddress() = runTest {
        val store = stubbedStore { 200 to fixture }
        store.load()
        assertEquals(2, store.data?.trips?.size)
        assertEquals("/api/school-work", seen.first().path)
        assertEquals(3, store.participants(tripID).size)
        assertEquals("أحمد خالد", store.trip(tripID)?.supervisor)
    }

    @Test
    fun savingATripSendsTripCreateAndReloads() = runTest {
        val store = stubbedStore { method ->
            if (method == "POST") 200 to """{"ok":true,"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"}""" else 200 to fixture
        }
        val id = store.create(draft())
        assertEquals(tripID, id)
        val posts = seen.filter { it.method == "POST" }
        assertEquals(1, posts.size)
        assertEquals("/api/school-work", posts.first().path)
        val sent = body(posts.first())
        assertEquals("trip-create", sent["op"]?.jsonPrimitive?.content)
        val payload = sent["data"]?.jsonObject
        assertEquals(tripID, payload?.get("id")?.jsonPrimitive?.content)
        assertEquals(listOf("s1", "s2"), payload?.get("studentIds")?.jsonArray?.map { it.jsonPrimitive.content })
        assertEquals("the list was reloaded", 2, store.data?.trips?.size)
        assertFalse(store.saving)
    }

    @Test
    fun aRefusedTripShowsTheReasonAndRetriesWithTheSameId() = runTest {
        val store = stubbedStore { 400 to """{"error":"اختر طلابًا نشطين من القائمة"}""" }
        val value = draft()
        val first = store.create(value)
        assertNull(first)
        assertEquals("اختر طلابًا نشطين من القائمة", store.actionError)
        store.create(value)
        val ids = seen.filter { it.body.isNotEmpty() }.mapNotNull { body(it)["data"]?.jsonObject?.get("id")?.jsonPrimitive?.content }
        assertEquals("a retry is the same trip, so the server makes no second one", listOf(tripID, tripID), ids)
    }

    @Test
    fun recordingAnAnswerSendsTripResponseWithTheRevisionAndReloads() = runTest {
        val store = stubbedStore { method -> if (method == "POST") 200 to """{"ok":true}""" else 200 to fixture }
        store.load()
        val row = store.participants(tripID).first { it.studentId == "s2" }
        val reply = TripReplyDraft(row)
        reply.response = "declined"
        reply.source = "whatsapp"
        reply.notes = "سفر"
        val saved = store.record(row, reply)
        assertTrue(saved)
        val post = seen.first { it.method == "POST" }
        val sent = body(post)
        assertEquals("/api/school-work", post.path)
        assertEquals("trip-response", sent["op"]?.jsonPrimitive?.content)
        val data = sent["data"]?.jsonObject
        assertEquals("$tripID:s2", data?.get("id")?.jsonPrimitive?.content)
        assertEquals("1", data?.get("revision")?.jsonPrimitive?.content)
        assertEquals("declined", data?.get("response")?.jsonPrimitive?.content)
        assertEquals("whatsapp", data?.get("source")?.jsonPrimitive?.content)
    }

    @Test
    fun aStaleAnswerIsRefusedAndTheListIsReloaded() = runTest {
        val store = stubbedStore { method ->
            if (method == "POST") 409 to """{"error":"تغير السجل لدى مستخدم آخر. حدّث البيانات وأعد المحاولة."}""" else 200 to fixture
        }
        store.load()
        val row = store.participants(tripID).first()
        val reply = TripReplyDraft(row)
        reply.response = "approved"
        reply.source = "paper"
        val saved = store.record(row, reply)
        assertFalse(saved)
        assertEquals("تغير السجل لدى مستخدم آخر. حدّث البيانات وأعد المحاولة.", store.actionError)
        assertEquals("the list was loaded again so the screen shows what is saved", 2, seen.count { it.method == "GET" })
    }

    // MARK: The printable forms

    @Test
    fun theFormsAreNamedForTheDayAndTheTripAndAreA4() {
        // Drawing the pages needs Android's PdfDocument; here the name, the page size and the page contents are checked.
        val trip = data().trips.first()
        assertEquals("consents-2026-12-20-3f2b8c1e.pdf", TripConsentPDF.fileName(trip))
        assertEquals(595, TripConsentPDF.pageWidth)
        assertEquals(842, TripConsentPDF.pageHeight)
        val rows = TripLogic.participants(data().participants, tripID)
        val page = TripConsentPDF.blocks(trip, rows[0], "مدرسة النور", "", arabic = true, lang = ar)
        assertEquals("مدرسة النور", page.first().text)
        assertTrue(page.any { it.text == "موافقة ولي الأمر على المشاركة" })
        assertTrue(page.any { it.text == "□ موافق          □ غير موافق" })
        assertTrue("no principal yet: a line to write the name on", page.any { it.text.startsWith("مدير المدرسة: ________________") })
        assertEquals("خطوة — 3F2B8C1E", TripConsentPDF.footer(trip, ar))
    }

    @Test
    fun noFormsAreWrittenForNobody() {
        val trip = data().trips.first()
        assertNull(TripConsentPDF.make(trip, emptyList(), "مدرسة", "", ar))
    }

    @Test
    fun theFormListsWhatTheWebsiteListsAndLeavesOutWhatIsEmpty() {
        val data = data()
        val row = data.participants.first { it.studentId == "s1" && it.tripId == tripID }
        val facts = TripConsentPDF.facts(data.trips[0], row, arabic = true, lang = ar)
        assertEquals(listOf("اسم الطالب", "الصف / الفصل", "التاريخ", "موعد التجمع", "موعد الانطلاق", "موعد العودة", "المشرف المسؤول"), facts.map { it.first })
        assertEquals("الأول / أ", facts[1].second)
        assertEquals("٧:٣٠ صباحًا", facts[3].second)
        val activity = TripConsentPDF.facts(data.trips[1], row, arabic = true, lang = ar)
        assertEquals(listOf("اسم الطالب", "الصف / الفصل", "الوجهة", "التاريخ", "موعد التجمع", "موعد العودة", "المشرف المسؤول"), activity.map { it.first })
        assertNotNull(TripConsentPDF.blocks(data.trips[1], row, "مدرسة", "مدير", arabic = true, lang = ar).firstOrNull { it.label == "الوجهة" })
    }

    companion object {
        private val fixture = """
        {"trips":[
           {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","kind":"trip","goal":"","executionStatus":"planning","actualDate":"","results":"","teacherNotes":"","completedAt":"","completedBy":"","activityToken":"secret","title":"رحلة إلى المتحف","destination":"","eventDate":"2026-12-20","meetingTime":"07:30","departureTime":"08:00","returnTime":"13:05","supervisor":"أحمد خالد","details":"يرجى إحضار وجبة خفيفة","status":"open","revision":1,"createdAt":"2026-12-11T05:00:00.000Z","actor":"وكيل"},
           {"id":"9a8b7c6d-1111-4222-8333-444455556666","kind":"activity","goal":"","executionStatus":"planning","title":"نشاط رياضي","destination":"الملعب","eventDate":"2026-12-15","meetingTime":"09:00","departureTime":"","returnTime":"11:00","supervisor":"سعد","details":"","status":"closed","revision":2,"createdAt":"2026-12-12T05:00:00.000Z","actor":"وكيل"}],
         "participants":[
           {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s3","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","phone":"0507654321","response":"declined","source":"whatsapp","notes":"سفر","recordedAt":"x","actor":"وكيل","revision":3,"participation":"pending","participationAt":"","participationBy":""},
           {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s2","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","phone":"","response":"pending","source":"","notes":"","recordedAt":"","actor":"","revision":1},
           {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s1","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","response":"approved","source":"paper","notes":"","recordedAt":"x","actor":"وكيل","revision":2},
           {"id":"9a8b7c6d-1111-4222-8333-444455556666:s1","tripId":"9a8b7c6d-1111-4222-8333-444455556666","studentId":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","response":"pending","source":"","notes":"","recordedAt":"","actor":"","revision":1}],
         "tasks":[],"evidence":[]}
        """.trimIndent()
    }
}
