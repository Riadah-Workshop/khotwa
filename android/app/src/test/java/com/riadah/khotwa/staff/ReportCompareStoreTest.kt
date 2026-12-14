package com.riadah.khotwa.staff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportCalendarSaved
import com.riadah.khotwa.features.staff.PeriodPick
import com.riadah.khotwa.features.staff.ReportLogic
import com.riadah.khotwa.features.staff.ReportScope
import com.riadah.khotwa.features.staff.ReportSlotName
import com.riadah.khotwa.features.staff.ReportStore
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.util.Locale
import java.util.zip.ZipInputStream

/** The reports of a comparison, the school calendar and the Excel files, through the store (ios/KhotwaTests/ReportCompareStoreTests.swift). */
class ReportCompareStoreTest {
    private lateinit var server: MockWebServer
    private val seen = mutableListOf<Seen>()

    private class Seen(val method: String, val path: String, val query: String?, val origin: String?, val body: String)

    /** What the test server answers: (status, body) for each request. */
    @Volatile
    private var handler: (Seen) -> Pair<Int, String> = { 200 to "{}" }

    @Before
    fun start() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val url = request.requestUrl
                val item = Seen(request.method ?: "GET", url?.encodedPath ?: "", url?.query, request.getHeader("Origin"), request.body.readUtf8())
                synchronized(seen) { seen.add(item) }
                val (status, body) = handler(item)
                return MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body)
            }
        }
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    private fun stubbed(language: AppLanguage = AppLanguage.AR): Pair<ReportStore, LanguageStore> {
        val api = ApiClient(CookieJar.NO_COOKIES, server.url("/"), "https://example.test", OkHttpClient())
        synchronized(seen) { seen.clear() }
        val lang = LanguageStore(null, language)
        return ReportStore(api, lang, null) to lang
    }

    private fun last(): Seen? = synchronized(seen) { seen.lastOrNull() }

    private fun count(): Int = synchronized(seen) { seen.size }

    private fun body(of: Seen?): JsonObject? = of?.let { Json.parseToJsonElement(it.body).jsonObject }

    private fun answers(post: Pair<Int, String>? = null) {
        handler = { request ->
            val query = request.query ?: ""
            when {
                request.method == "POST" && post != null -> post
                query.contains("op=setup") -> 200 to ReportFixtures.reportSetup
                else -> 200 to (if (query.contains("mode=brief")) ReportFixtures.reportBrief else ReportFixtures.reportDetail)
            }
        }
    }

    private fun queries(month: Int): List<Query> {
        val number = String.format(Locale.ROOT, "%02d", month)
        return listOf(Query("from", "2026-$number-01"), Query("to", "2026-$number-28"), Query("mode", "detail"))
    }

    // MARK: The other reports of a comparison

    @Test
    fun anotherReportLoadsIntoItsOwnSlot() = runTest {
        val (store, _) = stubbed()
        answers()
        store.loadSlot(ReportSlotName.OTHER, queries(11))
        assertEquals(2, store.slot(ReportSlotName.OTHER).data?.classes?.size)
        assertFalse(store.slot(ReportSlotName.OTHER).loading)
        assertNull(store.slot(ReportSlotName.OTHER).error)
        assertNull("the other slots are untouched", store.slot(ReportSlotName.STUDENT_NOW).data)
        assertEquals("/api/attendance-report", last()?.path)
        assertNull("the report on the overview is not replaced", store.report)
    }

    @Test
    fun aFailedSlotKeepsWhatItShowedAndSaysWhy() = runTest {
        val (store, _) = stubbed()
        answers()
        store.loadSlot(ReportSlotName.OTHER, queries(11))
        handler = { 400 to """{"error":"الفترة أطول من المسموح (أكثر من 400 يوم)"}""" }
        store.loadSlot(ReportSlotName.OTHER, queries(10))
        assertEquals("الفترة أطول من المسموح (أكثر من 400 يوم)", store.slot(ReportSlotName.OTHER).error)
        assertNotNull("the answer before stays on screen", store.slot(ReportSlotName.OTHER).data)
        assertFalse(store.slot(ReportSlotName.OTHER).loading)
        assertNull("the message belongs to the slot, not to the whole screen", store.loadError)
        answers()
        store.loadSlot(ReportSlotName.OTHER, queries(9))
        assertNull(store.slot(ReportSlotName.OTHER).error)
    }

    @Test
    fun nothingToCompareEmptiesTheSlot() = runTest {
        val (store, _) = stubbed()
        answers()
        store.loadSlot(ReportSlotName.STUDENT_NOW, queries(11))
        assertNotNull(store.slot(ReportSlotName.STUDENT_NOW).data)
        val asked = count()
        store.loadSlot(ReportSlotName.STUDENT_NOW, null)
        assertNull(store.slot(ReportSlotName.STUDENT_NOW).data)
        assertEquals("no request for nothing", asked, count())
    }

    // MARK: The school calendar

    private val savedJson =
        """{"ok":true,"calendar":{"year":{"from":"2026-08-15","to":"2027-06-30"},"terms":[{"from":"2026-08-15","to":"2026-12-31"},{"from":"2027-01-10","to":"2027-06-30"}]},"custom":true,"stale":false}"""

    private fun savedCalendar(): ReportCalendar = KhotwaJson.decodeFromString(ReportCalendarSaved.serializer(), savedJson).calendar

    @Test
    fun savingTheCalendarSendsItAndTheReportsUseItAtOnce() = runTest {
        val (store, _) = stubbed()
        answers(post = 200 to savedJson)
        store.loadSetup()
        val done = store.saveCalendar(savedCalendar())
        assertTrue(done)
        val request = last()
        assertNotNull(request)
        assertEquals("POST", request?.method)
        assertEquals("/api/attendance-report", request?.path)
        assertEquals("https://example.test", request?.origin)
        val sent = body(request)
        assertNotNull(sent)
        assertEquals("calendar", sent?.get("op")?.jsonPrimitive?.content)
        val calendar = sent?.get("calendar")?.jsonObject
        assertNotNull(calendar)
        assertEquals("2026-08-15", calendar?.get("year")?.jsonObject?.get("from")?.jsonPrimitive?.content)
        assertEquals(2, calendar?.get("terms")?.jsonArray?.size)
        assertEquals("the setup now has the new terms", 2, store.setup?.calendar?.terms?.size)
        assertEquals(true, store.setup?.custom)
        assertEquals("2026-12-11", store.setup?.today)
        assertEquals("the grades are the ones loaded before", 2, store.setup?.grades?.size)
        assertNull(store.actionError)
        assertFalse(store.savingCalendar)
    }

    @Test
    fun goingBackToTheApproximateCalendar() = runTest {
        val (store, _) = stubbed()
        val back =
            """{"ok":true,"calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2026-11-15"},{"from":"2026-11-16","to":"2027-03-01"},{"from":"2027-03-02","to":"2027-07-31"}]},"custom":false,"stale":false}"""
        answers(post = 200 to savedJson)
        store.loadSetup()
        store.saveCalendar(savedCalendar())
        assertEquals(true, store.setup?.custom)
        answers(post = 200 to back)
        val done = store.resetCalendar()
        assertTrue(done)
        val sent = body(last())
        assertNotNull(sent)
        assertEquals("reset-calendar", sent?.get("op")?.jsonPrimitive?.content)
        assertNull("a reset sends no calendar", sent?.get("calendar"))
        assertEquals(false, store.setup?.custom)
        assertEquals(3, store.setup?.calendar?.terms?.size)
    }

    @Test
    fun aRefusedCalendarChangesNothingAndSaysWhy() = runTest {
        val (store, _) = stubbed()
        answers(post = 400 to """{"error":"التقويم الدراسي غير صحيح"}""")
        store.loadSetup()
        val before = store.setup
        val done = store.saveCalendar(savedCalendar())
        assertFalse(done)
        assertEquals("التقويم الدراسي غير صحيح", store.actionError)
        assertEquals("the calendar on screen is the one the school has", before?.calendar, store.setup?.calendar)
        assertFalse(store.savingCalendar)
    }

    @Test
    fun theNextSaveClearsTheMessageOfTheLastOne() = runTest {
        val (store, _) = stubbed()
        answers(post = 503 to "")
        store.loadSetup()
        val calendar = savedCalendar()
        store.saveCalendar(calendar)
        assertNotNull(store.actionError)
        answers(post = 200 to savedJson)
        store.saveCalendar(calendar)
        assertNull(store.actionError)
    }

    // MARK: The Excel files

    /** The cells of the one sheet of a file ReportExport wrote, row by row (inline strings; a missing cell reads as ""). */
    private fun table(data: ByteArray): List<List<String>> {
        var sheet: String? = null
        ZipInputStream(ByteArrayInputStream(data)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.name == "xl/worksheets/sheet1.xml") sheet = zip.readBytes().toString(Charsets.UTF_8)
            }
        }
        val xml = sheet ?: error("no sheet in the file")
        val rows = mutableListOf<List<String>>()
        val rowPattern = Regex("<row[^>]*>(.*?)</row>")
        val cellPattern = Regex("<c r=\"([A-Z]+)[0-9]+\"[^>]*><is><t[^>]*>(.*?)</t></is></c>")
        for (row in rowPattern.findAll(xml)) {
            val cells = mutableListOf<String>()
            for (cell in cellPattern.findAll(row.groupValues[1])) {
                var column = 0
                for (letter in cell.groupValues[1]) column = column * 26 + (letter - 'A' + 1)
                while (cells.size < column - 1) cells.add("")
                cells.add(unescape(cell.groupValues[2]))
            }
            rows.add(cells)
        }
        return rows
    }

    private fun unescape(text: String): String =
        text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")

    private suspend fun firstReport(store: ReportStore, mode: String) {
        store.loadSetup()
        val setup = store.setup
        assertNotNull(setup)
        if (setup == null) return
        val period = ReportLogic.resolve(PeriodPick(), setup.today, setup.calendar)
        assertNotNull(period)
        if (period == null) return
        store.loadReport(ReportLogic.reportQuery(period, mode, ReportScope(), setup))
    }

    @Test
    fun aLoadedDetailedReportHasTwoExcelFilesThatReadBack() = runTest {
        val (store, _) = stubbed()
        answers()
        firstReport(store, "detail")
        assertEquals(listOf("classes", "students"), store.exports.map { it.id })
        assertEquals(
            listOf("attendance-detail-2026-12-01_2026-12-11-classes.xlsx", "attendance-detail-2026-12-01_2026-12-11-students.xlsx"),
            store.exports.map { it.fileName },
        )
        val classes = table(store.exports[0].data)
        assertEquals(listOf("الصف", "الفصل", "الطلاب", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"), classes[0])
        assertEquals(listOf("الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"), classes[1])
        val students = table(store.exports[1].data)
        assertEquals(listOf("سارة أحمد", "الصف الأول", "أ", "8", "1", "3", "75", "25"), students[1])
    }

    @Test
    fun aBriefReportHasOneExcelFileAndAClearedReportNone() = runTest {
        val (store, _) = stubbed()
        answers()
        firstReport(store, "brief")
        assertEquals(listOf("classes"), store.exports.map { it.id })
        assertEquals("attendance-summary-2026-12-01_2026-12-11-classes.xlsx", store.exports.firstOrNull()?.fileName)
        store.clearReport()
        assertTrue(store.exports.isEmpty())
    }

    @Test
    fun theFilesAreWrittenAgainInTheNewLanguage() = runTest {
        val (store, lang) = stubbed(AppLanguage.AR)
        answers()
        firstReport(store, "detail")
        lang.choose(AppLanguage.EN)
        store.rebuildExports()
        val classes = table(store.exports[0].data)
        assertEquals(listOf("Grade", "Class", "Students", "Present", "Late", "Absent", "Attendance %", "Absence %"), classes[0])
        assertEquals(listOf("الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"), classes[1])
    }

    @Test
    fun aFailedReportKeepsTheFilesOfTheOneOnScreen() = runTest {
        val (store, _) = stubbed()
        answers()
        firstReport(store, "detail")
        val files = store.exports
        handler = { 503 to "" }
        store.loadReport(queries(10))
        assertEquals(files, store.exports)
    }
}
