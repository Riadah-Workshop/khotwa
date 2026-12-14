package com.riadah.khotwa.staff

import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.features.staff.RepeatedAbsence
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Repeated absence: school days, who qualifies, the parent's message and the follow-up's writes (ios/KhotwaTests/RepeatedAbsenceTests.swift). */
class RepeatedAbsenceTest {
    // 2026-12-06 is a Sunday, so 06…10 are school days, 11 is Friday, 12 Saturday and 13 a Sunday again.

    private lateinit var stub: StaffStub

    @Before
    fun start() {
        stub = StaffStub().start()
    }

    @After
    fun stop() {
        stub.stop()
    }

    private fun decode(json: String): StaffData = KhotwaJson.decodeFromString(StaffData.serializer(), json)

    private fun student(id: String, active: Int = 1): String =
        """{"id":"$id","name":"طالب $id","grade":"الأول","classroom":"أ","guardian":"","phone":"0501234567","active":$active}"""

    private fun row(student: String, date: String, status: String = "absent", round: String = "r1", stamp: String = "2026-12-01T05:00:00.000Z"): String =
        """{"id":"$date:$student","roundId":"$round","studentId":"$student","date":"$date","name":"x","grade":"الأول","classroom":"أ","status":"$status","notes":"","updatedAt":"$stamp"}"""

    private fun data(students: List<String>, rows: List<String>, approved: Boolean = true): StaffData {
        val completed = if (approved) 1 else 0
        val round = """{"id":"r1","date":"2026-12-06","grade":"الأول","classroom":"أ","revision":1,"completed":$completed,"total":1}"""
        val other = """{"id":"r2","date":"2026-12-07","grade":"الأول","classroom":"أ","revision":1,"completed":0,"total":1}"""
        val json = """{"students":[${students.joinToString(",")}],"attendance":[${rows.joinToString(",")}],"cases":[],"attendanceRounds":[$round,$other]}"""
        return decode(json)
    }

    private fun pattern(value: StaffData, id: String): RepeatedAbsence.Pattern {
        val all = RepeatedAbsence.patterns(value.students, value.attendance, value.attendanceRounds ?: emptyList())
        return checkNotNull(all.firstOrNull { it.studentId == id })
    }

    // MARK: School days

    @Test
    fun fridayAndSaturdayAreNotSchoolDays() {
        assertTrue(RepeatedAbsence.isSchoolDay("2026-12-06"))
        assertTrue(RepeatedAbsence.isSchoolDay("2026-12-10"))
        assertFalse(RepeatedAbsence.isSchoolDay("2026-12-11"))
        assertFalse(RepeatedAbsence.isSchoolDay("2026-12-12"))
        assertFalse("a day that does not exist", RepeatedAbsence.isSchoolDay("2026-02-30"))
        assertFalse(RepeatedAbsence.isSchoolDay("12/10/2026"))
    }

    @Test
    fun aThursdayIsFollowedByTheSunday() {
        assertEquals("2026-12-07", RepeatedAbsence.nextSchoolDay("2026-12-06"))
        assertEquals("2026-12-13", RepeatedAbsence.nextSchoolDay("2026-12-10"))
        assertEquals("across the new year", "2027-01-03", RepeatedAbsence.nextSchoolDay("2026-12-31"))
    }

    // MARK: Who qualifies

    @Test
    fun threeSchoolDaysInARowQualify() {
        val value = data(listOf(student("a")), listOf(row("a", "2026-12-06"), row("a", "2026-12-07"), row("a", "2026-12-08")))
        val found = pattern(value, "a")
        assertEquals(3, found.longest)
        assertTrue(found.consecutive)
        assertFalse(found.intermittent)
        assertEquals("2026-12-08", found.lastAbsent)
        assertEquals(setOf("a"), RepeatedAbsence.eligibleIDs(value))
    }

    @Test
    fun theWeekendDoesNotBreakARun() {
        val value = data(listOf(student("b")), listOf(row("b", "2026-12-09"), row("b", "2026-12-10"), row("b", "2026-12-13")))
        val found = pattern(value, "b")
        assertEquals("Wednesday, Thursday and the next Sunday follow each other", 3, found.longest)
        assertTrue(found.consecutive)
    }

    @Test
    fun aGapBreaksTheRun() {
        val value = data(listOf(student("c")), listOf(row("c", "2026-12-06"), row("c", "2026-12-07"), row("c", "2026-12-09")))
        val found = pattern(value, "c")
        assertEquals(2, found.longest)
        assertFalse(found.eligible)
        assertEquals(3, found.total)
    }

    @Test
    fun tenAbsencesQualifyEvenWithGaps() {
        val dates = listOf(
            "2026-11-01", "2026-11-03", "2026-11-08", "2026-11-10", "2026-11-15",
            "2026-11-17", "2026-11-22", "2026-11-24", "2026-11-29", "2026-12-01",
        )
        val value = data(listOf(student("d")), dates.map { row("d", it) })
        val found = pattern(value, "d")
        assertEquals(10, found.total)
        assertEquals(1, found.longest)
        assertTrue(found.intermittent)
        assertFalse(found.consecutive)
        assertTrue(found.eligible)
    }

    @Test
    fun fridayRecordsAreIgnored() {
        val value = data(listOf(student("e")), listOf(row("e", "2026-12-10"), row("e", "2026-12-11"), row("e", "2026-12-13")))
        val found = pattern(value, "e")
        assertEquals("the Friday row is not counted", 2, found.total)
        assertEquals(2, found.longest)
    }

