package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffAbsenceEvent
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffRound
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.features.absence.NoorReport
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.Collator
import java.util.Locale

/** One student's mark in a round that is being written. */
data class RoundMark(
    /** present, late (arrived late, still present) or absent. */
    val status: String,
    val notes: String,
)

data class RosterEntry(val id: String, val name: String)

// MARK: Bodies the server reads (POST /api/data)

@Serializable
data class RoundRecordPayload(val studentId: String, val status: String, val notes: String)

@Serializable
data class RoundPayload(
    val date: String,
    val grade: String,
    val classroom: String,
    val revision: Int,
    val records: List<RoundRecordPayload>,
)

@Serializable
data class RoundSaved(
    val ok: Boolean? = null,
    val total: Int? = null,
    val present: Int? = null,
    val late: Int? = null,
    val absent: Int? = null,
)

@Serializable
data class LatePayload(val roundId: String, val studentId: String, val revision: Int)

@Serializable
data class ScanPayload(val date: String, val code: String)

@Serializable
data class ScanAnswer(val ok: Boolean? = null, val duplicate: Boolean? = null, val name: String? = null)

@Serializable
data class AbsenceNoticePayload(val attendanceId: String, val status: String, val message: String)

/** An empty body: `{}`. */
@Serializable
object NoPayload

/** The website's attendance rules, written once and used by every attendance screen (app/attendance-panel.tsx and lib/attendance*.ts are the source). */
object AttendanceLogic {
    const val fallbackSchool = "مدرسة الحرمين الابتدائية بالخبر"
    const val blankDeputy = "________________"

    private val arabic: Collator = Collator.getInstance(Locale.forLanguageTag("ar"))

    /** The round's id, exactly as the website writes it: JSON.stringify([date, grade, classroom]). */
    fun roundID(date: String, grade: String, classroom: String): String =
        JsonArray(listOf(JsonPrimitive(date), JsonPrimitive(grade), JsonPrimitive(classroom))).toString()

    /** Arabic dictionary order (`localeCompare(…, 'ar')`). */
    fun arabicOrder(a: String, b: String): Int = synchronized(arabic) { arabic.compare(a, b) }

    fun arabicLess(a: String, b: String): Boolean = arabicOrder(a, b) < 0

    private fun active(data: StaffData): List<StaffStudent> = data.students.filter { (it.active ?: 1) != 0 }

    /** Grades with active students (and grades of saved rounds), first grade first. */
    fun grades(data: StaffData): List<String> {
        val seen = HashSet<String>()
        val out = ArrayList<String>()
        val fromStudents = active(data).map { it.grade }
        val fromRounds = (data.attendanceRounds ?: emptyList()).map { it.grade }
        for (grade in fromStudents + fromRounds) {
            if (seen.add(grade)) out.add(grade)
        }
        return out.sortedWith(Comparator { first, second ->
            val a = NoorReport.gradeRank(first)
            val b = NoorReport.gradeRank(second)
            if (a != b) a.compareTo(b) else arabicOrder(first, second)
        })
    }

    /** Classes of a grade: those with active students and those that already have a round that day. */
    fun classrooms(data: StaffData, grade: String, date: String): List<String> {
        val set = HashSet<String>()
        for (student in active(data)) if (student.grade == grade) set.add(student.classroom)
        for (round in data.attendanceRounds ?: emptyList()) if (round.grade == grade && round.date == date) set.add(round.classroom)
        return set.sortedWith(Comparator { a, b -> arabicOrder(a, b) })
    }

    fun round(data: StaffData, date: String, grade: String, classroom: String): StaffRound? {
        val id = roundID(date, grade, classroom)
        return (data.attendanceRounds ?: emptyList()).firstOrNull { it.id == id }
    }

    fun saved(data: StaffData, roundID: String): List<StaffAttendance> = data.attendance.filter { it.roundId == roundID }

    /** Who is in the round: the students it was saved with, or (before the first save) the class's active students. By name. */
    fun roster(data: StaffData, date: String, grade: String, classroom: String): List<RosterEntry> {
        val id = roundID(date, grade, classroom)
        val entries: List<RosterEntry> = if (round(data, date, grade, classroom) != null) {
            saved(data, id).map { row ->
                val known = data.students.firstOrNull { it.id == row.studentId }?.name ?: ""
                RosterEntry(id = row.studentId, name = row.name ?: known)
            }
        } else {
            active(data).filter { it.grade == grade && it.classroom == classroom }.map { RosterEntry(id = it.id, name = it.name) }
        }
        return entries.sortedWith(Comparator { a, b -> arabicOrder(a.name, b.name) })
    }

