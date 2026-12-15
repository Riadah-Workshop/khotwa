import Foundation

// MARK: School visitors (GET and POST /api/visits)

/// A visit: someone who came to the school, registered at the gate or through the school's QR link.
struct Visit: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let phone: String?
    let reason: String
    let target: String?
    /// 0 or 1.
    let hasChild: Int?
    let childName: String?
    let childClass: String?
    /// «waiting», «inside», «met», «left» or «cancelled».
    let status: String
    let createdAt: String
    let enteredAt: String?
    let meetingAt: String?
    let leftAt: String?
    let notes: String?
    /// The student of the school the visitor's child was matched to, or empty.
    let studentId: String?
    let revision: Int
    /// «gate» or «portal».
    let source: String?
    let details: String?

    var hasChildFlag: Bool { (hasChild ?? 0) == 1 }
}

/// The school's visitor link: whether it exists and works.
struct VisitPortal: Codable, Equatable {
    let exists: Bool?
    let enabled: Bool?
    let rotatedAt: String?
}

struct VisitList: Codable, Equatable {
    let visits: [Visit]
    let truncated: Bool?
    let portal: VisitPortal?
    /// The address visitors scan (empty when the link is off or the site address is not known).
    let portalUrl: String?
    let portalPath: String?
}

struct VisitCount: Codable, Equatable {
    let waiting: Int
}

/// One line of a visit's history.
struct VisitEvent: Codable, Equatable, Identifiable {
    let id: String
    let at: String
    let actor: String
    let summary: String
}

struct VisitEvents: Codable, Equatable {
    let events: [VisitEvent]
}

/// The answer of `create` (and of a repeat of it: the same id is one visit).
struct VisitCreated: Codable, Equatable {
    let ok: Bool?
    let id: String?
    let duplicate: Bool?
}

/// The answer of `update`.
struct VisitUpdated: Codable, Equatable {
    let ok: Bool?
    let visit: Visit?
    let unchanged: Bool?
}

/// The answer of the link operations: the link's new state.
struct VisitPortalAnswer: Codable, Equatable {
    let ok: Bool?
    let portal: VisitPortal?
    let portalUrl: String?
}

/// `{op:"create"}`: a visitor standing at the gate.
struct VisitCreate: Encodable {
    let op = "create"
    let id: String
    let name: String
    let phone: String
    let reason: String
    let target: String
    let hasChild: Bool
    let childName: String
    let childClass: String
}

/// `{op:"update"}`: a step forward, the notes, or the student matched; only what changed is sent.
struct VisitUpdate: Encodable {
    let op = "update"
    let id: String
    let revision: Int
    var status: String? = nil
    var notes: String? = nil
    var studentId: String? = nil
}

/// `portal-enable`, `portal-rotate` or `portal-disable`.
struct VisitPortalCommand: Encodable {
    let op: String
}

// MARK: The website's rules (lib/visits.ts, app/visitors-panel.tsx)

enum VisitRules {
    static let statuses = ["waiting", "inside", "met", "left", "cancelled"]
    static let reasons = ["سؤال عن طالب", "تسجيل طالب", "استئذان طالب", "خلل في منصة مدرستي أو نور", "استدعاء إدارة المدرسة", "متابعة مستوى الطالب", "مقابلة معلم", "أخرى"]
    static let reasonsEnglish = ["Asking about a student", "Registering a student", "Taking a student out of school", "A problem with Madrasati or Noor", "Called in by the school", "Following up on a student’s progress", "Meeting a teacher", "Something else"]
    static let nameMin = 2
    static let nameMax = 120
    static let targetMax = 200
    static let childNameMax = 120
    static let childClassMax = 50
    static let notesMax = 3000
    /// The list refreshes by itself this often (seconds), as the website's does.
    static let refreshSeconds: UInt64 = 15

