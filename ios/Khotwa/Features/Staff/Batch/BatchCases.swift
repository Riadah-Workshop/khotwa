import Foundation

/// «التسجيل الجماعي»: one case, written once, saved for many students (one record each).
/// The website's lib/batch-late.ts, app/batch-late.tsx and the `case-batch` operation of app/api/data/route.ts are the source.
enum BatchCases {
    /// Students in one go (the server refuses more).
    static let studentsMax = 200

    /// Every kind but incidents, which are written one student at a time.
    static var types: [String] {
        CaseKinds.types.filter { $0 != CaseKinds.incident }
    }

    /// The action written in the box by default for a group (plural wording, as on the website).
    static func defaultAction(_ type: String) -> String {
        switch type {
        case CaseKinds.morningLate: return "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم"
        case CaseKinds.lessonLate: return "تسجيل التأخر والسماح للطلاب بدخول الحصة"
        case CaseKinds.earlyLeave: return "اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور"
        default: return ""
        }
    }

    /// Students for the list: active ones of the chosen grade and class whose name has what was typed, grade, then class, then name (Arabic order).
    static func visible(_ students: [StaffStudent], grade: String, classroom: String, query: String) -> [StaffStudent] {
        let words: String = query.trimmed
        let found: [StaffStudent] = students.filter { student in
            if (student.active ?? 1) == 0 { return false }
            if !grade.isEmpty && student.grade != grade { return false }
            if !classroom.isEmpty && student.classroom != classroom { return false }
            return words.isEmpty || student.name.contains(words)
        }
        return found.enumerated().sorted { first, second in
            let byGrade: ComparisonResult = arabicOrder(first.element.grade, second.element.grade)
            if byGrade != .orderedSame { return byGrade == .orderedAscending }
            let byClass: ComparisonResult = arabicOrder(first.element.classroom, second.element.classroom)
            if byClass != .orderedSame { return byClass == .orderedAscending }
            let byName: ComparisonResult = arabicOrder(first.element.name, second.element.name)
            if byName != .orderedSame { return byName == .orderedAscending }
            return first.offset < second.offset
        }.map { $0.element }
    }

    /// Arabic dictionary order, as JavaScript's `localeCompare(…, 'ar')`.
    static func arabicOrder(_ a: String, _ b: String) -> ComparisonResult {
        a.compare(b, options: [], range: nil, locale: Locale(identifier: "ar"))
    }

    /// Students who already have a morning-late case on that day (that kind is written once a day; the server skips them anyway).
    /// Other kinds can repeat, so nobody is marked for them.
    static func alreadyLate(_ cases: [StaffCase], type: String, day: String) -> Set<String> {
        guard type == CaseKinds.morningLate else { return [] }
        var out = Set<String>()
        for saved in cases where !saved.isDeleted && saved.type == CaseKinds.morningLate && DateText.riyadhDay(fromISO: saved.occurredAt ?? "") == day {
            out.insert(saved.studentId)
        }
        return out
    }

    /// «Select the shown students who are not recorded yet»: they are added after the ones already chosen, never past the limit.
    static func adding(_ ids: [String], shown: [StaffStudent], already: Set<String>, limit: Int = studentsMax) -> [String] {
        var out: [String] = ids
        var seen = Set<String>(ids)
        for student in shown where !already.contains(student.id) && !seen.contains(student.id) {
            seen.insert(student.id)
            out.append(student.id)
        }
        return Array(out.prefix(limit))
    }

    /// One tap on a student: chosen ones are dropped; a new one is added unless he is already recorded or the limit is reached.
    static func toggled(_ ids: [String], _ id: String, already: Set<String>, limit: Int = studentsMax) -> [String] {
        if ids.contains(id) { return ids.filter { $0 != id } }
        if already.contains(id) || ids.count >= limit { return ids }
        return ids + [id]
    }

    /// Can this student be ticked now?
    static func canPick(_ ids: [String], _ id: String, already: Set<String>, limit: Int = studentsMax) -> Bool {
        ids.contains(id) || (!already.contains(id) && ids.count < limit)
    }

    /// «N students recorded» and, when some were left out, how many.
    static func resultLine(saved: Int, skipped: Int, _ lang: LanguageStore) -> String {
        let noun: String = lang.t("طالب", saved == 1 ? "student" : "students")
        var text: String = lang.t("تم تسجيل", "Recorded") + ": " + String(saved) + " " + noun
        if skipped > 0 {
            text += " • " + lang.t("تم تجاوز الطلاب المسجلين مسبقًا", "Previously recorded students skipped") + ": " + String(skipped)
        }
        return text
    }

