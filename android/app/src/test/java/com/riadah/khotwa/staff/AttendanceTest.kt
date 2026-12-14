package com.riadah.khotwa.staff

import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.features.staff.AttendanceLogic
import com.riadah.khotwa.features.staff.RosterEntry
import com.riadah.khotwa.features.staff.RoundMark
import com.riadah.khotwa.features.staff.RoundModel
import com.riadah.khotwa.features.staff.StaffStore
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The attendance round, its draft, the notices and the store's writes (ios/KhotwaTests/AttendanceTests.swift). */
class AttendanceTest {
    private val day = "2026-12-10"
    private val grade = "الأول"
    private val classroom = "أ"

    private lateinit var stub: StaffStub

    @Before
    fun start() {
        stub = StaffStub().start()
    }

    @After
    fun stop() {
        stub.stop()
    }

    private fun data(json: String = StaffAttendanceFixtures.staffAttendance): StaffData = KhotwaJson.decodeFromString(StaffData.serializer(), json)

    private fun row(json: String): StaffAttendance = KhotwaJson.decodeFromString(StaffAttendance.serializer(), json)

    private fun loadedStore(): StaffStore {
        val store = stub.store()
        store.data = data()
        return store
    }

    private fun JsonObject.text(key: String): String? = this[key]?.jsonPrimitive?.content

    private fun JsonObject.payload(): JsonObject = getValue("data").jsonObject

    // MARK: Data

    @Test
    fun roundsEventsAndRowsDecode() {
        val value = data()
        assertEquals(2, value.attendanceRounds?.size)
        assertEquals(2, value.attendanceRounds?.first()?.revision)
        assertEquals(1, value.attendanceRounds?.first()?.completed)
        assertEquals(5, value.absenceEvents?.size)
        assertEquals(AttendanceLogic.roundID(day, grade, classroom), value.attendance.first().roundId)
        assertEquals("2026-12-10:s1", value.attendance.first().rowID)
    }

    @Test
    fun aRowWithoutAnIdUsesTheWebsiteId() {
        val value = row("""{"studentId":"s9","date":"2026-12-01","status":"present"}""")
        assertEquals("2026-12-01:s9", value.rowID)
    }

    @Test
    fun theOlderStaffDataStillDecodes() {
        val value = data(StaffAttendanceFixtures.staffData)
        assertNull(value.attendanceRounds)
        assertNull(value.absenceEvents)
    }

    // MARK: The round and its id

    @Test
    fun aRoundIdIsTheWebsitesJSONArray() {
        assertEquals("[\"2026-12-10\",\"الأول\",\"أ\"]", AttendanceLogic.roundID(day, grade, classroom))
        assertFalse("a slash is not escaped, as JSON.stringify does", AttendanceLogic.roundID(day, "الصف/1", classroom).contains("\\"))
    }

    @Test
    fun gradesAndClassesComeFromActiveStudentsAndRounds() {
        val value = data()
        assertEquals("a grade with only an inactive student is not offered", listOf(grade), AttendanceLogic.grades(value))
        assertEquals(listOf("أ", "ب"), AttendanceLogic.classrooms(value, grade, day))
    }

    @Test
    fun theRosterOfASavedRoundIsWhoWasSavedAndOtherwiseTheActiveClass() {
        val value = data()
        val saved = AttendanceLogic.roster(value, day, grade, classroom)
        assertEquals("a student who joined later is not in an approved round", listOf("s1", "s2"), saved.map { it.id })
        assertEquals(listOf("سارة أحمد", "منى خالد"), saved.map { it.name })
        val fresh = AttendanceLogic.roster(value, "2026-12-11", grade, classroom)
        assertEquals("an unsaved day lists the class's active students by name", listOf("s1", "s2", "s5"), fresh.map { it.id })
    }

    @Test
    fun theDraftStartsFromWhatWasSavedAndEverybodyElsePresent() {
        val value = data()
        val roster = AttendanceLogic.roster(value, day, grade, classroom)
        val rows = AttendanceLogic.saved(value, AttendanceLogic.roundID(day, grade, classroom))
        val draft = AttendanceLogic.startingDraft(roster, rows)
        assertEquals(RoundMark(status = "absent", notes = "مريضة"), draft["s1"])
        assertEquals("present", draft["s2"]?.status)
        val blank = AttendanceLogic.startingDraft(roster, emptyList())
        assertEquals(listOf("present", "present"), blank.values.map { it.status })
    }

