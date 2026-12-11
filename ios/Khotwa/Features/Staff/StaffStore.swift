import Foundation

/// Student Affairs in the app: today's attendance, the student finder, and cases (record, edit, follow up, notify the parent).
@MainActor
final class StaffStore: RemoteStore {
    @Published var data: StaffData? {
        didSet { if let value = data { index(value) } }
    }
    private(set) var attendanceByStudent: [String: [StaffAttendance]] = [:]
    private(set) var casesByStudent: [String: [StaffCase]] = [:]
    private(set) var contactsByCase: [String: [StaffContact]] = [:]
    private(set) var studentsByID: [String: StaffStudent] = [:]
    /// Every case that is not deleted, newest first.
    private(set) var allCases: [StaffCase] = []
    /// A case is being saved, or a follow-up or notice is being recorded: buttons wait.
    @Published var saving = false

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffData.self, "/api/data") }) { data = value }
    }

    private func index(_ value: StaffData) {
        var attendance: [String: [StaffAttendance]] = [:]
        for row in value.attendance { attendance[row.studentId, default: []].append(row) }
        var cases: [String: [StaffCase]] = [:]
        for row in value.cases where (row.deletedAt ?? "").isEmpty { cases[row.studentId, default: []].append(row) }
        attendanceByStudent = attendance.mapValues { $0.sorted { $0.date > $1.date } }
        casesByStudent = cases.mapValues { $0.sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") } }
        var contacts: [String: [StaffContact]] = [:]
        for row in value.contacts ?? [] { contacts[row.caseId, default: []].append(row) }
        contactsByCase = contacts.mapValues { $0.sorted { ($0.createdAt ?? "") > ($1.createdAt ?? "") } }
        studentsByID = Dictionary(value.students.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        allCases = value.cases.filter { !$0.isDeleted }.sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") }
    }

    // MARK: Cases

    var schoolName: String { data?.settings?["school"] ?? "" }
    var schoolStart: String {
        let value = data?.settings?["schoolStartTime"] ?? ""
        return CaseKinds.isTime(value) ? value : CaseKinds.defaultSchoolStart
    }

    func savedCase(_ id: String) -> StaffCase? {
        allCases.first(where: { $0.id == id })
    }

    var followUpCount: Int { allCases.filter { $0.followStatus == "open" }.count }

    /// A case counts as notified once a message was confirmed as sent (opening WhatsApp alone does not).
    func isNotified(_ caseID: String) -> Bool {
        (contactsByCase[caseID] ?? []).contains(where: { $0.status == "sent" })
    }

    /// Saves a new case or an edit; returns the case id when it worked (the data is reloaded so every screen shows it).
    func save(_ draft: CaseDraft) async -> String? {
        guard !saving else { return nil }
        saving = true
        defer { saving = false }
        let op = draft.isEditing ? "case-edit" : "case"
        let body = OpBody(op: op, data: draft.payload)
        guard let answer = await run(asAction: true, { try await api.post(CaseSaved.self, "/api/data", body: body) }), let id = answer.id else { return nil }
        await reload()
        return id
    }

    /// «Record the result»: closes the follow-up (`done`) or keeps it going (`open`) with the written result.
    func follow(_ caseID: String, status: String, outcome: String) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let body = OpBody(op: "follow", data: FollowPayload(id: caseID, status: status, outcome: outcome.trimmed))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/data", body: body) }) != nil else { return false }
        await reload()
        return true
    }

    /// Writes down a parent notice: `opened` when WhatsApp is opened with the text, `sent` once the person confirms it was sent.
    func contact(_ caseID: String, status: String, message: String) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let body = OpBody(op: "contact", data: ContactPayload(caseId: caseID, status: status, message: message.trimmed))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/data", body: body) }) != nil else { return false }
        await reload()
        return true
    }

    /// A reload after a change: quiet (no spinner), and a failure keeps what is on screen.
    func reload() async {
        if let value = await run(asAction: false, { try await api.get(StaffData.self, "/api/data") }) { data = value }
        loadError = nil
    }

    var activeStudents: [StaffStudent] {
        (data?.students ?? []).filter { ($0.active ?? 1) != 0 }
    }

    /// Students for the finder: every word typed must be in the name, the grade or the class.
    func search(_ text: String) -> [StaffStudent] {
        let words = text.trimmed.split(separator: " ").map(String.init)
        let all = activeStudents
        guard !words.isEmpty else { return all }
        return all.filter { student in
            let haystack = student.name + " " + student.grade + " " + student.classroom
            return words.allSatisfy { haystack.localizedStandardContains($0) }
        }
    }

    /// Today's marks, one per student at most (a student is in one class round per day).
    func todayMarks(_ day: String = DateText.today()) -> [StaffAttendance] {
        (data?.attendance ?? []).filter { $0.date.hasPrefix(day) }
    }

    func student(_ id: String) -> StaffStudent? {
        studentsByID[id]
    }
}

enum StaffFigures {
    static func count(_ marks: [StaffAttendance], _ status: String) -> Int {
        marks.filter { $0.status == status }.count
    }

    /// The number as wa.me wants it («9665…»): the website's rule. Nil when it is not 9 to 15 digits.
    static func whatsappNumber(_ phone: String?) -> String? {
        var digits = (phone ?? "").filter { $0.isASCII && $0.isNumber }
        if digits.hasPrefix("00") { digits.removeFirst(2) }
        if digits.hasPrefix("05") && digits.count == 10 { digits = "966" + String(digits.dropFirst()) }
        if digits.hasPrefix("5") && digits.count == 9 { digits = "966" + digits }
        return (9...15).contains(digits.count) ? digits : nil
    }

    /// Digits of a mobile number for a tel: link; empty when there is nothing dialable.
    static func dialable(_ phone: String?) -> String {
        let digits = (phone ?? "").filter { $0.isNumber || $0 == "+" }
        return digits.count >= 7 ? digits : ""
    }
}
