import Foundation

// What the server sends, field for field (docs/IOS-APP.md lists the routes). Everything that may be missing on an older server is optional.

/// The eight kinds of account. The app opens a different home for each (RoleRouter).
enum AppRole: String {
    case parent
    case manager
    case deputy
    case absenceOfficer = "absence_officer"
    case busStaff = "bus_staff"
    case fushatiAdmin = "fushati_admin"
    case fushatiAgent = "fushati_agent"
    case mainAdmin = "main_admin"
    case unknown
}

struct Account: Codable, Equatable {
    let role: String
    let name: String
    let school: String
    let phoneTail: String
    /// A parent still on the temporary password the school gave: the app asks for a new one before anything else (lib/parent-password.ts).
    /// The server sends it only when it is true.
    var mustChangePassword: Bool? = nil

    var kind: AppRole { AppRole(rawValue: role) ?? .unknown }
}

/// One entry of the "which account?" list.
struct ChoiceAccount: Codable, Equatable, Identifiable {
    let index: Int
    let role: String
    let label: String
    let labelEn: String
    let school: String
    let name: String
    let phoneTail: String

    var id: Int { index }
    var kind: AppRole { AppRole(rawValue: role) ?? .unknown }
}

/// POST /api/app/session, POST /api/app/session/choose and GET /api/app/me all answer in this shape.
struct SessionAnswer: Codable, Equatable {
    let status: String
    let account: Account?
    let accounts: [ChoiceAccount]?
    let role: String?
}

// MARK: Parent

struct AttendanceRow: Codable, Equatable {
    let id: String?
    let date: String
    let status: String
}

struct CaseRow: Codable, Equatable {
    let id: String?
    let type: String
    let date: String?
    let followStatus: String?
    let arrivalTime: String?
    let exitTime: String?
}

struct Child: Codable, Equatable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
    let attendance: [AttendanceRow]
    let cases: [CaseRow]
    let attendanceCounts: [String: Int]
    let caseCounts: [String: Int]
    let schoolId: String?
    let schoolName: String?
    let key: String?

    /// Two schools can have the same student number: the server's key tells them apart.
    var listID: String { key ?? ((schoolId ?? "") + ":" + id) }

    func status(on day: String) -> String? {
        attendance.first(where: { $0.date.hasPrefix(day) })?.status
    }
}

struct ParentStatus: Codable, Equatable {
    let students: [Child]
    let schoolCount: Int?
    let updatedAt: String?
}

struct LeaveRequest: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String?
    let schoolName: String?
    let studentId: String?
    let studentName: String
    let grade: String?
    let classroom: String?
    let date: String
    /// The time the child leaves («10:30»); empty for a request made before the time existed.
    let time: String?
    let reason: String
    let status: String
    let createdAt: String?
    let decidedAt: String?
    let note: String?
}

/// One school's hours for a leave: the time a child leaves must be from `start` up to, not including, `end` (8:00 to 12:30 unless the school
/// set others), and `earliest` is the first day a leave can still be asked for there (today when it is a school day with a minute left).
struct LeaveSchoolHours: Codable, Equatable {
    let start: String
    let end: String
    let earliest: String?
}

/// A day off other than Friday and Saturday (National Day, Eid, a school break), first and last day.
struct LeaveHoliday: Codable, Equatable {
    let name: String
    let nameEn: String?
    let start: String
    let end: String
}

struct LeaveList: Codable, Equatable {
    let today: String?
    let daysAhead: Int?
    /// By school id. An older server does not say.
    let schools: [String: LeaveSchoolHours]?
    /// The coming holidays (the date field cannot grey them out, so the form warns when one is picked).
    let holidays: [LeaveHoliday]?
    let requests: [LeaveRequest]
}

struct LeaveCreate: Encodable {
    let op = "create"
    let schoolId: String
    let studentId: String
    let date: String
    let time: String
    let reason: String
}

struct LeaveCancel: Encodable {
    let op = "cancel"
    let id: String
}