    static func statusName(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "waiting": return lang.t("بانتظار الدخول", "Waiting to enter")
        case "inside": return lang.t("داخل المدرسة", "Inside the school")
        case "met": return lang.t("تمت المقابلة", "Met")
        case "left": return lang.t("غادر المدرسة", "Left the school")
        case "cancelled": return lang.t("أُلغي الطلب", "Cancelled")
        default: return status
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "waiting": return .amber
        case "inside": return .green
        case "met": return .blue
        case "cancelled": return .red
        default: return .slate
        }
    }

    static func reasonName(_ reason: String, _ lang: LanguageStore) -> String {
        guard lang.language == .en, let index = reasons.firstIndex(of: reason) else { return reason }
        return reasonsEnglish[index]
    }

    /// Where a visit may go from a status: forward only (or cancelled while still waiting).
    static func next(_ status: String) -> [String] {
        switch status {
        case "waiting": return ["inside", "cancelled"]
        case "inside": return ["met", "left"]
        case "met": return ["left"]
        default: return []
        }
    }

    static func canMove(_ from: String, _ to: String) -> Bool { next(from).contains(to) }

    /// The words of a move to that status.
    static func actionName(to target: String, _ lang: LanguageStore) -> String {
        switch target {
        case "inside": return lang.t("تأكيد الدخول", "Confirm entry")
        case "met": return lang.t("تمت المقابلة", "Mark as met")
        case "left": return lang.t("تسجيل الخروج", "Record leaving")
        case "cancelled": return lang.t("إلغاء الطلب", "Cancel the request")
        default: return statusName(target, lang)
        }
    }

    /// The button of the one step that moves a visit forward (not cancelling).
    static func stepName(_ status: String, _ lang: LanguageStore) -> String? {
        stepTarget(status).map { actionName(to: $0, lang) }
    }

    static func stepTarget(_ status: String) -> String? {
        switch status {
        case "waiting": return "inside"
        case "inside": return "met"
        case "met": return "left"
        default: return nil
        }
    }

    /// Arabic-Indic and Persian digits to Latin ones.
    private static let latinDigits: [Character: Character] = {
        var map: [Character: Character] = [:]
        let latin = Array("0123456789")
        for (offset, character) in Array("٠١٢٣٤٥٦٧٨٩").enumerated() { map[character] = latin[offset] }
        for (offset, character) in Array("۰۱۲۳۴۵۶۷۸۹").enumerated() { map[character] = latin[offset] }
        return map
    }()

    /// `visitorPhone`: Arabic and Persian digits become Latin, spaces and signs go; a Saudi number becomes 05xxxxxxxx, another country's keeps its
    /// digits (8 to 15, not starting with 0). Empty when it is not a number.
    static func phone(_ raw: String) -> String {
        var digits = ""
        for character in raw {
            if character.isWhitespace || "()+.-".contains(character) { continue }
            digits.append(latinDigits[character] ?? character)
        }
        guard !digits.isEmpty, digits.allSatisfy({ $0.isASCII && $0.isNumber }) else { return "" }
        var saudi = digits
        if saudi.hasPrefix("00966") { saudi = "0" + String(saudi.dropFirst(5)) } else if saudi.hasPrefix("966") { saudi = "0" + String(saudi.dropFirst(3)) }
        if saudi.count == 10, saudi.hasPrefix("05") { return saudi }
        if digits.count == 9, digits.hasPrefix("5") { return "0" + digits }
        return (8...15).contains(digits.count) && !digits.hasPrefix("0") ? digits : ""
    }

    /// What is wrong with a visitor registered at the gate, in the app's language; nil when it can be saved. The number may be left out, but when it
    /// is written it must be a number; a child needs a name.
    static func createProblem(name: String, phone raw: String, reason: String, hasChild: Bool, childName: String, arabic: Bool) -> String? {
        if name.trimmed.count < nameMin { return arabic ? "اكتب الاسم (حرفان على الأقل)" : "Write the name (two letters at least)" }
        if !raw.trimmed.isEmpty && phone(raw).isEmpty { return arabic ? "اكتب رقم جوال صحيح" : "Write a valid mobile number" }
        if !reasons.contains(reason) { return arabic ? "اختر سبب الزيارة" : "Choose the reason for the visit" }
        if hasChild && childName.trimmed.count < 2 { return arabic ? "اكتب اسم الطالب" : "Write the student's name" }
        return nil
    }

    /// The list under a status chip (empty means all).
    static func filter(_ rows: [Visit], status: String) -> [Visit] {
        status.isEmpty ? rows : rows.filter { $0.status == status }
    }

    static func count(_ rows: [Visit], status: String) -> Int {
        filter(rows, status: status).count
    }

    /// `csvQuote`: a cell in quotes, a formula-looking start disarmed with an apostrophe.
    static func csvQuote(_ value: String) -> String {
        let starters: Set<Character> = ["=", "+", "@", "-", "\t", "\r"]
        let disarmed = (value.first.map { starters.contains($0) } ?? false) ? "'" : ""
        return "\"" + disarmed + value.replacingOccurrences(of: "\"", with: "\"\"") + "\""
    }

    /// The list as the website's CSV file (with the byte-order mark so a spreadsheet reads Arabic).
    static func csv(_ rows: [Visit], _ lang: LanguageStore) -> String {
        let head = [lang.t("الزائر", "Visitor"), lang.t("الجوال", "Mobile"), lang.t("سبب الزيارة", "Reason"), lang.t("المطلوب مقابلته", "Meeting with"), lang.t("الابن", "Child"), lang.t("الصف", "Class"), lang.t("الحالة", "Status"), lang.t("الطلب", "Requested"), lang.t("الدخول", "Entered"), lang.t("المقابلة", "Met"), lang.t("الخروج", "Left"), lang.t("الملاحظات", "Notes"), lang.t("التفاصيل", "Details")]
        func stamp(_ value: String?) -> String { (value ?? "").isEmpty ? "—" : DateText.stamp(fromISO: value ?? "", lang.language) }
        let body = rows.map { row -> [String] in
            [row.name, row.phone ?? "", reasonName(row.reason, lang), row.target ?? "", row.childName ?? "", row.childClass ?? "", statusName(row.status, lang), stamp(row.createdAt), stamp(row.enteredAt), stamp(row.meetingAt), stamp(row.leftAt), row.notes ?? "", row.details ?? ""]
        }
        return "\u{FEFF}" + ([head] + body).map { $0.map(csvQuote).joined(separator: ",") }.joined(separator: "\r\n")
    }
}
