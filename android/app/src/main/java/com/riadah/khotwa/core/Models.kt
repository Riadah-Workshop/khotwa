package com.riadah.khotwa.core

import kotlinx.serialization.Serializable

// What the server sends, field for field (docs/IOS-APP.md lists the routes; ios/Khotwa/Core/Models.swift is the same list).
// Everything that may be missing on an older server is nullable with a default, so an absent field decodes as null.

/** The seven kinds of account. The app opens a different home for each (RoleRouter). */
enum class AppRole(val raw: String) {
    PARENT("parent"),
    MANAGER("manager"),
    DEPUTY("deputy"),
    ABSENCE_OFFICER("absence_officer"),
    FUSHATI_ADMIN("fushati_admin"),
    FUSHATI_AGENT("fushati_agent"),
    MAIN_ADMIN("main_admin"),
    UNKNOWN("unknown");

    companion object {
        fun of(raw: String): AppRole = entries.firstOrNull { it.raw == raw } ?: UNKNOWN
    }
}

@Serializable
data class Account(
    val role: String,
    val name: String,
    val school: String,
    val phoneTail: String,
    /** A parent still on the temporary password the school gave: the app asks for a new one first (lib/parent-password.ts). Sent only when true. */
    val mustChangePassword: Boolean? = null,
) {
    val kind: AppRole get() = AppRole.of(role)
}

/** One entry of the "which account?" list. */
@Serializable
data class ChoiceAccount(
    val index: Int,
    val role: String,
    val label: String,
    val labelEn: String,
    val school: String,
    val name: String,
    val phoneTail: String,
) {
    val id: Int get() = index
    val kind: AppRole get() = AppRole.of(role)
}

/** POST /api/app/session, POST /api/app/session/choose and GET /api/app/me all answer in this shape. */
@Serializable
data class SessionAnswer(
    val status: String,
    val account: Account? = null,
    val accounts: List<ChoiceAccount>? = null,
    val role: String? = null,
)

// MARK: Parent

@Serializable
data class AttendanceRow(val id: String? = null, val date: String, val status: String)

@Serializable
data class CaseRow(
    val id: String? = null,
    val type: String,
    val date: String? = null,
    val followStatus: String? = null,
    val arrivalTime: String? = null,
    val exitTime: String? = null,
)

@Serializable
data class Child(
    val id: String,
    val name: String,
    val grade: String,
    val classroom: String,
    val attendance: List<AttendanceRow>,
    val cases: List<CaseRow>,
    val attendanceCounts: Map<String, Int>,
    val caseCounts: Map<String, Int>,
    val schoolId: String? = null,
    val schoolName: String? = null,
    val key: String? = null,
) {
    /** Two schools can have the same student number: the server's key tells them apart. */
    val listID: String get() = key ?: ((schoolId ?: "") + ":" + id)

    fun status(day: String): String? = attendance.firstOrNull { it.date.startsWith(day) }?.status
}

@Serializable
data class ParentStatus(val students: List<Child>, val schoolCount: Int? = null, val updatedAt: String? = null)

@Serializable
data class LeaveRequest(
    val id: String,
    val schoolId: String? = null,
    val schoolName: String? = null,
    val studentId: String? = null,
    val studentName: String,
    val grade: String? = null,
    val classroom: String? = null,
    val date: String,
    val reason: String,
    val status: String,
    val createdAt: String? = null,
    val decidedAt: String? = null,
    val note: String? = null,
)

@Serializable
data class LeaveList(val today: String? = null, val daysAhead: Int? = null, val requests: List<LeaveRequest>)

@Serializable
data class LeaveCreate(val schoolId: String, val studentId: String, val date: String, val reason: String, val op: String = "create")

@Serializable
data class LeaveCancel(val id: String, val op: String = "cancel")

@Serializable
data class Done(val ok: Boolean? = null)

// MARK: School manager

@Serializable
data class NamedValue(val name: String, val value: Int)

@Serializable
data class MonthValue(val month: String, val value: Int)