struct Done: Codable, Equatable {
    let ok: Bool?
}

// MARK: School manager

struct NamedValue: Codable, Equatable {
    let name: String
    let value: Int
}

struct MonthValue: Codable, Equatable {
    let month: String
    let value: Int
}

struct ManagerOverview: Codable, Equatable {
    let schoolName: String
    let schoolCode: String?
    let from: String
    let to: String
    let students: Int
    let openFollowups: Int
    let grades: [NamedValue]
    let attendance: [NamedValue]
    let categories: [NamedValue]
    let trend: [MonthValue]
    /// Each of the last months against the month before it, and what Student Affairs did (an older server sends neither).
    let monthly: [ManagerMonth]?
    let studentAffairs: ManagerWork?
}

// MARK: Absence officer

struct RollStudent: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let status: String
}

struct RollClass: Codable, Equatable, Identifiable {
    let grade: String
    let classroom: String
    let revision: Int?
    let students: [RollStudent]

    var id: String { grade + "|" + classroom }
    var marked: Int { students.filter { $0.status != "unmarked" }.count }
}

struct RollWindow: Codable, Equatable {
    let open: Bool
    let closesAt: String?
    let minutesLeft: Int?
}

struct RollCounts: Codable, Equatable {
    let absent: Int
    let present: Int
    let late: Int
    let unmarked: Int
}

struct RollDay: Codable, Equatable {
    let day: String
    let window: RollWindow
    let officer: String?
    let school: String?
    let classes: [RollClass]
    let counts: RollCounts
}

struct RollSet: Encodable {
    let op = "set"
    let studentId: String
    let status: String
}

struct RollSettle: Encodable {
    let op = "settle"
    let grade: String
    let classroom: String
}

/// The answer to a write: the class as it is now.
struct RollWrite: Codable, Equatable {
    let ok: Bool?
    let revision: Int?
    let students: [RollStudent]
}

// MARK: Student Affairs (read-only in the app)

struct StaffStudent: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
    let guardian: String?
    let phone: String?
    let active: Int?
    let notes: String?
}

struct StaffAttendance: Codable, Equatable, Identifiable {
    let studentId: String
    let date: String
    let status: String
    // The rest of the row: present on every row the server sends, optional so older shapes still decode.
    let id: String?
    let roundId: String?
    let name: String?
    let grade: String?
    let classroom: String?
    let notes: String?
    let actor: String?
    let updatedAt: String?

    /// The server's own id of a day's mark is «date:studentId».
    var rowID: String { id ?? (date + ":" + studentId) }
}

/// One class's attendance for one day (a «round»); `revision` is what a save must quote, `completed` is 1 once everybody is marked.
struct StaffRound: Codable, Equatable, Identifiable {
    let id: String
    let date: String
    let grade: String
    let classroom: String
    let revision: Int
    let completed: Int?
    let total: Int?
    let actor: String?
    let savedAt: String?
}

/// Absence notices and follow-up steps (the website keeps «who was told, and when» here).
struct StaffAbsenceEvent: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let kind: String
    let notes: String
    let actor: String?
    let createdAt: String?
}

struct StaffCase: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let type: String
    let occurredAt: String?
    let followStatus: String?
    let details: String?
    let deletedAt: String?
    /// The type-specific fields, kept by the server as JSON text.
    let extra: String?
    let action: String?
    let outcome: String?
    let revision: Int?
    let actor: String?
    let createdAt: String?

    var isDeleted: Bool { !(deletedAt ?? "").isEmpty }
}

struct StaffContact: Codable, Equatable, Identifiable {
    let id: String
    let caseId: String
    let studentId: String?
    let status: String
    let message: String?
    let actor: String?
    let createdAt: String?
}

struct StaffFollowup: Codable, Equatable, Identifiable {
    let id: String
    let caseId: String
    let status: String
    let outcome: String?
    let actor: String?
    let createdAt: String?
}

