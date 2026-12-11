import Foundation

/// «القبول والنقل»: the website's lib/student-movements.ts and app/student-movements.tsx are the source.
/// A request to admit a new student, or to move a student to or from another school, with a follow-up checklist.
enum Movements {
    static let kinds = ["admission", "incoming", "outgoing"]
    static let statuses = ["new", "progress", "completed", "cancelled"]
    static let checks = ["documents", "official", "file", "family"]
    static let nameMin = 2
    static let nameMax = 150
    static let gradeMax = 50
    static let schoolMax = 200
    static let responsibleMax = 150
    static let notesMax = 3000
    /// Students offered in the «link a student» list.
    static let matchesMax = 40
    static let firstDay = "2020-01-01"
    static let lastDay = "2100-12-31"

    static func kindName(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "admission": return lang.t("قبول طالب جديد", "New admission")
        case "incoming": return lang.t("نقل إلى المدرسة", "Transfer in")
        case "outgoing": return lang.t("نقل من المدرسة", "Transfer out")
        default: return kind
        }
    }

    static func statusName(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "new": return lang.t("جديد", "New")
        case "progress": return lang.t("قيد الإجراء", "In progress")
        case "completed": return lang.t("مكتمل", "Completed")
        case "cancelled": return lang.t("ملغى", "Cancelled")
        default: return status
        }
    }

    static func checkName(_ check: String, _ lang: LanguageStore) -> String {
        switch check {
        case "documents": return lang.t("مراجعة المستندات المطلوبة", "Review required documents")
        case "official": return lang.t("التحقق من إتمام الإجراء الرسمي", "Verify official processing")
        case "file": return lang.t("استلام / تسليم ملف الطالب", "Receive / hand over student file")
        case "family": return lang.t("إبلاغ ولي الأمر بالنتيجة", "Inform the parent of the outcome")
        default: return check
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "new": return .blue
        case "progress": return .amber
        case "completed": return .green
        default: return .slate
        }
    }

    /// The label of the «other school» field depends on the direction of the move.
    static func schoolLabel(_ kind: String, _ lang: LanguageStore) -> String {
        kind == "incoming" ? lang.t("المدرسة المنقول منها", "Previous school") : lang.t("المدرسة المنقول إليها", "Destination school")
    }

    // MARK: The list

    /// The requests of one kind and status whose name, grade, class or school holds the typed words. `""` means all.
    static func filtered(_ rows: [StaffMovement], kind: String, status: String, query: String) -> [StaffMovement] {
        let words = query.trimmed
        return rows.filter { row in
            if !kind.isEmpty && row.kind != kind { return false }
            if !status.isEmpty && row.status != status { return false }
            if words.isEmpty { return true }
            let text = [row.name, row.grade, row.classroom, row.school].joined(separator: " ")
            return text.contains(words)
        }
    }

    static func count(_ rows: [StaffMovement], status: String) -> Int {
        rows.filter { $0.status == status }.count
    }

    /// The directory students offered for linking: name, grade and class hold the typed words; the first 40.
    static func matches(_ students: [StaffStudent], words: String) -> [StaffStudent] {
        let typed = words.trimmed
        var found: [StaffStudent] = []
        for student in students {
            var text: String = student.name + " "
            text += student.grade + " " + student.classroom
            if typed.isEmpty || text.contains(typed) { found.append(student) }
            if found.count == matchesMax { break }
        }
        return found
    }

    // MARK: The rules

    /// `YYYY-MM-DD`, a real day between 2020 and 2100 (the website's `schoolDate`).
    static func validDay(_ text: String) -> Bool {
        guard text.count == 10, text >= firstDay, text <= lastDay else { return false }
        let parts = text.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2 else { return false }
        guard text.allSatisfy({ $0 == "-" || ($0.isASCII && $0.isNumber) }) else { return false }
        guard let date = DateText.date(fromDay: text) else { return false }
        return DateText.day(date) == text
    }

    /// What is wrong with the request, in the language of the app, before anything is sent; nil when it can be saved.
    /// The server checks the same rules and stays the judge.
    static func problem(_ draft: MovementDraft, arabic: Bool) -> String? {
        let name = draft.name.trimmed
        if name.count < nameMin || name.count > nameMax {
            return arabic ? "راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق." : "Check the student name, the other school, the date and the checklist."
        }
        if !validDay(draft.date) { return arabic ? "راجع التاريخ" : "Check the date" }
        if draft.kind != "admission" && draft.school.trimmed.isEmpty { return arabic ? "حدد المدرسة الأخرى" : "Name the other school" }
        if draft.kind == "outgoing" && draft.studentId.isEmpty { return arabic ? "اختر الطالب من دليل خطوة" : "Select the student from the Khotwa directory" }
        if draft.status == "completed" && checks.contains(where: { !draft.checks.contains($0) }) {
            return arabic ? "أكمل قائمة التحقق قبل إغلاق الطلب" : "Complete the checklist before closing the request"
        }
        if draft.grade.trimmed.count > gradeMax || draft.classroom.trimmed.count > gradeMax || draft.school.trimmed.count > schoolMax || draft.responsible.trimmed.count > responsibleMax || draft.notes.trimmed.count > notesMax {
            return arabic ? "راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق." : "Check the student name, the other school, the date and the checklist."
        }
        return nil
    }

    // MARK: Sharing

    /// The list as plain text to share (the website prints the same columns).
    static func report(_ list: [StaffMovement], school: String, today: String, _ lang: LanguageStore) -> String {
        var lines: [String] = []
        if !school.trimmed.isEmpty { lines.append(school.trimmed) }
        lines.append(lang.t("سجل القبول والنقل", "Admissions and transfers"))
        var count: String = today + " · " + String(list.count)
        count += " " + lang.t("طلب", "requests")
        lines.append(count)
        for row in list {
            lines.append("")
            let place: String = (row.grade + " " + row.classroom).trimmed
            lines.append(row.name + " — " + place)
            var facts: String = kindName(row.kind, lang) + " · " + row.date
            facts += " · " + statusName(row.status, lang)
            lines.append(facts)
            if !row.school.isEmpty { lines.append(row.school) }
            if !row.responsible.isEmpty { lines.append(row.responsible) }
            if !row.notes.isEmpty { lines.append(row.notes) }
            if list.count == 1 {
                for check in checks { lines.append((row.checks.contains(check) ? "✓ " : "□ ") + checkName(check, lang)) }
            }
        }
        lines.append("")
        lines.append(lang.t("سجل متابعة داخلي — لا يُعد موافقة نقل رسمية.", "Internal tracking record — not an official transfer approval."))
        return lines.joined(separator: "\n")
    }
}