    @Test
    fun theRosterIsOutdatedOnlyTodayAndOnlyWhenTheClassChanged() {
        val value = data()
        assertTrue("s5 joined after the round was approved", AttendanceLogic.isOutdated(value, day, grade, classroom, today = day))
        assertFalse("an earlier day is never outdated", AttendanceLogic.isOutdated(value, day, grade, classroom, today = "2026-12-11"))
        assertFalse(
            "a day without a round has nothing to update",
            AttendanceLogic.isOutdated(value, "2026-12-11", grade, classroom, today = "2026-12-11"),
        )
    }

    @Test
    fun countsTreatLateAsPresent() {
        val roster = listOf(RosterEntry("a", "أ"), RosterEntry("b", "ب"), RosterEntry("c", "ج"), RosterEntry("d", "د"))
        val draft = mapOf(
            "a" to RoundMark(status = "present", notes = ""),
            "b" to RoundMark(status = "late", notes = ""),
            "c" to RoundMark(status = "absent", notes = ""),
        )
        val counts = AttendanceLogic.counts(roster, draft)
        assertEquals(AttendanceLogic.Counts(total = 4, present = 3, late = 1, absent = 1), counts)
    }

    @Test
    fun thePayloadCoversTheWholeRosterAndNeverSendsUnmarked() {
        val roster = listOf(RosterEntry("a", "أ"), RosterEntry("b", "ب"))
        val payload = AttendanceLogic.payload(day, grade, classroom, 4, roster, mapOf("a" to RoundMark(status = "late", notes = "زحام")))
        assertEquals(4, payload.revision)
        assertEquals(listOf("a", "b"), payload.records.map { it.studentId })
        assertEquals(listOf("late", "present"), payload.records.map { it.status })
        assertEquals("زحام", payload.records.first().notes)
    }

    // MARK: The parent's notice

    @Test
    fun noticeStateFollowsTheWebsiteRule() {
        val value = data()
        val events = value.absenceEvents ?: emptyList()
        val s1 = value.attendance.first { it.rowID == "2026-12-10:s1" }
        val s3 = value.attendance.first { it.rowID == "2026-12-09:s3" }
        assertEquals("a confirmed send wins over an opened one", "sent", AttendanceLogic.notice(s1, events).status)
        assertEquals("a send for another day does not count", "opened", AttendanceLogic.notice(s3, events).status)
        assertEquals("none", AttendanceLogic.notice(s3, emptyList()).status)
    }

    @Test
    fun theAbsenceMessageIsTheWebsitesText() {
        val value = data()
        val s1 = value.attendance.first { it.rowID == "2026-12-10:s1" }
        val today = AttendanceLogic.absenceMessage(s1, today = day, deputy = "أ. خالد", school = "مدرسة النور")
        assertEquals(
            "السلام عليكم،\nابنكم سارة أحمد غائب اليوم الموافق 2026-12-10.\nالصف: الأول — الفصل: أ\nوكيل شؤون الطلاب: أ. خالد\nمدرسة النور",
            today,
        )
        val later = AttendanceLogic.absenceMessage(s1, today = "2026-12-11", deputy = " ", school = "")
        assertTrue(later.contains("غائب بتاريخ 2026-12-10."))
        assertTrue(later.contains("وكيل شؤون الطلاب: ________________"))
        assertTrue(later.endsWith("مدرسة الحرمين الابتدائية بالخبر"))
    }

    // MARK: The draft of a class

    private fun model(value: StaffData): RoundModel {
        val result = RoundModel()
        result.date = day
        result.sync(value)
        return result
    }

    @Test
    fun theFirstVisitChoosesTheFirstGradeAndClass() {
        val value = data()
        val result = model(value)
        assertEquals(grade, result.grade)
        assertEquals(classroom, result.classroom)
        assertEquals("absent", result.status("s1"))
        assertEquals("مريضة", result.notes("s1"))
        assertFalse(result.dirty)
        assertEquals(2, result.baseRevision)
    }