    /** The draft a screen starts from: what was saved, and everybody else present. */
    fun startingDraft(roster: List<RosterEntry>, saved: List<StaffAttendance>): Map<String, RoundMark> {
        val draft = LinkedHashMap<String, RoundMark>()
        for (student in roster) {
            val row = saved.firstOrNull { it.studentId == student.id }
            val status = when (row?.status) {
                "absent" -> "absent"
                "late" -> "late"
                else -> "present"
            }
            draft[student.id] = RoundMark(status = status, notes = row?.notes ?: "")
        }
        return draft
    }

    /**
     * True when today's class lists changed after the round was started (a student moved class, or joined): the website asks for a
     * roster update first.
     */
    fun isOutdated(data: StaffData, date: String, grade: String, classroom: String, today: String): Boolean {
        if (date != today) return false
        val id = roundID(date, grade, classroom)
        val hasRound = round(data, date, grade, classroom) != null
        val dayRows = data.attendance.filter { it.date == date }
        val rows = dayRows.filter { it.roundId == id }
        val current = active(data).filter { it.grade == grade && it.classroom == classroom }
        for (student in current) {
            if (hasRound && rows.none { it.studentId == student.id }) return true
            if (dayRows.any { it.studentId == student.id && it.roundId != id }) return true
        }
        val everyone = active(data)
        return rows.any { row -> everyone.any { it.id == row.studentId && (it.grade != grade || it.classroom != classroom) } }
    }

    data class Counts(val total: Int, val present: Int, val late: Int, val absent: Int)

    /** «Present» includes those who arrived late, as on the website; `late` is the part of them who were late. */
    fun counts(roster: List<RosterEntry>, draft: Map<String, RoundMark>): Counts {
        val absent = roster.count { draft[it.id]?.status == "absent" }
        val late = roster.count { draft[it.id]?.status == "late" }
        return Counts(total = roster.size, present = roster.size - absent, late = late, absent = absent)
    }

    fun payload(date: String, grade: String, classroom: String, revision: Int, roster: List<RosterEntry>, draft: Map<String, RoundMark>): RoundPayload =
        RoundPayload(
            date = date,
            grade = grade,
            classroom = classroom,
            revision = revision,
            records = roster.map {
                RoundRecordPayload(studentId = it.id, status = draft[it.id]?.status ?: "present", notes = draft[it.id]?.notes ?: "")
            },
        )

    // MARK: Absence notices

    data class NoticeState(
        /** none, opened (WhatsApp opened, not confirmed) or sent (confirmed by hand). */
        val status: String,
    )

    private fun stringField(payload: JsonObject, key: String): String? {
        val value = payload[key] as? JsonPrimitive ?: return null
        return if (value.isString) value.content else null
    }

    /**
     * Whether the parent was told about this absence (lib/attendance-notifications.ts): the latest event for this very row counts, a
     * confirmed send wins.
     */
    fun notice(record: StaffAttendance, events: List<StaffAbsenceEvent>): NoticeState {
        var latest: StaffAbsenceEvent? = null
        var sent: StaffAbsenceEvent? = null
        for (event in events) {
            if (event.studentId != record.studentId) continue
            if (event.kind != "attendance-notification-opened" && event.kind != "attendance-notification-sent") continue
            val payload = runCatching { Json.parseToJsonElement(event.notes) }.getOrNull() as? JsonObject ?: continue
            if (stringField(payload, "attendanceId") != record.rowID) continue
            if (stringField(payload, "date") != record.date) continue
            val at = event.createdAt ?: ""
            if (latest == null || at > (latest.createdAt ?: "")) latest = event
            if (event.kind == "attendance-notification-sent" && (sent == null || at > (sent.createdAt ?: ""))) sent = event
        }
        return NoticeState(status = if (sent != null) "sent" else if (latest != null) "opened" else "none")
    }

    /** The parent's message for an absence (the website's text). */
    fun absenceMessage(record: StaffAttendance, today: String, deputy: String, school: String): String {
        val name = record.name ?: ""
        val time = if (record.date == today) "اليوم الموافق" else "بتاريخ"
        val who = if (deputy.trim().isEmpty()) blankDeputy else deputy
        val place = if (school.trim().isEmpty()) fallbackSchool else school
        val lines = listOf(
            "السلام عليكم،",
            "ابنكم " + name + " غائب " + time + " " + record.date + ".",
            "الصف: " + (record.grade ?: "") + " — الفصل: " + (record.classroom ?: ""),
            "وكيل شؤون الطلاب: " + who,
            place,
        )
        return lines.joinToString("\n")
    }
}
