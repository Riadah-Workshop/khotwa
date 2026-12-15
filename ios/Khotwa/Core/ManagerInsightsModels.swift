import Foundation

// What the school manager reads beside the plain counts: each month against the month before it, what Student Affairs did, and the cafeteria
// summary. The shapes are the website's own (app/api/manager/overview, lib/manager-insights.ts; app/api/fushati `manager-summary`).

struct ManagerMonth: Codable, Equatable, Identifiable {
    let month: String
    let cases: Int
    let attendance: Int
    let present: Int
    let late: Int
    let absent: Int
    /// Share of records where the student came (present or late); nil when nothing was recorded.
    let attendanceRate: Int?
    let absenceRate: Int?
    let lateRate: Int?
    /// Percent change of the cases against the month before; nil when the month before had none.
    let casesChange: Int?
    /// Rates are percentages already, so their change is in percentage points.
    let attendancePoints: Int?
    let absencePoints: Int?
    /// The month still running: its cases are held against the same days of the month before.
    let inProgress: Bool
    let daysIn: Int?

    var id: String { month }
}

struct ManagerPeriod: Codable, Equatable {
    let from: String
    let to: String
}

struct ManagerWork: Codable, Equatable {
    let period: ManagerPeriod
    let previous: ManagerPeriod
    let tasks: [ManagerTask]
}

struct ManagerTask: Codable, Equatable, Identifiable {
    let key: String
    let total: Int
    /// How many were dealt with; nil for a task with no «done» (the cases recorded).
    let done: Int?
    let rate: Int?
    let previousTotal: Int
    let previousRate: Int?
    let change: Int?
    let ratePoints: Int?

    var id: String { key }
}

struct CafeteriaSummaryList: Codable, Equatable {
    let cafeterias: [CafeteriaSummary]
}

struct CafeteriaSummary: Codable, Equatable, Identifiable {
    let name: String
    let purchases: Int
    let salesMinor: Int

    var id: String { name }

    enum CodingKeys: String, CodingKey {
        case name
        case purchases
        case salesMinor = "sales_minor"
    }

    /// Riyals with two decimals; the server keeps halalas.
    var sales: String { String(format: "%.2f", Double(salesMinor) / 100) }
}

/// The words and small figures behind the manager's screens (kept apart from the views so they can be tested).
enum ManagerInsights {
    /// The tasks in the order the website shows them.
    static let order = [
        "cases", "followups", "parentNotices", "rounds", "absenceFollowups", "tasks", "activities", "consents", "papers",
        "leave", "absenceNotices", "complaints", "familyNotes",
    ]

    static func taskLabel(_ key: String, _ lang: LanguageStore) -> String {
        switch key {
        case "cases": return lang.t("الحالات المسجلة", "Cases recorded")
        case "followups": return lang.t("متابعة الحالات", "Case follow-ups")
        case "parentNotices": return lang.t("إشعار أولياء الأمور بالحالات", "Parents notified of cases")
        case "rounds": return lang.t("حصر الحضور", "Attendance rounds")
        case "absenceFollowups": return lang.t("متابعة الغياب المتكرر", "Repeated-absence follow-ups")
        case "tasks": return lang.t("مهام المتابعة", "Follow-up tasks")
        case "activities": return lang.t("الرحلات والأنشطة", "Trips and activities")
        case "consents": return lang.t("موافقات أولياء الأمور على الرحلات", "Parent consents for trips")
        case "papers": return lang.t("أوراق عدم التفاعل", "Non-participation papers")
        case "leave": return lang.t("طلبات الاستئذان", "Leave requests")
        case "absenceNotices": return lang.t("إبلاغات الغياب من الأولياء", "Absence notices from parents")
        case "complaints": return lang.t("شكاوى أولياء الأمور", "Parents' complaints")
        case "familyNotes": return lang.t("ملاحظات الأسر", "Family notes")
        default: return key
        }
    }

    /// What «done» means for a task.
    static func doneLabel(_ key: String, _ lang: LanguageStore) -> String {
        switch key {
        case "followups", "absenceFollowups": return lang.t("أُغلقت", "closed")
        case "parentNotices": return lang.t("أُشعر وليّ الأمر", "parent notified")
        case "rounds": return lang.t("اكتمل", "completed")
        case "tasks": return lang.t("أُنجزت", "done")
        case "activities": return lang.t("نُفذت", "carried out")
        case "consents": return lang.t("أجاب وليّ الأمر", "answered")
        case "papers": return lang.t("أُعيدت", "returned")
        case "leave": return lang.t("أُجيب عنها", "answered")
        case "absenceNotices", "familyNotes": return lang.t("اطُّلع عليها", "read")
        case "complaints": return lang.t("رُدّ عليها أو أُغلقت", "answered or closed")
        default: return ""
        }
    }

    /// «▲ 12%» / «▼ 5%» / «= 0%» / «—»: the arrow carries the direction, so colour is never the only sign.
    static func changeText(_ change: Int?, unit: String = "%") -> String {
        guard let change = change else { return "—" }
        if change == 0 { return "= 0" + unit }
        return (change > 0 ? "▲ " : "▼ ") + String(abs(change)) + unit
    }

    /// Green when it moved the good way, red when the bad way, grey when it did not move, there is nothing to compare with, or more or less is
    /// neither good nor bad (`upIsGood` nil).
    static func tone(change: Int?, upIsGood: Bool?) -> Tone {
        guard let change = change, change != 0, let upIsGood = upIsGood else { return .slate }
        return (change > 0) == upIsGood ? .green : .red
    }

    /// The tasks that have a «done», added up: how many were dealt with of how many, and the share.
    static func overall(_ tasks: [ManagerTask]) -> (done: Int, total: Int, percent: Int?) {
        let counted = tasks.filter { $0.done != nil && $0.total > 0 }
        let done = counted.reduce(0) { $0 + ($1.done ?? 0) }
        let total = counted.reduce(0) { $0 + $1.total }
        let percent: Int? = total > 0 ? Int((Double(done) / Double(total) * 100).rounded()) : nil
        return (done, total, percent)
    }
}