    @Test
    fun markingMakesTheDraftDirtyAndALaterSyncKeepsIt() {
        val value = data()
        val result = model(value)
        result.mark("s2", "late")
        assertTrue(result.dirty)
        result.sync(value)
        assertEquals("fresh data does not erase unsaved marks", "late", result.status("s2"))
        val counts = result.counts(result.roster(value))
        assertEquals(AttendanceLogic.Counts(total = 2, present = 1, late = 1, absent = 1), counts)
    }

    @Test
    fun aColleaguesSaveIsNoticedAndTheDraftCanBeReloaded() {
        val value = data()
        val result = model(value)
        result.mark("s2", "absent")
        assertFalse(result.changedElsewhere(value))
        val newer = data(StaffAttendanceFixtures.staffAttendance.replace("\"revision\":2", "\"revision\":3"))
        assertTrue(result.changedElsewhere(newer))
        result.reload(newer)
        assertFalse(result.dirty)
        assertEquals(3, result.baseRevision)
        assertFalse(result.changedElsewhere(newer))
        assertEquals("present", result.status("s2"))
    }

    @Test
    fun everybodyPresentKeepsTheLateOnes() {
        val value = data()
        val result = model(value)
        result.mark("s2", "late")
        result.allPresent(value)
        assertEquals("present", result.status("s1"))
        assertEquals("late", result.status("s2"))
    }

    @Test
    fun searchAndAbsentOnlyNarrowTheList() {
        val value = data()
        val result = model(value)
        val roster = result.roster(value)
        result.search = "منى"
        assertEquals(listOf("s2"), result.visible(roster).map { it.id })
        result.search = ""
        result.absentsOnly = true
        assertEquals(listOf("s1"), result.visible(roster).map { it.id })
    }

    @Test
    fun movingToAnotherClassDropsTheDraftAndLoadsTheOther() {
        val value = data()
        val result = model(value)
        result.mark("s2", "absent")
        result.move(classroom = "ب", data = value)
        assertEquals("ب", result.classroom)
        assertFalse(result.dirty)
        assertEquals(listOf("s3"), result.roster(value).map { it.id })
        result.move(date = "2026-12-09", data = value)
        assertEquals("the saved round of that day is shown", "absent", result.status("s3"))
        assertEquals(1, result.baseRevision)
    }

    @Test
    fun savingQuotesTheRevisionTheDraftWasLoadedAt() {
        val value = data()
        val result = model(value)
        result.mark("s2", "absent")
        val payload = result.payload(value)
        assertEquals(2, payload.revision)
        assertEquals(listOf("absent", "absent"), payload.records.map { it.status })
    }

    // MARK: Writing