    @Test
    fun onlyApprovedRoundsAndActiveStudentsCount() {
        val rows = listOf(
            row("f", "2026-12-06"), row("f", "2026-12-07", round = "r2"), row("f", "2026-12-08"),
            row("g", "2026-12-06"), row("g", "2026-12-07"), row("g", "2026-12-08"),
        )
        val value = data(listOf(student("f"), student("g", active = 0)), rows)
        val found = pattern(value, "f")
        assertEquals("the row of a round that was never approved is left out", listOf("2026-12-06", "2026-12-08"), found.dates)
        val all = RepeatedAbsence.patterns(value.students, value.attendance, value.attendanceRounds ?: emptyList())
        assertNull("an archived student has no follow-up", all.firstOrNull { it.studentId == "g" })
        val none = data(listOf(student("f")), rows, approved = false)
        assertTrue(RepeatedAbsence.eligibleIDs(none).isEmpty())
    }

    @Test
    fun theLatestSaveOfADayWins() {
        val rows = listOf(
            row("h", "2026-12-06", "absent", stamp = "2026-12-06T05:00:00.000Z"),
            row("h", "2026-12-06", "late", stamp = "2026-12-06T06:00:00.000Z"),
            row("h", "2026-12-07", "absent", stamp = "2026-12-07T05:00:00.000Z"),
            row("h", "2026-12-07", "present", stamp = "2026-12-07T05:00:00.000Z"),
        )
        val value = data(listOf(student("h")), rows)
        val found = pattern(value, "h")
        assertEquals("a later «late» and a tie won by «present» both cancel the absence", 0, found.total)
    }

    // MARK: The parent's message

    @Test
    fun thePhoneRuleIsTheWebsites() {
        assertEquals("966501234567", RepeatedAbsence.phone("0501234567"))
        assertEquals("966501234567", RepeatedAbsence.phone("501234567"))
        assertEquals("966501234567", RepeatedAbsence.phone("+966 50 123 4567"))
        assertEquals("966501234567", RepeatedAbsence.phone("00966501234567"))
        assertEquals("966501234567", RepeatedAbsence.phone("966 0501234567"))
        assertEquals("Arabic-Indic digits", "966501234567", RepeatedAbsence.phone("٠٥٠١٢٣٤٥٦٧"))
        assertEquals("Persian digits", "966501234567", RepeatedAbsence.phone("۰۵۰۱۲۳۴۵۶۷"))
        assertEquals("966501234567", RepeatedAbsence.phone("(050) 123-4567"))
        assertEquals("another country's number stays", "447911123456", RepeatedAbsence.phone("447911123456"))
        assertEquals("", RepeatedAbsence.phone("05012"))
        assertEquals("letters make it invalid", "", RepeatedAbsence.phone("0501234567 ext 5"))
        assertEquals("", RepeatedAbsence.phone(""))
        assertEquals("too long", "", RepeatedAbsence.phone("0123456789012345678"))
    }

    @Test
    fun theMessageIsTheWebsitesText() {
        val text = RepeatedAbsence.message(name = "سارة أحمد", total = 4, lastAbsent = "2026-12-10", school = "مدرسة النور")
        assertEquals(
            "ولي أمر الطالب سارة أحمد، السلام عليكم.\nمدرسة النور\nبلغ غياب الطالب 4 أيام، وآخر غياب بتاريخ 2026-12-10. نأمل التواصل مع شؤون الطلاب لتوضيح الأسباب ومتابعة انتظام الطالب.\nمع تحيات شؤون الطلاب.",
            text,
        )
    }

    @Test
    fun theWhatsAppLinkNeedsAValidNumber() {
        assertNull(RepeatedAbsence.whatsappURL(phone = "abc", message = "x"))
        assertEquals("https://wa.me/966501234567?text=a%20b", RepeatedAbsence.whatsappURL(phone = "0501234567", message = "a b"))
    }

    // MARK: Writing

    @Test
    fun theFollowUpsAndTheirHistoryDecode() {
        val value = decode(StaffAttendanceFixtures.staffFollowUps)
        assertEquals(2, value.absenceFollowups?.size)
        val store = stub.store()
        store.data = value
        assertEquals(4, store.absenceFollow(of = "s1")?.totalCount)
        assertNull(store.absenceFollow(of = "nobody"))
        val history = RepeatedAbsence.history(value.absenceEvents ?: emptyList(), studentID = "s1")
        assertEquals("newest first, and a day-by-day notice is not part of it", listOf("e3", "e1"), history.map { it.id })
    }

    @Test
    fun savingAFollowUpSendsTheStatusContactNotesAndKind() = runTest {
        stub.answers(post = 200 to """{"ok":true}""", get = StaffAttendanceFixtures.staffFollowUps)
        val store = stub.store()
        val saved = store.absenceFollow("s1", status = "done", contact = "sent", notes = "  تم التواصل مع ولي الأمر  ", kind = "sent")
        assertTrue(saved)
        val sent = stub.posts.first().json
        assertEquals("absence-follow", sent.getValue("op").jsonPrimitive.content)
        val payload = sent.getValue("data").jsonObject
        assertEquals("s1", payload.getValue("studentId").jsonPrimitive.content)
        assertEquals("done", payload.getValue("status").jsonPrimitive.content)
        assertEquals("sent", payload.getValue("contactStatus").jsonPrimitive.content)
        assertEquals("تم التواصل مع ولي الأمر", payload.getValue("notes").jsonPrimitive.content)
        assertEquals("sent", payload.getValue("kind").jsonPrimitive.content)
        assertEquals("the data was reloaded", 1, stub.gets.size)
    }

    @Test
    fun aServerRefusalIsShown() = runTest {
        stub.answer = { 404 to """{"error":"حالة المتابعة غير موجودة"}""" }
        val store = stub.store()
        val saved = store.absenceFollow("zz", status = "open", contact = "none", notes = "x", kind = "update")
        assertFalse(saved)
        assertEquals("حالة المتابعة غير موجودة", store.actionError)
    }
}
