import Foundation

// The system administrator's two tools in the app: the school holidays (app/api/admin/holidays) and the change log (app/api/admin/change-log).

// MARK: Holidays («الإجازات الرسمية»)

/// The days besides Friday and Saturday when schools are closed: a parent's leave request is refused on them.
struct HolidayList: Codable, Equatable {
    let holidays: [AdminHoliday]
}

struct AdminHoliday: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let nameEn: String?
    /// The first and last day, YYYY-MM-DD.
    let start: String
    let end: String
}

/// `{op: 'save'}` with an id changes that holiday, without one it adds a new one.
struct HolidaySave: Encodable, Equatable {
    let op = "save"
    let id: String?
    let name: String
    let nameEn: String
    let start: String
    let end: String
}

struct HolidayDelete: Encodable, Equatable {
    let op = "delete"
    let id: String
}

struct HolidayDone: Codable, Equatable {
    let ok: Bool?
    let id: String?
}

enum HolidayRules {
    /// The website's limits (app/api/admin/holidays/route.ts).
    static let nameMin = 2
    static let nameMax = 80
    static let rows = 200

    static func validName(_ text: String) -> Bool {
        let count = text.trimmed.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression).count
        return (nameMin ... nameMax).contains(count)
    }

    static func validEnglishName(_ text: String) -> Bool {
        text.trimmed.count <= nameMax
    }

    /// The last day may not be before the first (the dates are YYYY-MM-DD, so the texts compare as days do).
    static func validRange(start: String, end: String) -> Bool {
        start.count == 10 && end.count == 10 && end >= start
    }
}

// MARK: Change log («سجل التغييرات»)

struct ChangePage: Codable, Equatable {
    let rows: [ChangeEntry]
    /// Where the next page starts (nil when this is the last).
    let next: String?
    let total: Int
    let actors: Int
    let schools: [ChangeSchool]
    let retentionDays: Int
}

struct ChangeSchool: Codable, Equatable, Identifiable {
    let id: String
    let name: String
}

struct ChangeEntry: Codable, Equatable, Identifiable {
    let id: String
    let at: String
    let day: String
    let actorId: String
    let actorName: String
    let actorEmail: String
    let actorRole: String
    let actorPhone: String
    let schoolId: String
    let schoolName: String
    let method: String
    let path: String
    let op: String
    /// The route and the operation, like `/api/complaints:reply`.
    let action: String
    let targets: ChangeTargets
    let count: Int
    let status: Int
    let channel: String
    let appVersion: String

    /// The change went through (a 2xx answer); anything else was refused or failed.
    var succeeded: Bool { (200 ..< 300).contains(status) }
}

/// The ids a change touched (`studentId`, `schoolId`…). A damaged row decodes to none rather than failing the whole page.
struct ChangeTargets: Codable, Equatable {
    let values: [String: String]

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        values = (try? container.decode([String: String].self)) ?? [:]
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(values)
    }
}

enum ChangeLogRules {
    static let roles = ["main_admin", "manager", "deputy", "absence_officer", "bus_staff", "parent", "fushati_admin", "fushati_agent"]
    static let pageSize = 100
    static let queryMax = 100

    static func roleName(_ role: String, _ lang: LanguageStore) -> String {
        switch role {
        case "main_admin": return lang.t("مدير النظام", "System administrator")
        case "manager": return lang.t("مدير المدرسة", "School manager")
        case "deputy": return lang.t("وكيل شؤون الطلاب", "Student Affairs Agent")
        case "absence_officer": return lang.t("مسؤول الغياب", "Absence officer")
        case "bus_staff": return lang.t("طاقم النقل المدرسي", "School transport staff")
        case "parent": return lang.t("ولي أمر", "Parent")
        case "fushati_admin": return lang.t("مدير فسحتي", "Fushati manager")
        case "fushati_agent": return lang.t("موظف فسحتي", "Fushati staff")
        default: return role
        }
    }

    /// The first day of the periods the screen offers, counting back from today (Riyadh).
    static func fromDay(days: Int) -> String {
        DateText.day(DateText.addingDays(-(max(days, 1) - 1)))
    }
}