@Serializable
data class ManagerOverview(
    val schoolName: String,
    val schoolCode: String? = null,
    val from: String,
    val to: String,
    val students: Int,
    val openFollowups: Int,
    val grades: List<NamedValue>,
    val attendance: List<NamedValue>,
    val categories: List<NamedValue>,
    val trend: List<MonthValue>,
)

// MARK: Absence officer

@Serializable
data class RollStudent(val id: String, val name: String, val status: String)

@Serializable
data class RollClass(val grade: String, val classroom: String, val revision: Int? = null, val students: List<RollStudent>) {
    val id: String get() = "$grade|$classroom"
    val marked: Int get() = students.count { it.status != "unmarked" }
}

@Serializable
data class RollWindow(val open: Boolean, val closesAt: String? = null, val minutesLeft: Int? = null)

@Serializable
data class RollCounts(val absent: Int, val present: Int, val late: Int, val unmarked: Int)

@Serializable
data class RollDay(
    val day: String,
    val window: RollWindow,
    val officer: String? = null,
    val school: String? = null,
    val classes: List<RollClass>,
    val counts: RollCounts,
)

@Serializable
data class RollSet(val studentId: String, val status: String, val op: String = "set")

@Serializable
data class RollSettle(val grade: String, val classroom: String, val op: String = "settle")

/** The answer to a write: the class as it is now. */
@Serializable
data class RollWrite(val ok: Boolean? = null, val revision: Int? = null, val students: List<RollStudent>)

// MARK: Student Affairs

@Serializable
data class StaffStudent(
    val id: String,
    val name: String,
    val grade: String,
    val classroom: String,
    val guardian: String? = null,
    val phone: String? = null,
    val active: Int? = null,
    val notes: String? = null,
)

@Serializable
data class StaffAttendance(
    val studentId: String,
    val date: String,
    val status: String,
    // The rest of the row: present on every row the server sends, optional so older shapes still decode.
    val id: String? = null,
    val roundId: String? = null,
    val name: String? = null,
    val grade: String? = null,
    val classroom: String? = null,
    val notes: String? = null,
    val actor: String? = null,
    val updatedAt: String? = null,
) {
    /** The server's own id of a day's mark is «date:studentId». */
    val rowID: String get() = id ?: "$date:$studentId"
}

/** One class's attendance for one day (a «round»); `revision` is what a save must quote, `completed` is 1 once everybody is marked. */
@Serializable
data class StaffRound(
    val id: String,
    val date: String,
    val grade: String,
    val classroom: String,
    val revision: Int,
    val completed: Int? = null,
    val total: Int? = null,
    val actor: String? = null,
    val savedAt: String? = null,
)