/// A leave request as Student Affairs sees it: what the parent sent and, once given, the answer.
struct StaffLeave: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    let phone: String?
    let date: String
    let time: String?
    let reason: String
    let status: String
    let createdAt: String?
    let decidedAt: String?
    let decidedBy: String?
    let note: String?
}

struct StaffLeaveCounts: Codable, Equatable {
    let pending: Int
    let approved: Int
    let declined: Int
    let cancelled: Int
}

struct StaffLeaveList: Codable, Equatable {
    let counts: StaffLeaveCounts
    let requests: [StaffLeave]
}

/// The answer to `?count=1`: how many requests wait (the number on the menu).
struct StaffLeavePending: Codable, Equatable {
    let pending: Int
}

/// The answer to a decision: `notified` is false when the answer was saved but the parent's notice could not be written.
struct StaffLeaveDecided: Codable, Equatable {
    let ok: Bool?
    let status: String?
    let notified: Bool?
}

/// «القبول والنقل»: one request (new admission, transfer in, transfer out) as the website stores it.
struct StaffMovement: Codable, Equatable, Identifiable {
    let id: String
    let revision: Int
    let studentId: String
    let name: String
    let grade: String
    let classroom: String
    let kind: String
    let date: String
    let school: String
    let responsible: String
    let status: String
    let checks: [String]
    let notes: String
}

struct StaffMovementList: Codable, Equatable {
    let rows: [StaffMovement]
}

struct StaffMovementSaved: Codable, Equatable {
    let row: StaffMovement
}

/// The answer of `POST /api/data {op:"case-batch"}`: the records written and who was left out (students already recorded for the day).
struct StaffBatchSaved: Codable, Equatable {
    let ok: Bool?
    let records: [StaffCase]?
    let skipped: Int?
    let skippedNames: [String]?
}

// MARK: Trip and activity consents (GET /api/school-work)

/// A trip or activity the school asked the parents to agree to.
struct StaffTrip: Codable, Equatable, Identifiable {
    let id: String
    let kind: String?
    let title: String
    let destination: String?
    let eventDate: String
    let meetingTime: String
    let departureTime: String?
    let returnTime: String
    let supervisor: String
    let details: String?
    /// «open» or «closed».
    let status: String?
    let executionStatus: String?
    let revision: Int?
    let createdAt: String?
    let actor: String?
}

/// One student's place on a trip and what his parent answered.
struct StaffTripStudent: Codable, Equatable, Identifiable {
    let id: String
    let tripId: String
    let studentId: String
    let name: String
    let grade: String
    let classroom: String
    let phone: String?
    /// «pending», «approved» or «declined».
    let response: String?
    /// How the answer came: «paper», «whatsapp» or «other».
    let source: String?
    let notes: String?
    let recordedAt: String?
    let actor: String?
    let revision: Int?
}

/// The trips and their participants; the same address also sends tasks and evidence, which the app does not read.
struct StaffTripData: Codable, Equatable {
    let trips: [StaffTrip]
    let participants: [StaffTripStudent]
}

/// The answer of `POST /api/school-work {op:"trip-create"}`.
struct StaffTripSaved: Codable, Equatable {
    let ok: Bool?
    let id: String?
}

// MARK: Attendance and absence reports (GET /api/attendance-report; the figures are worked out on the phone from these counts)

/// A word in both languages, as lib/attendance-stats.ts sends it.
struct ReportText: Codable, Equatable {
    let ar: String
    let en: String
}

struct ReportDay: Codable, Equatable {
    let date: String
    let present: Int
    let late: Int
    let absent: Int
}

struct ReportClass: Codable, Equatable {
    let grade: String
    let classroom: String
    let students: Int
    let present: Int
    let late: Int
    let absent: Int
}

struct ReportStudent: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
    let present: Int
    let late: Int
    let absent: Int
}

struct ReportBand: Codable, Equatable {
    let id: String
    let label: ReportText
    let count: Int
}

