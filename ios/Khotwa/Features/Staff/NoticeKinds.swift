import Foundation

/// «إشعار لأولياء الأمور»: the kinds of notice, their titles, the limits and who can be reached.
/// The website's lib/notifications.ts, app/inbox/inbox-ui.ts and lib/parent-view.ts are the source.
enum NoticeKinds {
    static let categories = ["attendance", "late", "exit", "behavior", "academic", "health", "meeting", "activity", "commend", "general"]
    static let titleMin = 3
    static let titleMax = 120
    static let bodyMin = 3
    static let bodyMax = 4000
    /// Students in one send.
    static let studentsMax = 150
    /// Students listed at once (the rest are reached by narrowing the search).
    static let shownMax = 400

    private static let labels: [String: (String, String)] = [
        "attendance": ("الحضور والغياب", "Attendance"),
        "late": ("التأخر", "Lateness"),
        "exit": ("الاستئذان والانصراف", "Early exit"),
        "behavior": ("السلوك والانضباط", "Behaviour"),
        "academic": ("المستوى الدراسي", "Academic"),
        "health": ("الصحة والسلامة", "Health and safety"),
        "meeting": ("دعوة لمراجعة المدرسة", "Invitation to the school"),
        "activity": ("الأنشطة والرحلات", "Activities and trips"),
        "commend": ("شكر وتشجيع", "Praise"),
        "general": ("عام", "General"),
    ]

    private static let titles: [String: (String, String)] = [
        "attendance": ("إشعار حضور وغياب", "Attendance notice"),
        "late": ("إشعار تأخر", "Late arrival notice"),
        "exit": ("إشعار استئذان وخروج", "Early exit notice"),
        "behavior": ("إشعار سلوكي", "Behaviour notice"),
        "academic": ("إشعار دراسي", "Academic notice"),
        "health": ("إشعار صحي", "Health notice"),
        "meeting": ("دعوة لمراجعة المدرسة", "Invitation to visit the school"),
        "activity": ("إشعار نشاط", "Activity notice"),
        "commend": ("شكر وتقدير", "Commendation"),
        "general": ("إشعار من المدرسة", "Notice from the school"),
    ]

    static func label(_ category: String, arabic: Bool) -> String {
        guard let pair = labels[category] else { return category }
        return arabic ? pair.0 : pair.1
    }

    /// The title that comes with a kind, until Student Affairs writes his own.
    static func suggestedTitle(_ category: String, arabic: Bool) -> String {
        guard let pair = titles[category] else { return "" }
        return arabic ? pair.0 : pair.1
    }

    static func tone(_ category: String) -> Tone {
        switch category {
        case "attendance": return .blue
        case "late": return .amber
        case "exit", "meeting": return .violet
        case "behavior", "health": return .red
        case "academic", "activity": return .teal
        case "commend": return .green
        default: return .slate
        }
    }

    // MARK: Who can be reached

    private static let arabicDigits = Array("٠١٢٣٤٥٦٧٨٩")
    private static let persianDigits = Array("۰۱۲۳۴۵۶۷۸۹")

    /// The parent's mobile number as the notice route reads it: 05 and eight digits, or empty. (+966, 00966 and 966 are accepted.)
    static func parentPhone(_ value: String?) -> String {
        var text = ""
        for character in value ?? "" {
            if let index = arabicDigits.firstIndex(of: character) {
                text.append(Character(String(index)))
            } else if let index = persianDigits.firstIndex(of: character) {
                text.append(Character(String(index)))
            } else if character.isWhitespace || "()+-".contains(character) {
                continue
            } else {
                text.append(character)
            }
        }
        if text.hasPrefix("00966") {
            text = "0" + String(text.dropFirst(5))
        } else if text.hasPrefix("966") {
            text = "0" + String(text.dropFirst(3))
        }
        guard text.count == 10, text.hasPrefix("05"), text.allSatisfy({ $0.isASCII && $0.isNumber }) else { return "" }
        return text
    }

    // MARK: The student list

    /// Active students by name, narrowed by grade, class and the typed words.
    static func shown(_ students: [StaffStudent], grade: String, classroom: String, query: String) -> [StaffStudent] {
        let words = query.trimmed
        let found = students.filter { student in
            if (student.active ?? 1) == 0 { return false }
            if !grade.isEmpty && student.grade != grade { return false }
            if !classroom.isEmpty && student.classroom != classroom { return false }
            return words.isEmpty || student.name.contains(words)
        }
        return found.sorted { AttendanceLogic.arabicLess($0.name, $1.name) }
    }

    static func grades(_ students: [StaffStudent]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for student in students where (student.active ?? 1) != 0 && !seen.contains(student.grade) {
            seen.insert(student.grade)
            out.append(student.grade)
        }
        return out
    }

    static func classrooms(_ students: [StaffStudent], grade: String) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for student in students where (student.active ?? 1) != 0 && (grade.isEmpty || student.grade == grade) && !seen.contains(student.classroom) {
            seen.insert(student.classroom)
            out.append(student.classroom)
        }
        return out
    }

    /// How many of the chosen students have a number the notice can go to.
    static func reachable(_ students: [StaffStudent], picked: Set<String>) -> Int {
        students.filter { picked.contains($0.id) && ($0.active ?? 1) != 0 && !parentPhone($0.phone).isEmpty }.count
    }

    // MARK: The text

    static func titleReady(_ title: String) -> Bool { title.trimmed.count >= titleMin }
    static func bodyReady(_ body: String) -> Bool { body.trimmed.count >= bodyMin }

    static func skippedReason(_ reason: String, arabic: Bool) -> String {
        switch reason {
        case "not_found": return arabic ? "غير موجود" : "not found"
        case "inactive": return arabic ? "الطالب غير نشط" : "inactive student"
        case "no_phone": return arabic ? "لا يوجد رقم جوال صالح لولي الأمر" : "no valid parent mobile number"
        case "duplicate": return arabic ? "أُرسل الإشعار نفسه قبل لحظات" : "the same notice was just sent"
        default: return reason
        }
    }
}

struct SendNoticePayload: Encodable, Equatable {
    let studentIds: [String]
    let category: String
    let priority: String
    let title: String
    let body: String
}

struct WithdrawPayload: Encodable, Equatable {
    let id: String
}
