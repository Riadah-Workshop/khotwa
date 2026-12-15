import Foundation

// MARK: Follow-up appointments and the evidence file (GET and POST /api/school-work, POST and GET /api/evidence-file)

/// A follow-up appointment: the next step, who does it and by when.
struct StaffTask: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String?
    let caseId: String?
    let title: String
    let dueDate: String
    let responsible: String?
    let notes: String?
    /// «open» or «done».
    let status: String
    let outcome: String?
    let revision: Int
    let createdAt: String?
    let updatedAt: String?
    let actor: String?
}

/// One piece of evidence: a title, a field, a day, and optionally a student, a case, a link and a file.
struct StaffEvidence: Codable, Equatable, Identifiable {
    let id: String
    let tripId: String?
    let studentId: String?
    let caseId: String?
    let title: String
    let domain: String
    let evidenceDate: String
    let notes: String?
    let url: String?
    let fileKey: String?
    let fileName: String?
    let mime: String?
    let size: Int?
    /// 0 or 1.
    let archived: Int?
    let revision: Int
    let createdAt: String?
    let actor: String?

    var hasFile: Bool { !(fileKey ?? "").isEmpty }
    var isArchived: Bool { (archived ?? 0) == 1 }
}

/// What the app reads of `/api/school-work` besides the trips: the follow-up appointments and the evidence.
struct StaffWorkData: Codable, Equatable {
    let tasks: [StaffTask]
    let evidence: [StaffEvidence]
}

/// The answer of a save that makes a record (`ok` and the record's id).
struct WorkSaved: Codable, Equatable {
    let ok: Bool?
    let id: String?
}

/// `task-save`. The website sends `studentId` and `caseId` always, `null` when there is none, so they are written even when empty.
struct TaskSave: Encodable {
    let id: String
    /// Present when an open appointment is changed; absent for a new one.
    let revision: Int?
    let studentId: String?
    let caseId: String?
    let title: String
    let dueDate: String
    let responsible: String
    let notes: String

    private enum CodingKeys: String, CodingKey { case id, revision, studentId, caseId, title, dueDate, responsible, notes }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encodeIfPresent(revision, forKey: .revision)
        try container.encode(studentId, forKey: .studentId)
        try container.encode(caseId, forKey: .caseId)
        try container.encode(title, forKey: .title)
        try container.encode(dueDate, forKey: .dueDate)
        try container.encode(responsible, forKey: .responsible)
        try container.encode(notes, forKey: .notes)
    }
}

/// `task-status`: done (with what came of it) or open again.
struct TaskStatusSave: Encodable {
    let id: String
    let revision: Int
    let status: String
    let outcome: String
}

/// `evidence-save`. A general piece of evidence has `studentId: null`.
struct EvidenceSave: Encodable {
    let id: String
    let studentId: String?
    let caseId: String?
    let title: String
    let domain: String
    let evidenceDate: String
    let notes: String
    let url: String

    private enum CodingKeys: String, CodingKey { case id, studentId, caseId, title, domain, evidenceDate, notes, url }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(studentId, forKey: .studentId)
        try container.encode(caseId, forKey: .caseId)
        try container.encode(title, forKey: .title)
        try container.encode(domain, forKey: .domain)
        try container.encode(evidenceDate, forKey: .evidenceDate)
        try container.encode(notes, forKey: .notes)
        try container.encode(url, forKey: .url)
    }
}

/// `evidence-archive`: put away (or bring back) a piece of evidence; nothing is deleted.
struct EvidenceArchiveSave: Encodable {
    let id: String
    let revision: Int
    let archived: Bool
}

// MARK: The website's rules (lib/school-work.ts, lib/evidence-batch.ts)

enum WorkRules {
    static let titleMin = 2
    static let titleMax = 200
    static let responsibleMax = 200
    static let notesMax = 3000
    static let urlMax = 2000
    static let maxFiles = 20
    static let maxFileBytes = 8 * 1024 * 1024
    /// The six fields evidence is filed under, in the website's order.
    static let domains = ["attendance", "behavior", "parents", "activities", "reports", "other"]
    static let groups = ["all", "overdue", "today", "upcoming", "done"]

    static func domainName(_ domain: String, _ lang: LanguageStore) -> String {
        switch domain {
        case "attendance": return lang.t("الحضور والانضباط", "Attendance and discipline")
        case "behavior": return lang.t("الحالات السلوكية", "Behaviour cases")
        case "parents": return lang.t("التواصل مع الأسرة", "Family communication")
        case "activities": return lang.t("الأنشطة والرحلات", "Activities and trips")
        case "reports": return lang.t("التقارير والإنجازات", "Reports and achievements")
        case "other": return lang.t("أخرى", "Other")
        default: return domain
        }
    }

    static func groupName(_ group: String, _ lang: LanguageStore) -> String {
        switch group {
        case "overdue": return lang.t("متأخرة", "Overdue")
        case "today": return lang.t("اليوم", "Today")
        case "upcoming": return lang.t("قادمة", "Upcoming")
        case "done": return lang.t("مكتملة", "Done")
        default: return lang.t("كل المواعيد", "All")
        }
    }