    /// The list to share after saving: the kind, the day and one line per student.
    static func listText(type: String, day: String, students: [StaffStudent], _ lang: LanguageStore) -> String {
        var lines: [String] = [CaseKinds.typeName(type, lang) + " — " + day]
        for (index, student) in students.enumerated() {
            lines.append(String(index + 1) + ". " + student.name + " — " + student.grade + " / " + student.classroom)
        }
        return lines.joined(separator: "\n")
    }
}

/// The group being written: the shared case (kind, time, answers, details, action, follow-up), the students, and the request's own id.
struct BatchCaseDraft: Equatable {
    var shared: CaseDraft
    var studentIds: [String] = []
    /// One id for one attempt: the server derives each record's id from it, so sending the same request again never records anyone twice.
    /// It changes only after a save worked.
    var requestId: String

    static func new(type: String = CaseKinds.morningLate, schoolStart: String = CaseKinds.defaultSchoolStart, now: Date = Date(), requestId: String = BatchCaseDraft.makeRequestID()) -> BatchCaseDraft {
        var shared = CaseDraft.new(type: type, schoolStart: schoolStart, now: now)
        shared.action = BatchCases.defaultAction(type)
        return BatchCaseDraft(shared: shared, studentIds: [], requestId: requestId)
    }

    static func makeRequestID() -> String { UUID().uuidString.lowercased() }

    var type: String { shared.type }

    /// Another kind: its boxes start empty (times of day «now»), the action is the group wording, and the students are cleared, as on the website.
    mutating func start(type newType: String, schoolStart: String = CaseKinds.defaultSchoolStart, now: Date = Date()) {
        guard newType != shared.type else { return }
        shared.start(type: newType, schoolStart: schoolStart, guardian: "", now: now)
        shared.action = BatchCases.defaultAction(newType)
        studentIds = []
    }

    /// Another day or time: the students are cleared (who is already recorded depends on the day).
    mutating func move(to date: Date) {
        guard date != shared.occurredAt else { return }
        shared.occurredAt = date
        studentIds = []
    }

    /// A save worked: the next group starts with no students and a new request id.
    mutating func finish() {
        studentIds = []
        requestId = BatchCaseDraft.makeRequestID()
    }

    /// The day of the chosen time, in Riyadh.
    var day: String { DateText.day(shared.occurredAt) }

    /// What is missing, in words, or nil when the group can be reviewed.
    func problem(_ lang: LanguageStore, now: Date = Date()) -> String? {
        if studentIds.isEmpty { return lang.t("حدد الطلاب أولًا", "Select students first") }
        if shared.occurredAt.timeIntervalSince(now) > 300 { return lang.t("تاريخ الحالة لا يمكن أن يكون في المستقبل", "The case cannot be dated in the future") }
        if let message = CaseKinds.problem(shared.type, shared.extra, lang) { return message }
        if shared.detailsText.isEmpty { return lang.t("اكتب تفاصيل الحالة", "Write the details of the case") }
        if shared.actionText.isEmpty { return lang.t("اكتب الإجراء المتخذ", "Write the action taken") }
        return nil
    }

    var payload: BatchCasePayload {
        BatchCasePayload(
            requestId: requestId,
            studentIds: studentIds,
            type: shared.type,
            occurredAt: DateText.iso(shared.occurredAt),
            extra: CaseKinds.cleaned(shared.type, shared.extra),
            details: CaseKinds.detailsFromFields(shared.type) ? "" : shared.details.trimmed,
            action: shared.actionText,
            followStatus: shared.followStatus
        )
    }
}

/// The body of `POST /api/data {op:"case-batch"}`. For kinds whose details come from their boxes `details` is empty and the server writes the summary.
struct BatchCasePayload: Encodable, Equatable {
    let requestId: String
    let studentIds: [String]
    let type: String
    let occurredAt: String
    let extra: [String: String]
    let details: String
    let action: String
    let followStatus: String
}

/// What a group save brought back: the records written, how many students were left out and who.
struct BatchOutcome: Equatable {
    let saved: [StaffCase]
    let skipped: Int
    let skippedNames: [String]
}
