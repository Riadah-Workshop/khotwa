import Foundation

// The student report («تقرير الطالب»): one child, one period, the way the Ministry's Madrasati student report is laid out (docs/STUDENT-REPORT.md).
// Every shape is the one lib/student-report-card.ts builds and the routes send (app/api/parent/report for a parent, app/api/student-report for the
// Student Affairs Agent). The server works every figure out; the phone only draws them. Everything the server may leave out is optional.

/// How a line of the report is coloured: good = positive behaviour, bad = a violation, warn = lateness, info = anything else the school noted.
/// A word this app does not know reads as `info`, so a newer server cannot break the screen.
enum StudentReportTone: String, Codable, Equatable {
    case good, bad, warn, info

    init(from decoder: Decoder) throws {
        let word = try decoder.singleValueContainer().decode(String.self)
        self = StudentReportTone(rawValue: word) ?? .info
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    var tone: Tone {
        switch self {
        case .good: return .green
        case .bad: return .red
        case .warn: return .amber
        case .info: return .blue
        }
    }
}

/// A school day with its Hijri date written the way Madrasati writes it on this report: «1448/6/21».
struct StudentReportDay: Codable, Equatable {
    let day: String
    let hijri: String
}

struct StudentReportStudent: Codable, Equatable {
    let name: String
    let grade: String
    let classroom: String
}

struct StudentReportPeriodInfo: Codable, Equatable {
    let kind: String
    let from: String
    let to: String
    let label: ReportText
    let fromHijri: String
    let toHijri: String
}

struct StudentReportIssued: Codable, Equatable {
    let day: String
    /// «09:07», Riyadh time.
    let time: String
    let hijri: String
}

struct StudentReportStats: Codable, Equatable {
    let records: Int
    let positive: Int
    let negative: Int
    /// Lateness (the morning and to a lesson): shown apart, not counted as behaviour.
    let warnings: Int
    let daysWithRecords: Int
    let leaves: Int
    let notes: Int
}

struct StudentReportSummary: Codable, Equatable {
    /// `none`, `excellent`, `good`, `watch` or `support`.
    let level: String
    let text: ReportText
    let reasons: [ReportText]
}

struct StudentReportFrequent: Codable, Equatable {
    let label: ReportText
    let tone: StudentReportTone
    let count: Int
}

struct StudentReportIndicators: Codable, Equatable {
    let positivePct: Double?
    let negativePct: Double?
    let attendancePct: Double?
    let lastRecord: StudentReportDay?
    let mostFrequent: StudentReportFrequent?
}

struct StudentReportLogRow: Codable, Equatable, Identifiable {
    let key: String
    let label: ReportText
    let tone: StudentReportTone
    let count: Int
    let days: [StudentReportDay]

    var id: String { key }
}

struct StudentReportNote: Codable, Equatable {
    let day: String
    let hijri: String
    /// «09:07», or empty when the school wrote only the day.
    let time: String
    let tone: StudentReportTone
    let label: ReportText
    /// What the school wrote. Never on a parent's copy.
    let text: ReportText?
}

struct StudentReportGroup: Codable, Equatable, Identifiable {
    /// `present`, `late`, `absent`, `excused` or `leave`.
    let status: String
    let count: Int
    let days: [StudentReportDay]

    var id: String { status }
}

struct StudentReportDetail: Codable, Equatable {
    let day: String
    let hijri: String
    /// `late`, `absent`, `excused` or `leave`.
    let status: String
    let note: ReportText?
}

struct StudentReportAttendance: Codable, Equatable {
    let recorded: Int
    let present: Int
    let late: Int
    let absent: Int
    let excused: Int
    let leaves: Int
    let groups: [StudentReportGroup]
    let detail: [StudentReportDetail]
}

struct StudentReportPrevious: Codable, Equatable {
    let label: ReportText
    let attendancePct: Double?
    let positive: Int
    let negative: Int
    let attendanceChange: Double?
}

struct StudentReportSignatures: Codable, Equatable {
    let deputy: String
    let principal: String
}

struct StudentReportCard: Codable, Equatable {
    let version: Int
    /// `parent` (no free text staff wrote) or `staff`.
    let audience: String
    let school: String
    let student: StudentReportStudent
    let period: StudentReportPeriodInfo
    let issued: StudentReportIssued
    let stats: StudentReportStats
    let summary: StudentReportSummary
    let indicators: StudentReportIndicators
    let log: [StudentReportLogRow]
    let notes: [StudentReportNote]
    let attendance: StudentReportAttendance
    let previous: StudentReportPrevious?
    let signatures: StudentReportSignatures

    var isParentCopy: Bool { audience == "parent" }
}

/// GET /api/parent/report: the report of one of the parent's own children.
struct StudentReportAnswer: Codable, Equatable {
    let card: StudentReportCard
    let today: String
    let custom: Bool
    let calendar: ReportCalendar
}

/// GET /api/student-report: the report of one student, or of every active student of one class (at most 80), in the order of the class list.
struct StudentReportCards: Codable, Equatable {
    let cards: [StudentReportCard]
    let today: String
    let custom: Bool
    let calendar: ReportCalendar
}

/// The words of the report that more than one screen uses, so the screen and the PDF say the same thing.
enum StudentReportWords {
    static let statusOrder = ["present", "late", "absent", "excused", "leave"]

    static func status(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "present": return lang.t("حاضر", "Present")
        case "late": return lang.t("متأخر", "Late")
        case "absent": return lang.t("غائب", "Absent")
        case "excused": return lang.t("غائب بعذر مقدّم", "Absent, excuse sent")
        default: return lang.t("مستأذن", "Left with permission")
        }
    }

    static func statusTone(_ status: String) -> StudentReportTone {
        switch status {
        case "present": return .good
        case "late": return .warn
        case "absent": return .bad
        default: return .info
        }
    }

    static func levelTone(_ level: String) -> Tone {
        switch level {
        case "excellent": return .green
        case "good": return .teal
        case "watch": return .amber
        case "support": return .red
        default: return .slate
        }
    }

    static func levelIcon(_ level: String) -> String {
        switch level {
        case "excellent": return "star.fill"
        case "good": return "checkmark.seal.fill"
        case "watch": return "exclamationmark.triangle.fill"
        case "support": return "lifepreserver.fill"
        default: return "tray"
        }
    }

    /// «92%», «92.5%», or a dash when the school has too little recorded to say.
    static func percent(_ value: Double?) -> String {
        guard let value = value else { return "—" }
        let whole = value.rounded() == value
        return (whole ? String(Int(value)) : String(format: "%.1f", value)) + "%"
    }

    /// «09:07» as «9:07 ص» / «9:07 AM»; empty for anything else.
    static func clock(_ time: String, _ lang: LanguageStore) -> String {
        let parts = time.split(separator: ":")
        guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]), (0...23).contains(hour), (0...59).contains(minute), parts[1].count == 2 else { return "" }
        let twelve = hour % 12 == 0 ? 12 : hour % 12
        let mark = hour < 12 ? lang.t("ص", "AM") : lang.t("م", "PM")
        return String(twelve) + ":" + String(parts[1]) + " " + mark
    }

    /// The text of a bilingual word in the person's language.
    static func text(_ word: ReportText, _ lang: LanguageStore) -> String { lang.language.isArabic ? word.ar : word.en }
}