/** Absence notices and follow-up steps (the website keeps «who was told, and when» here). */
@Serializable
data class StaffAbsenceEvent(
    val id: String,
    val studentId: String,
    val kind: String,
    val notes: String,
    val actor: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class StaffCase(
    val id: String,
    val studentId: String,
    val type: String,
    val occurredAt: String? = null,
    val followStatus: String? = null,
    val details: String? = null,
    val deletedAt: String? = null,
    /** The type-specific fields, kept by the server as JSON text. */
    val extra: String? = null,
    val action: String? = null,
    val outcome: String? = null,
    val revision: Int? = null,
    val actor: String? = null,
    val createdAt: String? = null,
) {
    val isDeleted: Boolean get() = !deletedAt.isNullOrEmpty()
}

@Serializable
data class StaffContact(
    val id: String,
    val caseId: String,
    val studentId: String? = null,
    val status: String,
    val message: String? = null,
    val actor: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class StaffFollowup(
    val id: String,
    val caseId: String,
    val status: String,
    val outcome: String? = null,
    val actor: String? = null,
    val createdAt: String? = null,
)

/** A leave request as Student Affairs sees it: what the parent sent and, once given, the answer. */
@Serializable
data class StaffLeave(
    val id: String,
    val studentId: String,
    val studentName: String,
    val grade: String,
    val classroom: String,
    val phone: String? = null,
    val date: String,
    val reason: String,
    val status: String,
    val createdAt: String? = null,
    val decidedAt: String? = null,
    val decidedBy: String? = null,
    val note: String? = null,
)

@Serializable
data class StaffLeaveCounts(val pending: Int, val approved: Int, val declined: Int, val cancelled: Int)

@Serializable
data class StaffLeaveList(val counts: StaffLeaveCounts, val requests: List<StaffLeave>)

/** The answer to `?count=1`: how many requests wait (the number on the menu). */
@Serializable
data class StaffLeavePending(val pending: Int)

/** The answer to a decision: `notified` is false when the answer was saved but the parent's notice could not be written. */
@Serializable
data class StaffLeaveDecided(val ok: Boolean? = null, val status: String? = null, val notified: Boolean? = null)

/** «القبول والنقل»: one request (new admission, transfer in, transfer out) as the website stores it. */
@Serializable
data class StaffMovement(
    val id: String,
    val revision: Int,
    val studentId: String,
    val name: String,
    val grade: String,
    val classroom: String,
    val kind: String,
    val date: String,
    val school: String,
    val responsible: String,
    val status: String,
    val checks: List<String>,
    val notes: String,
)

@Serializable
data class StaffMovementList(val rows: List<StaffMovement>)

@Serializable
data class StaffMovementSaved(val row: StaffMovement)

/** The answer of `POST /api/data {op:"case-batch"}`: the records written and who was left out (students already recorded for the day). */
@Serializable
data class StaffBatchSaved(
    val ok: Boolean? = null,
    val records: List<StaffCase>? = null,
    val skipped: Int? = null,
    val skippedNames: List<String>? = null,
)

// MARK: Trip and activity consents (GET /api/school-work)

/** A trip or activity the school asked the parents to agree to. */
@Serializable
data class StaffTrip(
    val id: String,
    val kind: String? = null,
    val title: String,
    val destination: String? = null,
    val eventDate: String,
    val meetingTime: String,
    val departureTime: String? = null,
    val returnTime: String,
    val supervisor: String,
    val details: String? = null,
    /** «open» or «closed». */
    val status: String? = null,
    val executionStatus: String? = null,
    val revision: Int? = null,
    val createdAt: String? = null,
    val actor: String? = null,
)

/** One student's place on a trip and what his parent answered. */
@Serializable
data class StaffTripStudent(
    val id: String,
    val tripId: String,
    val studentId: String,
    val name: String,
    val grade: String,
    val classroom: String,
    val phone: String? = null,
    /** «pending», «approved» or «declined». */
    val response: String? = null,
    /** How the answer came: «paper», «whatsapp» or «other». */
    val source: String? = null,
    val notes: String? = null,
    val recordedAt: String? = null,
    val actor: String? = null,
    val revision: Int? = null,
)

/** The trips and their participants; the same address also sends tasks and evidence, which the app does not read. */
@Serializable
data class StaffTripData(val trips: List<StaffTrip>, val participants: List<StaffTripStudent>)

/** The answer of `POST /api/school-work {op:"trip-create"}`. */
@Serializable
data class StaffTripSaved(val ok: Boolean? = null, val id: String? = null)

// MARK: Attendance and absence reports (GET /api/attendance-report; the figures are worked out on the phone from these counts)

/** A word in both languages, as lib/attendance-stats.ts sends it. */
@Serializable
data class ReportText(val ar: String, val en: String)

@Serializable
data class ReportDay(val date: String, val present: Int, val late: Int, val absent: Int)

@Serializable
data class ReportClass(val grade: String, val classroom: String, val students: Int, val present: Int, val late: Int, val absent: Int)

@Serializable
data class ReportStudent(
    val id: String,
    val name: String,
    val grade: String,
    val classroom: String,
    val present: Int,
    val late: Int,
    val absent: Int,
)

@Serializable
data class ReportBand(val id: String, val label: ReportText, val count: Int)

@Serializable
data class ReportRange(val from: String, val to: String)

/** One report: counts by day and by class, how many students have how many absences, and (a detailed report only) one row per student. */
@Serializable
data class ReportData(
    val range: ReportRange,
    val mode: String,
    val days: List<ReportDay>,
    val classes: List<ReportClass>,
    val bands: List<ReportBand>,
    val students: List<ReportStudent>? = null,
)

@Serializable
data class ReportTerm(val from: String, val to: String)

@Serializable
data class ReportCalendar(val year: ReportTerm, val terms: List<ReportTerm>)

/** What the report route answers after the school calendar is saved or reset: the calendar now in force. */
@Serializable
data class ReportCalendarSaved(val ok: Boolean, val calendar: ReportCalendar, val custom: Boolean, val stale: Boolean)

@Serializable
data class ReportGradeClasses(val grade: String, val classes: List<String>)

@Serializable
data class ReportLimits(val maxDays: Int)

/** Today, the school calendar (saved or approximate), and the grades with their classes. */
@Serializable
data class ReportSetup(
    val today: String,
    val calendar: ReportCalendar,
    val custom: Boolean,
    val stale: Boolean,
    val grades: List<ReportGradeClasses>,
    val limits: ReportLimits,
)

@Serializable
data class ReportPerson(val id: String, val name: String, val grade: String, val classroom: String)

@Serializable
data class ReportPeople(val students: List<ReportPerson>)

/** A notice Student Affairs sent to a parent, as the sent list shows it. */
@Serializable
data class StaffSentNotice(
    val id: String,
    val category: String,
    val priority: String,
    val title: String,
    val preview: String,
    val studentId: String,
    val studentName: String,
    val senderName: String? = null,
    val createdAt: String,
    val withdrawn: Boolean,
    val read: Boolean,
    val parentHasAccount: Boolean,
)

@Serializable
data class StaffSentList(val items: List<StaffSentNotice>)

/** A student a notice could not be sent to, and why (not_found, inactive, no_phone, duplicate). */
@Serializable
data class StaffNoticeSkipped(val studentId: String, val name: String? = null, val reason: String) {
    val id: String get() = studentId
}

/** The answer to «send to the parents»: how many went, how many parents have no app account yet, and who was skipped. */
@Serializable
data class StaffNoticeSent(val ok: Boolean? = null, val sent: Int, val withoutAccount: Int, val skipped: List<StaffNoticeSkipped>)

/** «متابعة الغياب»: one row per student whose absences reached the limit (the website creates it when a round is approved). */
@Serializable
data class StaffAbsenceFollow(
    val studentId: String,
    val status: String,
    val totalCount: Int,
    val lastAbsent: String,
    val contactStatus: String,
    val notes: String,
    val actor: String? = null,
    val updatedAt: String? = null,
) {
    val id: String get() = studentId
}

@Serializable
data class StaffData(
    val students: List<StaffStudent>,
    val attendance: List<StaffAttendance>,
    val cases: List<StaffCase>,
    val contacts: List<StaffContact>? = null,
    val followups: List<StaffFollowup>? = null,
    val attendanceRounds: List<StaffRound>? = null,
    val absenceEvents: List<StaffAbsenceEvent>? = null,
    val absenceFollowups: List<StaffAbsenceFollow>? = null,
    /** The school's settings by key («school», «schoolStartTime», …). */
    val settings: Map<String, String>? = null,
    /** Every attendance mark ever saved, by student and status. Sent only with a window (`?days=`); the student's totals come from here. */
    val attendanceCounts: List<StaffAttendanceCount>? = null,
    /** Present when the server sent a window of the day-by-day tables instead of all of them. */
    val window: StaffDataWindow? = null,
)

@Serializable
data class StaffAttendanceCount(val studentId: String, val status: String, val count: Int)

@Serializable
data class StaffDataWindow(
    val days: Int,
    /** The first day inside the window (YYYY-MM-DD, Saudi time). */
    val since: String,
)