    @Test
    fun approvingARoundSendsTheAttendanceOpAndReloads() = runTest {
        stub.answers(post = 200 to """{"ok":true,"total":2,"present":1,"late":0,"absent":1}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = stub.store()
        val value = data()
        store.data = value
        val result = model(value)
        result.mark("s2", "absent")
        val saved = store.saveRound(result.payload(value))
        assertTrue(saved)
        val sent = stub.posts.first().json
        assertEquals("attendance", sent.text("op"))
        val payload = sent.payload()
        assertEquals(day, payload.text("date"))
        assertEquals(grade, payload.text("grade"))
        assertEquals(classroom, payload.text("classroom"))
        assertEquals(2, payload.getValue("revision").jsonPrimitive.int)
        assertEquals(2, payload.getValue("records").jsonArray.size)
        assertEquals("the data was reloaded", 1, stub.gets.size)
        assertFalse(store.saving)
    }

    @Test
    fun aStaleRevisionIsShownAndTheDataIsReloaded() = runTest {
        stub.answers(post = 409 to """{"error":"تغير الحصر لدى مستخدم آخر. أعد تحميله قبل الاعتماد."}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = stub.store()
        val value = data()
        store.data = value
        val saved = store.saveRound(model(value).payload(value))
        assertFalse(saved)
        assertNotNull(store.actionError)
        assertEquals("what is really saved is shown again", 1, stub.gets.size)
    }

    @Test
    fun markingAnAbsentStudentLateQuotesTheRoundsRevision() = runTest {
        stub.answers(post = 200 to """{"ok":true}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = loadedStore()
        val record = checkNotNull(store.attendanceRecord("2026-12-10:s1"))
        val done = store.markLate(record)
        assertTrue(done)
        val sent = stub.posts.first().json
        assertEquals("attendance-late", sent.text("op"))
        val payload = sent.payload()
        assertEquals(AttendanceLogic.roundID(day, grade, classroom), payload.text("roundId"))
        assertEquals("s1", payload.text("studentId"))
        assertEquals(2, payload.getValue("revision").jsonPrimitive.int)
    }

    @Test
    fun aRowWithoutARoundCannotBeCorrectedAndNothingIsSent() = runTest {
        stub.answer = { 200 to """{"ok":true}""" }
        val store = loadedStore()
        val value = row("""{"studentId":"s1","date":"2026-12-10","status":"absent"}""")
        val done = store.markLate(value)
        assertFalse(done)
        assertNotNull(store.actionError)
        assertTrue(stub.seen.isEmpty())
    }

    @Test
    fun aScanSendsTheDayAndTheTrimmedCode() = runTest {
        stub.answers(
            post = 200 to """{"ok":true,"scanned":true,"name":"سارة أحمد","total":2,"present":2,"late":0,"absent":0}""",
            get = StaffAttendanceFixtures.staffAttendance,
        )
        val store = stub.store()
        val answer = store.scan(date = day, code = " 0000123456789012 ")
        assertEquals("سارة أحمد", answer?.name)
        assertNull(answer?.duplicate)
        val sent = stub.posts.first().json
        assertEquals("attendance-scan", sent.text("op"))
        val payload = sent.payload()
        assertEquals(day, payload.text("date"))
        assertEquals("0000123456789012", payload.text("code"))
    }

    @Test
    fun aDuplicateScanIsRecognised() = runTest {
        stub.answers(post = 200 to """{"ok":true,"duplicate":true,"name":"سارة أحمد"}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = stub.store()
        val answer = store.scan(date = day, code = "1")
        assertEquals(true, answer?.duplicate)
    }

    @Test
    fun aUnknownCodeShowsTheServersMessage() = runTest {
        stub.answer = { 400 to """{"error":"لم يُعثر على طالب نشط بهذا الباركود."}""" }
        val store = stub.store()
        val answer = store.scan(date = day, code = "9")
        assertNull(answer)
        assertEquals("لم يُعثر على طالب نشط بهذا الباركود.", store.actionError)
    }

    @Test
    fun theNoticeIsRecordedAsOpenedThenSent() = runTest {
        stub.answers(post = 200 to """{"ok":true}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = loadedStore()
        val record = checkNotNull(store.attendanceRecord("2026-12-09:s3"))
        val first = store.absenceNotice(record, status = "opened", message = " نص ")
        val second = store.absenceNotice(record, status = "sent", message = "نص")
        assertTrue(first && second)
        val sent = stub.posts.map { it.json }
        assertEquals(2, sent.size)
        assertEquals("attendance-notification", sent[0].text("op"))
        val payload = sent[0].payload()
        assertEquals("2026-12-09:s3", payload.text("attendanceId"))
        assertEquals("opened", payload.text("status"))
        assertEquals("نص", payload.text("message"))
        assertEquals("sent", sent[1].payload().text("status"))
    }

    @Test
    fun updatingTheClassListsSendsAnEmptyBody() = runTest {
        stub.answers(post = 200 to """{"ok":true}""", get = StaffAttendanceFixtures.staffAttendance)
        val store = loadedStore()
        val done = store.syncRoster()
        assertTrue(done)
        val sent = stub.posts.first().json
        assertEquals("attendance-roster-sync", sent.text("op"))
        assertEquals(0, sent.payload().size)
    }

    @Test
    fun theStoreKnowsTheDeputyAndTheNoticeState() {
        val store = loadedStore()
        assertEquals("أ. خالد", store.deputyName)
        val record = checkNotNull(store.attendanceRecord("2026-12-10:s1"))
        assertEquals("sent", store.noticeStatus(record))
        assertNull(store.attendanceRecord("missing"))
    }
}