    static func groupTone(_ group: String) -> Tone {
        switch group {
        case "overdue": return .red
        case "today": return .amber
        case "done": return .green
        default: return .blue
        }
    }

    /// `scheduledGroup`: done, overdue (before today), today, or upcoming.
    static func group(_ task: StaffTask, today: String = DateText.today()) -> String {
        if task.status == "done" { return "done" }
        if task.dueDate < today { return "overdue" }
        return task.dueDate == today ? "today" : "upcoming"
    }

    /// The list's filter and order: the open ones first, by day; the search looks in the title, the responsible person and the student's name.
    static func filter(_ tasks: [StaffTask], group chosen: String, query: String, studentName: (String?) -> String, today: String = DateText.today()) -> [StaffTask] {
        let words = query.trimmed
        return tasks.filter { task in
            (chosen == "all" || group(task, today: today) == chosen)
                && (words.isEmpty || [task.title, task.responsible ?? "", studentName(task.studentId)].joined(separator: " ").contains(words))
        }
        .sorted { first, second in
            if (first.status == "done") != (second.status == "done") { return first.status != "done" }
            return first.dueDate < second.dueDate
        }
    }

    static func count(_ tasks: [StaffTask], group chosen: String, today: String = DateText.today()) -> Int {
        tasks.filter { chosen == "all" || group($0, today: today) == chosen }.count
    }

    static func validDay(_ text: String) -> Bool { Movements.validDay(text) }

    /// What is wrong with an appointment before it is sent; nil when it can be saved.
    static func taskProblem(title: String, day: String, responsible: String, notes: String, arabic: Bool) -> String? {
        let name = title.trimmed
        if name.count < titleMin || name.count > titleMax { return arabic ? "اكتب عنوان المتابعة (حرفان على الأقل)." : "Write the follow-up title (two letters at least)." }
        if !validDay(day) { return arabic ? "راجع التاريخ" : "Check the date" }
        if responsible.trimmed.count > responsibleMax { return arabic ? "اسم المسؤول طويل." : "The responsible person's name is too long." }
        if notes.trimmed.count > notesMax { return arabic ? "الملاحظات طويلة." : "The notes are too long." }
        return nil
    }

    /// An appointment is done only with what came of it written.
    static func canComplete(outcome: String) -> Bool {
        let text = outcome.trimmed
        return !text.isEmpty && text.count <= notesMax
    }

    /// A supporting link: empty, or an http(s) address with no user name or password (the website's `webUrl`).
    static func validLink(_ text: String) -> Bool {
        let value = text.trimmed
        if value.isEmpty { return true }
        guard value.count <= urlMax, let parts = URLComponents(string: value), let scheme = parts.scheme?.lowercased() else { return false }
        guard scheme == "https" || scheme == "http", let host = parts.host, !host.isEmpty else { return false }
        return parts.user == nil && parts.password == nil
    }

    static func evidenceProblem(title: String, day: String, notes: String, link: String, arabic: Bool) -> String? {
        let name = title.trimmed
        if name.count < titleMin || name.count > titleMax { return arabic ? "اكتب عنوان الشاهد (حرفان على الأقل)." : "Write the evidence title (two letters at least)." }
        if !validDay(day) { return arabic ? "راجع التاريخ" : "Check the date" }
        if notes.trimmed.count > notesMax { return arabic ? "الوصف طويل." : "The description is too long." }
        if !validLink(link) { return arabic ? "أدخل رابطًا صحيحًا يبدأ بـ https" : "Enter a valid link starting with https" }
        return nil
    }

    /// With files, each becomes its own piece of evidence titled «title — file name», kept to 200 letters (`saveEvidenceAttachments`).
    static func fileTitle(_ title: String, file: String) -> String {
        String((title + " — " + file).prefix(titleMax))
    }

    /// The evidence list's filter, newest day first: archived or not, a field, a period and words in the title, the description and the student's name.
    static func filter(_ rows: [StaffEvidence], archived: Bool, domain: String, from: String, to: String, query: String, studentName: (String?) -> String) -> [StaffEvidence] {
        let words = query.trimmed
        return rows.filter { row in
            row.isArchived == archived
                && (domain.isEmpty || row.domain == domain)
                && (from.isEmpty || row.evidenceDate >= from)
                && (to.isEmpty || row.evidenceDate <= to)
                && (words.isEmpty || [row.title, row.notes ?? "", studentName(row.studentId)].joined(separator: " ").contains(words))
        }
        .sorted { $0.evidenceDate > $1.evidenceDate }
    }

    /// Whether the app may send these files: at most 20, each at most 8 MB.
    static func filesProblem(sizes: [Int], arabic: Bool) -> String? {
        if sizes.count > maxFiles { return arabic ? "اختر حتى 20 ملفًا في الدفعة الواحدة" : "Choose up to 20 files at a time" }
        if sizes.contains(where: { $0 > maxFileBytes }) { return arabic ? "الحد الأقصى للمرفق 8 ميجابايت" : "A file can be 8 MB at most" }
        return nil
    }
}
