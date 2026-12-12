import Foundation

/// Student Affairs in the app: today's attendance, the student finder, and cases (record, edit, follow up, notify the parent).
@MainActor
final class StaffStore: RemoteStore {
    @Published var data: StaffData? {
        didSet { if let value = data { index(value) } }
    }
    private(set) var attendanceByStudent: [String: [StaffAttendance]] = [:]
    /// The server's totals per student and status (only when the data came as a window).
    private(set) var attendanceTotals: [String: [String: Int]] = [:]
    private(set) var casesByStudent: [String: [StaffCase]] = [:]
    private(set) var contactsByCase: [String: [StaffContact]] = [:]
    private(set) var studentsByID: [String: StaffStudent] = [:]
    /// Every case that is not deleted, newest first.
    private(set) var allCases: [StaffCase] = []
    /// A case is being saved, or a follow-up or notice is being recorded: buttons wait.
    @Published var saving = false
    /// Goes up every time fresh data arrives, so a screen that keeps a draft can tell when to look at the data again.
    @Published private(set) var dataVersion = 0

    /// The server sends the day-by-day tables for this many days (today included), plus every older day on which a student was absent, and
    /// each student's totals. The whole school's history is never downloaded: it grows all year.
    static let windowDays = 21

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffData.self, "/api/data?days=\(StaffStore.windowDays)") }) { data = value }
    }

    /// How many marks of this status a student has ever had: the server's totals when it sent a window, otherwise a count of the rows.
    func attendanceTotal(_ studentID: String, _ status: String, rows: [StaffAttendance]) -> Int {
        if let totals = attendanceTotals[studentID] { return totals[status] ?? 0 }
        return StaffFigures.count(rows, status)
    }

    private func index(_ value: StaffData) {
        var attendance: [String: [StaffAttendance]] = [:]
        for row in value.attendance { attendance[row.studentId, default: []].append(row) }
        var cases: [String: [StaffCase]] = [:]
        for row in value.cases where (row.deletedAt ?? "").isEmpty { cases[row.studentId, default: []].append(row) }
        attendanceByStudent = attendance.mapValues { $0.sorted { $0.date > $1.date } }
        var totals: [String: [String: Int]] = [:]
        for row in value.attendanceCounts ?? [] { totals[row.studentId, default: [:]][row.status] = row.count }
        attendanceTotals = totals
        casesByStudent = cases.mapValues { $0.sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") } }
        var contacts: [String: [StaffContact]] = [:]
        for row in value.contacts ?? [] { contacts[row.caseId, default: []].append(row) }
        contactsByCase = contacts.mapValues { $0.sorted { ($0.createdAt ?? "") > ($1.createdAt ?? "") } }
        studentsByID = Dictionary(value.students.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        allCases = value.cases.filter { !$0.isDeleted }.sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") }
        dataVersion += 1
    }

    // MARK: Attendance

    var deputyName: String { data?.settings?["deputy"] ?? "" }

    func attendanceRecord(_ rowID: String) -> StaffAttendance? {
        data?.attendance.first(where: { $0.rowID == rowID })
    }

    func noticeStatus(_ record: StaffAttendance) -> String {
        AttendanceLogic.notice(for: record, events: data?.absenceEvents ?? []).status
    }

    /// Approves a class's round (or saves a change to an approved one). The server refuses a stale revision with a message; the data is reloaded either way so the screen shows what is really saved.
    func saveRound(_ body: RoundPayload) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "attendance", data: body)
        let answer = await run(asAction: true, { try await api.post(RoundSaved.self, "/api/data", body: request) })
        await reload()
        return answer != nil
    }

    /// «Update the class lists»: today's rounds follow the students' current classes (the website's roster sync).
    func syncRoster() async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "attendance-roster-sync", data: NoPayload())
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        await reload()
        return answer != nil
    }

    /// An absent student who came late: the same round is corrected, quoting the revision it has now.
    func markLate(_ record: StaffAttendance) async -> Bool {
        guard !saving else { return false }
        guard let roundID = record.roundId, let round = data?.attendanceRounds?.first(where: { $0.id == roundID }) else {
            actionError = lang.t("الحصر غير موجود. حدّث القائمة ثم حاول مجددًا.", "The round was not found. Refresh the list and try again.")
            return false
        }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "attendance-late", data: LatePayload(roundId: roundID, studentId: record.studentId, revision: round.revision))
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        await reload()
        return answer != nil
    }

    /// A student's barcode card: marks that student present (or late, if the round had them absent) and nobody else.
    func scan(date: String, code: String) async -> ScanAnswer? {
        guard !saving else { return nil }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "attendance-scan", data: ScanPayload(date: date, code: code.trimmed))
        let answer = await run(asAction: true, { try await api.post(ScanAnswer.self, "/api/data", body: request) })
        await reload()
        return answer
    }

    /// Writes down that the parent was told about an absence: `opened` when WhatsApp is opened, `sent` once the person confirms.
    func absenceNotice(_ record: StaffAttendance, status: String, message: String) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "attendance-notification", data: AbsenceNoticePayload(attendanceId: record.rowID, status: status, message: message.trimmed))
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        await reload()
        return answer != nil
    }

    /// The follow-up of a student with repeated absences: its status, the contact state and the notes.
    /// `kind` is `opened` when WhatsApp was opened (the server then only moves the contact state), `sent` once the person confirmed, otherwise `update`.
    func absenceFollow(_ studentID: String, status: String, contact: String, notes: String, kind: String) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let body = AbsenceFollowPayload(studentId: studentID, status: status, contactStatus: contact, notes: notes.trimmed, kind: kind)
        let request = OpBody(op: "absence-follow", data: body)
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        await reload()
        return answer != nil
    }

    func absenceFollow(of studentID: String) -> StaffAbsenceFollow? {
        data?.absenceFollowups?.first(where: { $0.studentId == studentID })
    }

    // MARK: Student directory

    /// Adds a student, or saves the changes of one (a draft with an id). After a change the class lists of the attendance rounds are brought up to date,
    /// as the website does. If that second step fails the answer is false and the form stays open: saving again repeats it (the student is already saved).
    func saveStudent(_ draft: StudentDraft) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "student", data: draft.payload)
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        guard answer != nil else { return false }
        var synced = true
        if draft.id != nil {
            let sync = OpBody(op: "attendance-roster-sync", data: NoPayload())
            synced = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: sync) }) != nil
        }
        await reload()
        return synced
    }

    /// Archives a student (keeping every record) or brings him back to the active list.
    func setArchived(_ studentID: String, archived: Bool) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "archive", data: ArchivePayload(id: studentID, active: !archived))
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/data", body: request) })
        await reload()
        return answer != nil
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
        if let value = await run(asAction: false, { try await api.get(StaffData.self, "/api/data?days=\(StaffStore.windowDays)") }) { data = value }
        loadError = nil
    }

    var activeStudents: [StaffStudent] {
        (data?.students ?? []).filter { ($0.active ?? 1) != 0 }
    }

    /// Students for the finder: every word typed must be in the name, the grade or the class. Archived students only when asked for.
    func search(_ text: String, includeArchived: Bool = false) -> [StaffStudent] {
        let words = text.trimmed.split(separator: " ").map(String.init)
        let all = includeArchived ? (data?.students ?? []) : activeStudents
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