/// A request being written or changed. The saved row is sent whole, with the revision it was read at.
struct MovementDraft: Equatable, Identifiable {
    var id: String
    var revision: Int
    var studentId: String
    var name: String
    var grade: String
    var classroom: String
    var kind: String
    var date: String
    var school: String
    var responsible: String
    var status: String
    var checks: [String]
    var notes: String

    /// A new request: new status, today (Riyadh), the agent as the responsible person.
    static func new(kind: String, responsible: String, today: String) -> MovementDraft {
        MovementDraft(id: UUID().uuidString.lowercased(), revision: 0, studentId: "", name: "", grade: "", classroom: "", kind: kind, date: today, school: "", responsible: responsible, status: "new", checks: [], notes: "")
    }

    init(id: String, revision: Int, studentId: String, name: String, grade: String, classroom: String, kind: String, date: String, school: String, responsible: String, status: String, checks: [String], notes: String) {
        self.id = id
        self.revision = revision
        self.studentId = studentId
        self.name = name
        self.grade = grade
        self.classroom = classroom
        self.kind = kind
        self.date = date
        self.school = school
        self.responsible = responsible
        self.status = status
        self.checks = checks
        self.notes = notes
    }

    init(row: StaffMovement) {
        self.init(id: row.id, revision: row.revision, studentId: row.studentId, name: row.name, grade: row.grade, classroom: row.classroom, kind: row.kind, date: row.date, school: row.school, responsible: row.responsible, status: row.status, checks: row.checks, notes: row.notes)
    }

    /// What is sent: the text fields trimmed, the checks in the website's order.
    var row: StaffMovement {
        let done: [String] = Movements.checks.filter { checks.contains($0) }
        return StaffMovement(id: id, revision: revision, studentId: studentId, name: name.trimmed, grade: grade.trimmed, classroom: classroom.trimmed, kind: kind, date: date, school: school.trimmed, responsible: responsible.trimmed, status: status, checks: done, notes: notes.trimmed)
    }

    /// Links a directory student (name, grade and class come from the directory) or clears the link.
    mutating func link(_ student: StaffStudent?) {
        if let student = student {
            studentId = student.id
            name = student.name
            grade = student.grade
            classroom = student.classroom
        } else {
            studentId = ""
            name = ""
            grade = ""
            classroom = ""
        }
    }

    mutating func toggle(check: String) {
        if checks.contains(check) { checks.removeAll { $0 == check } } else { checks.append(check) }
    }
}
