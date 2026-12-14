package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.StaffAbsenceFollow
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffCase
import com.riadah.khotwa.core.StaffContact
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import kotlinx.serialization.Serializable
import java.text.Normalizer
import java.util.Locale

/** Every write to /api/data (and /api/fushati, /api/inbox) is {op, data} (OpBody in Core/CafeModels.swift). */
@Serializable
data class OpBody<P>(val op: String, val data: P)

/** Student Affairs in the app: today's attendance, the student finder, and cases (record, edit, follow up, notify the parent). */
class StaffStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    private var current: StaffData? by mutableStateOf(null)

    /** The school's data; setting it rebuilds the indexes below and bumps [dataVersion]. */
    var data: StaffData?
        get() = current
        set(value) {
            current = value
            if (value != null) index(value)
        }

    var attendanceByStudent: Map<String, List<StaffAttendance>> by mutableStateOf(emptyMap())
        private set

    /** The server's totals per student and status (only when the data came as a window). */
    var attendanceTotals: Map<String, Map<String, Int>> by mutableStateOf(emptyMap())
        private set
    var casesByStudent: Map<String, List<StaffCase>> by mutableStateOf(emptyMap())
        private set
    var contactsByCase: Map<String, List<StaffContact>> by mutableStateOf(emptyMap())
        private set
    var studentsByID: Map<String, StaffStudent> by mutableStateOf(emptyMap())
        private set

    /** Every case that is not deleted, newest first. */
    var allCases: List<StaffCase> by mutableStateOf(emptyList())
        private set

    /** A case is being saved, or a follow-up or notice is being recorded: buttons wait. */
    var saving: Boolean by mutableStateOf(false)

    /** Goes up every time fresh data arrives, so a screen that keeps a draft can tell when to look at the data again. */
    var dataVersion: Int by mutableIntStateOf(0)
        private set

    companion object {
        /**
         * The server sends the day-by-day tables for this many days (today included), plus every older day on which a student was absent,
         * and each student's totals. The whole school's history is never downloaded: it grows all year.
         */
        const val windowDays = 21
    }

    private fun window(): List<Query> = listOf(Query("days", windowDays.toString()))

    suspend fun load() {
        loading = true
        loadError = null
        try {
            val value = run(asAction = false) { api.get<StaffData>("/api/data", window()) }
            if (value != null) data = value
        } finally {
            loading = false
        }
    }

    /** How many marks of this status a student has ever had: the server's totals when it sent a window, otherwise a count of the rows. */
    fun attendanceTotal(studentID: String, status: String, rows: List<StaffAttendance>): Int {
        val totals = attendanceTotals[studentID]
        if (totals != null) return totals[status] ?: 0
        return StaffFigures.count(rows, status)
    }

    private fun index(value: StaffData) {
        val attendance = LinkedHashMap<String, MutableList<StaffAttendance>>()
        for (row in value.attendance) attendance.getOrPut(row.studentId) { mutableListOf() }.add(row)
        val cases = LinkedHashMap<String, MutableList<StaffCase>>()
        for (row in value.cases) if ((row.deletedAt ?: "").isEmpty()) cases.getOrPut(row.studentId) { mutableListOf() }.add(row)
        attendanceByStudent = attendance.mapValues { (_, rows) -> rows.sortedByDescending { it.date } }
        val totals = LinkedHashMap<String, MutableMap<String, Int>>()
        for (row in value.attendanceCounts ?: emptyList()) totals.getOrPut(row.studentId) { mutableMapOf() }[row.status] = row.count
        attendanceTotals = totals
        casesByStudent = cases.mapValues { (_, rows) -> rows.sortedByDescending { it.occurredAt ?: "" } }
        val contacts = LinkedHashMap<String, MutableList<StaffContact>>()
        for (row in value.contacts ?: emptyList()) contacts.getOrPut(row.caseId) { mutableListOf() }.add(row)
        contactsByCase = contacts.mapValues { (_, rows) -> rows.sortedByDescending { it.createdAt ?: "" } }
        val students = LinkedHashMap<String, StaffStudent>()
        for (student in value.students) if (!students.containsKey(student.id)) students[student.id] = student
        studentsByID = students
        allCases = value.cases.filter { !it.isDeleted }.sortedByDescending { it.occurredAt ?: "" }
        dataVersion += 1
    }

    // MARK: Attendance

    val deputyName: String get() = data?.settings?.get("deputy") ?: ""

    fun attendanceRecord(rowID: String): StaffAttendance? = data?.attendance?.firstOrNull { it.rowID == rowID }

    fun noticeStatus(record: StaffAttendance): String =
        AttendanceLogic.notice(record, data?.absenceEvents ?: emptyList()).status

    /**
     * Approves a class's round (or saves a change to an approved one). The server refuses a stale revision with a message; the data is
     * reloaded either way so the screen shows what is really saved.
     */
    suspend fun saveRound(body: RoundPayload): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = OpBody("attendance", body)
            val answer = run(asAction = true) { api.post<RoundSaved, OpBody<RoundPayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    /** «Update the class lists»: today's rounds follow the students' current classes (the website's roster sync). */
    suspend fun syncRoster(): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = OpBody("attendance-roster-sync", NoPayload)
            val answer = run(asAction = true) { api.post<Done, OpBody<NoPayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    /** An absent student who came late: the same round is corrected, quoting the revision it has now. */
    suspend fun markLate(record: StaffAttendance): Boolean {
        if (saving) return false
        val roundID = record.roundId
        val round = if (roundID == null) null else data?.attendanceRounds?.firstOrNull { it.id == roundID }
        if (roundID == null || round == null) {
            actionError = lang.t("الحصر غير موجود. حدّث القائمة ثم حاول مجددًا.", "The round was not found. Refresh the list and try again.")
            return false
        }
        saving = true
        try {
            val request = OpBody("attendance-late", LatePayload(roundId = roundID, studentId = record.studentId, revision = round.revision))
            val answer = run(asAction = true) { api.post<Done, OpBody<LatePayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    /** A student's barcode card: marks that student present (or late, if the round had them absent) and nobody else. */
    suspend fun scan(date: String, code: String): ScanAnswer? {
        if (saving) return null
        saving = true
        try {
            val request = OpBody("attendance-scan", ScanPayload(date = date, code = code.trim()))
            val answer = run(asAction = true) { api.post<ScanAnswer, OpBody<ScanPayload>>("/api/data", request) }
            reload()
            return answer
        } finally {
            saving = false
        }
    }

    /** Writes down that the parent was told about an absence: `opened` when WhatsApp is opened, `sent` once the person confirms. */
    suspend fun absenceNotice(record: StaffAttendance, status: String, message: String): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = OpBody(
                "attendance-notification",
                AbsenceNoticePayload(attendanceId = record.rowID, status = status, message = message.trim()),
            )
            val answer = run(asAction = true) { api.post<Done, OpBody<AbsenceNoticePayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    /**
     * The follow-up of a student with repeated absences: its status, the contact state and the notes. `kind` is `opened` when WhatsApp was
     * opened (the server then only moves the contact state), `sent` once the person confirmed, otherwise `update`.
     */
    suspend fun absenceFollow(studentID: String, status: String, contact: String, notes: String, kind: String): Boolean {
        if (saving) return false
        saving = true
        try {
            val body = AbsenceFollowPayload(studentId = studentID, status = status, contactStatus = contact, notes = notes.trim(), kind = kind)
            val request = OpBody("absence-follow", body)
            val answer = run(asAction = true) { api.post<Done, OpBody<AbsenceFollowPayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    fun absenceFollow(of: String): StaffAbsenceFollow? = data?.absenceFollowups?.firstOrNull { it.studentId == of }

    // MARK: Student directory

    /**
     * Adds a student, or saves the changes of one (a draft with an id). After a change the class lists of the attendance rounds are
     * brought up to date, as the website does. If that second step fails the answer is false and the form stays open: saving again
     * repeats it (the student is already saved).
     */
    suspend fun saveStudent(draft: StudentDraft): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = OpBody("student", draft.payload)
            val answer = run(asAction = true) { api.post<Done, OpBody<StudentPayload>>("/api/data", request) }
            if (answer == null) return false
            var synced = true
            if (draft.id != null) {
                val sync = OpBody("attendance-roster-sync", NoPayload)
                synced = run(asAction = true) { api.post<Done, OpBody<NoPayload>>("/api/data", sync) } != null
            }
            reload()
            return synced
        } finally {
            saving = false
        }
    }

    /** Archives a student (keeping every record) or brings him back to the active list. */
    suspend fun setArchived(studentID: String, archived: Boolean): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = OpBody("archive", ArchivePayload(id = studentID, active = !archived))
            val answer = run(asAction = true) { api.post<Done, OpBody<ArchivePayload>>("/api/data", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }

    // MARK: Cases

    val schoolName: String get() = data?.settings?.get("school") ?: ""

    val schoolStart: String
        get() {
            val value = data?.settings?.get("schoolStartTime") ?: ""
            return if (CaseKinds.isTime(value)) value else CaseKinds.defaultSchoolStart
        }

    fun savedCase(id: String): StaffCase? = allCases.firstOrNull { it.id == id }

    val followUpCount: Int get() = allCases.count { it.followStatus == "open" }

    /** A case counts as notified once a message was confirmed as sent (opening WhatsApp alone does not). */
    fun isNotified(caseID: String): Boolean = (contactsByCase[caseID] ?: emptyList()).any { it.status == "sent" }

    /** Saves a new case or an edit; returns the case id when it worked (the data is reloaded so every screen shows it). */
    suspend fun save(draft: CaseDraft): String? {
        if (saving) return null
        saving = true
        try {
            val op = if (draft.isEditing) "case-edit" else "case"
            val body = OpBody(op, draft.payload)
            val answer = run(asAction = true) { api.post<CaseSaved, OpBody<CasePayload>>("/api/data", body) } ?: return null
            val id = answer.id ?: return null
            reload()
            return id
        } finally {
            saving = false
        }
    }

    /** «Record the result»: closes the follow-up (`done`) or keeps it going (`open`) with the written result. */
    suspend fun follow(caseID: String, status: String, outcome: String): Boolean {
        if (saving) return false
        saving = true
        try {
            val body = OpBody("follow", FollowPayload(id = caseID, status = status, outcome = outcome.trim()))
            run(asAction = true) { api.post<Done, OpBody<FollowPayload>>("/api/data", body) } ?: return false
            reload()
            return true
        } finally {
            saving = false
        }
    }

    /** Writes down a parent notice: `opened` when WhatsApp is opened with the text, `sent` once the person confirms it was sent. */
    suspend fun contact(caseID: String, status: String, message: String): Boolean {
        if (saving) return false
        saving = true
        try {
            val body = OpBody("contact", ContactPayload(caseId = caseID, status = status, message = message.trim()))
            run(asAction = true) { api.post<Done, OpBody<ContactPayload>>("/api/data", body) } ?: return false
            reload()
            return true
        } finally {
            saving = false
        }
    }

    /** A reload after a change: quiet (no spinner), and a failure keeps what is on screen. */
    suspend fun reload() {
        val value = run(asAction = false) { api.get<StaffData>("/api/data", window()) }
        if (value != null) data = value
        loadError = null
    }

    val activeStudents: List<StaffStudent> get() = (data?.students ?: emptyList()).filter { (it.active ?: 1) != 0 }

    /** Students for the finder: every word typed must be in the name, the grade or the class. Archived students only when asked for. */
    fun search(text: String, includeArchived: Boolean = false): List<StaffStudent> {
        val words = staffWords(text)
        val all = if (includeArchived) (data?.students ?: emptyList()) else activeStudents
        if (words.isEmpty()) return all
        return all.filter { student ->
            val haystack = student.name + " " + student.grade + " " + student.classroom
            words.all { staffContains(haystack, it) }
        }
    }

    /** Today's marks, one per student at most (a student is in one class round per day). */
    fun todayMarks(day: String = DateText.today()): List<StaffAttendance> = (data?.attendance ?: emptyList()).filter { it.date.startsWith(day) }

    fun student(id: String): StaffStudent? = studentsByID[id]
}

object StaffFigures {
    fun count(marks: List<StaffAttendance>, status: String): Int = marks.count { it.status == status }

    /** The number as wa.me wants it («9665…»): the website's rule. Null when it is not 9 to 15 digits. */
    fun whatsappNumber(phone: String?): String? {
        var digits = (phone ?: "").filter { it in '0'..'9' }
        if (digits.startsWith("00")) digits = digits.drop(2)
        if (digits.startsWith("05") && digits.length == 10) digits = "966" + digits.drop(1)
        if (digits.startsWith("5") && digits.length == 9) digits = "966$digits"
        return if (digits.length in 9..15) digits else null
    }

    /** Digits of a mobile number for a tel: link; empty when there is nothing dialable. */
    fun dialable(phone: String?): String {
        val digits = (phone ?: "").filter { it.isDigit() || it == '+' }
        return if (digits.length >= 7) digits else ""
    }
}

// MARK: Search helpers (Swift's localizedStandardContains: case- and diacritic-insensitive)

private val staffMarks = Regex("\\p{M}+")

/** Text folded for a search: decomposed, without marks (tashkeel, accents), lower case. */
internal fun staffFold(text: String): String =
    staffMarks.replace(Normalizer.normalize(text, Normalizer.Form.NFD), "").lowercase(Locale.ROOT)

/** True when `needle` is somewhere in `haystack`, ignoring case and diacritics. */
internal fun staffContains(haystack: String, needle: String): Boolean = staffFold(haystack).contains(staffFold(needle))

/** The words typed in a search box (Swift's `trimmed.split(separator: " ")`, which drops empty pieces). */
internal fun staffWords(text: String): List<String> = text.trim().split(" ").filter { it.isNotEmpty() }