struct ReportRange: Codable, Equatable {
    let from: String
    let to: String
}

/// One report: counts by day and by class, how many students have how many absences, and (a detailed report only) one row per student.
struct ReportData: Codable, Equatable {
    let range: ReportRange
    let mode: String
    let days: [ReportDay]
    let classes: [ReportClass]
    let bands: [ReportBand]
    let students: [ReportStudent]?
}

struct ReportTerm: Codable, Equatable {
    let from: String
    let to: String
}

struct ReportCalendar: Codable, Equatable {
    let year: ReportTerm
    let terms: [ReportTerm]
}

/// What the report route answers after the school calendar is saved or reset: the calendar now in force.
struct ReportCalendarSaved: Codable, Equatable {
    let ok: Bool
    let calendar: ReportCalendar
    let custom: Bool
    let stale: Bool
}

struct ReportGradeClasses: Codable, Equatable {
    let grade: String
    let classes: [String]
}

struct ReportLimits: Codable, Equatable {
    let maxDays: Int
}

/// Today, the school calendar (saved or approximate), and the grades with their classes.
struct ReportSetup: Codable, Equatable {
    let today: String
    let calendar: ReportCalendar
    let custom: Bool
    let stale: Bool
    let grades: [ReportGradeClasses]
    let limits: ReportLimits
}

struct ReportPerson: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
}

struct ReportPeople: Codable, Equatable {
    let students: [ReportPerson]
}

/// A notice Student Affairs sent to a parent, as the sent list shows it.
struct StaffSentNotice: Codable, Equatable, Identifiable {
    let id: String
    let category: String
    let priority: String
    let title: String
    let preview: String
    let studentId: String
    let studentName: String
    let senderName: String?
    let createdAt: String
    let withdrawn: Bool
    let read: Bool
    let parentHasAccount: Bool
}

struct StaffSentList: Codable, Equatable {
    let items: [StaffSentNotice]
}

/// A student a notice could not be sent to, and why (not_found, inactive, no_phone, duplicate).
struct StaffNoticeSkipped: Codable, Equatable, Identifiable {
    let studentId: String
    let name: String?
    let reason: String

    var id: String { studentId }
}

/// The answer to «send to the parents»: how many went, how many parents have no app account yet, and who was skipped.
struct StaffNoticeSent: Codable, Equatable {
    let ok: Bool?
    let sent: Int
    let withoutAccount: Int
    let skipped: [StaffNoticeSkipped]
}

/// «متابعة الغياب»: one row per student whose absences reached the limit (the website creates it when a round is approved).
struct StaffAbsenceFollow: Codable, Equatable, Identifiable {
    let studentId: String
    let status: String
    let totalCount: Int
    let lastAbsent: String
    let contactStatus: String
    let notes: String
    let actor: String?
    let updatedAt: String?

    var id: String { studentId }
}

struct StaffData: Codable, Equatable {
    let students: [StaffStudent]
    let attendance: [StaffAttendance]
    let cases: [StaffCase]
    let contacts: [StaffContact]?
    let followups: [StaffFollowup]?
    let attendanceRounds: [StaffRound]?
    let absenceEvents: [StaffAbsenceEvent]?
    let absenceFollowups: [StaffAbsenceFollow]?
    /// The school's settings by key («school», «schoolStartTime», …).
    let settings: [String: String]?
    /// Every attendance mark ever saved, by student and status. The server sends it only with a window (`?days=`), when `attendance` holds
    /// just the recent days; the student's totals then come from here.
    let attendanceCounts: [StaffAttendanceCount]?
    /// Present when the server sent a window of the day-by-day tables instead of all of them.
    let window: StaffDataWindow?
}

struct StaffAttendanceCount: Codable, Equatable {
    let studentId: String
    let status: String
    let count: Int
}

struct StaffDataWindow: Codable, Equatable {
    let days: Int
    /// The first day inside the window (YYYY-MM-DD, Saudi time).
    let since: String
}
