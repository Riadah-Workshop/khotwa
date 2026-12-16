import Foundation

// MARK: Parents' messages (GET and POST /api/messages, which the website passes on to its contact-form inbox)

/// A message a parent sent through the school's contact form.
struct ParentMessage: Codable, Equatable, Identifiable {
    let id: String
    let studentName: String
    let teacherName: String?
    let senderRole: String?
    let phone: String?
    let grade: String
    let kind: String
    let details: String
    /// «new», «processing» or «done».
    let status: String
    let notes: String
    let createdAt: String
    let updatedAt: String
    let actor: String
    let revision: Int
    let attachmentKey: String?
    let replyCount: Int?
    let lastReplyAt: String?

    var hasAttachment: Bool { !(attachmentKey ?? "").isEmpty }
}

struct ParentMessageList: Codable, Equatable {
    let messages: [ParentMessage]
    /// The messages in each status.
    let counts: [String: Int]?
    /// The public contact form's address, to give to parents.
    let formUrl: String?
    /// The server shows only the newest 1000 of a filter.
    let truncated: Bool?
}

/// The answer of `?count=1`: only the numbers in each status.
struct ParentMessageCount: Codable, Equatable {
    let counts: [String: Int]?
}

/// One step of a message's history: an action recorded, or a reply opened or sent.
struct ParentMessageEvent: Codable, Equatable, Identifiable {
    let id: String
    let kind: String?
    let replyText: String?
    let phone: String?
    let status: String
    let notes: String
    let at: String
    let actor: String
}

struct ParentMessageEvents: Codable, Equatable {
    let events: [ParentMessageEvent]
}

/// `{op:"update"}`: the status and the action taken, on the revision the agent saw.
struct ParentMessageUpdate: Encodable {
    let op = "update"
    let id: String
    let revision: Int
    let status: String
    let notes: String
}

/// `{op:"reply"}`: records that a reply was opened in WhatsApp, or confirmed as sent. `replyId` is one per reply, so recording twice is one record.
struct ParentMessageReply: Encodable {
    let op = "reply"
    let id: String
    let replyId: String
    /// «opened» or «sent».
    let stage: String
    let text: String
}

/// What a saved reply template is (GET /api/reply-templates).
struct ReplyTemplateList: Codable, Equatable {
    let templates: [ReplyTemplate]
}

struct ReplyTemplate: Codable, Equatable, Identifiable {
    let id: String
    let title: String
    let body: String
    let createdAt: String?
}

// MARK: The website's rules (app/messages-panel.tsx, lib/reply-templates.ts)

enum MessageRules {
    static let statuses = ["new", "processing", "done"]
    /// The kinds the filter offers: the website's two kinds of kind words, and «everything else».
    static let thanksKind = "شكر لمعلم"
    static let traceKind = "اترك أثرًا"
    static let otherFilter = "other"
    static let notesMax = 3000
    static let replyMax = 3000

    static func statusName(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "new": return lang.t("جديد", "New")
        case "processing": return lang.t("قيد المعالجة", "In progress")
        case "done": return lang.t("تمت المعالجة", "Done")
        default: return lang.t("جميع الرسائل", "All messages")
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "new": return .red
        case "processing": return .amber
        case "done": return .green
        default: return .slate
        }
    }

    /// The parent's number the way the website accepts a reply: a Saudi mobile, 05 and eight digits.
    static func validPhone(_ phone: String?) -> Bool {
        guard let phone = phone, phone.count == 10, phone.hasPrefix("05") else { return false }
        return phone.allSatisfy { $0.isASCII && $0.isNumber }
    }

    /// `966…` for wa.me, from a valid mobile.
    static func whatsappNumber(_ phone: String?) -> String? {
        guard validPhone(phone), let phone = phone else { return nil }
        return "966" + phone.dropFirst()
    }

    /// The list's search: words in the student, the sender, the phone, the teacher, the grade, the kind or the text.
    static func filter(_ rows: [ParentMessage], query: String) -> [ParentMessage] {
        let words = query.trimmed
        if words.isEmpty { return rows }
        return rows.filter { [$0.studentName, $0.senderRole ?? "", $0.phone ?? "", $0.teacherName ?? "", $0.grade, $0.kind, $0.details].joined(separator: " ").contains(words) }
    }

    static func replyProblem(_ text: String, arabic: Bool) -> String? {
        if text.trimmed.isEmpty { return arabic ? "اكتب نص الرد." : "Write the reply." }
        if text.count > replyMax { return arabic ? "الرد طويل." : "The reply is too long." }
        return nil
    }

    // MARK: Replies

    private static let greeting = "وعليكم السلام ورحمة الله وبركاته،\nولي أمر الطالب {{اسم الطالب}}،"
    private static let signature = "\n\nمع تحيات وكيل شؤون الطلاب: {{الوكيل}}\n{{المدرسة}}"

    /// The website's four ready replies (lib/reply-templates.ts `REPLY_PRESETS`), with their placeholders.
    static let presets: [ReplyTemplate] = [
        ReplyTemplate(id: "received", title: "استلام الرسالة", body: greeting + "\nنشكر تواصلكم وحرصكم على ابنكم. تم الاطلاع على رسالتكم، وسنراجع الموضوع ونوافيكم بما يستجد بإذن الله." + signature, createdAt: nil),
        ReplyTemplate(id: "thanks", title: "شكر وتقدير", body: greeting + "\nنشكر لكم كلماتكم الطيبة وتقديركم لجهود المدرسة ومعلميها. يسعدنا تعاونكم ومشاركتكم، ونسأل الله التوفيق لأبنائنا الطلاب." + signature, createdAt: nil),
        ReplyTemplate(id: "visit", title: "دعوة للحضور", body: greeting + "\nيسعدنا استقبالكم في المدرسة لمناقشة الموضوع ومتابعته معكم. نأمل التواصل معنا لتنسيق وقت الزيارة المناسب. شكرًا لتعاونكم." + signature, createdAt: nil),
        ReplyTemplate(id: "resolved", title: "تمت المعالجة", body: greeting + "\nنفيدكم بأنه تمت متابعة الموضوع واتخاذ الإجراء المناسب بشأنه. نشكر لكم تواصلكم، ويسعدنا استقبال أي ملاحظة إضافية." + signature, createdAt: nil),
    ]

    /// Thanks for a teacher and «leave a trace» get the thanks reply; everything else the received reply.
    static func defaultPreset(for kind: String) -> ReplyTemplate {
        (kind == thanksKind || kind == traceKind) ? presets[1] : presets[0]
    }

    /// `renderReply`: the five placeholders filled in (the teacher's name «المعلم» when the message names none).
    static func render(_ body: String, message: ParentMessage, school: String, deputy: String) -> String {
        let values: [String: String] = [
            "اسم الطالب": message.studentName,
            "الصف": message.grade,
            "اسم المعلم": (message.teacherName ?? "").isEmpty ? "المعلم" : (message.teacherName ?? ""),
            "المدرسة": school.isEmpty ? AttendanceLogic.fallbackSchool : school,
            "الوكيل": deputy.isEmpty ? "________________" : deputy,
        ]
        var result = body
        for (key, value) in values { result = result.replacingOccurrences(of: "{{" + key + "}}", with: value) }
        return result
    }
}
