import Foundation

/// What the parent's «المتابعة» tab holds beyond attendance, cases and leave: absence notices, trips and activities to approve, emergency contacts
/// and notes, and complaints. One call per list; every change reloads its own list. The website's routes decide what is allowed (the app only says
/// what is wrong early): app/api/parent/absence, activities, child-info and complaints.
@MainActor
final class FamilyStore: RemoteStore {
    @Published var absence: AbsenceNoticeList?
    @Published var activities: ActivityList?
    @Published var info: FamilyInfo?
    @Published var complaints: ComplaintList?
    /// The complaint that is open, with its conversation.
    @Published var thread: ComplaintDetail?
    @Published var sending = false

    /// Replies of the school waiting to be opened, for the badge.
    var unreadComplaints: Int { complaints?.complaints.filter { $0.unread }.count ?? 0 }
    /// Trips and activities that wait for the parent's answer, for the badge.
    var waitingActivities: Int { activities?.items.filter { $0.isOpen && $0.answer == "pending" }.count ?? 0 }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(AbsenceNoticeList.self, "/api/parent/absence") }) { absence = value }
        if loadError == nil, let value = await run({ try await api.get(ActivityList.self, "/api/parent/activities") }) { activities = value }
        if loadError == nil, let value = await run({ try await api.get(FamilyInfo.self, "/api/parent/child-info") }) { info = value }
        if loadError == nil, let value = await run({ try await api.get(ComplaintList.self, "/api/parent/complaints") }) { complaints = value }
    }

    private func reloadAbsence() async {
        if let value = await run(asAction: true, { try await api.get(AbsenceNoticeList.self, "/api/parent/absence") }) { absence = value }
    }

    private func reloadActivities() async {
        if let value = await run(asAction: true, { try await api.get(ActivityList.self, "/api/parent/activities") }) { activities = value }
    }

    private func reloadInfo() async {
        if let value = await run(asAction: true, { try await api.get(FamilyInfo.self, "/api/parent/child-info") }) { info = value }
    }

    private func reloadComplaints() async {
        if let value = await run(asAction: true, { try await api.get(ComplaintList.self, "/api/parent/complaints") }) { complaints = value }
    }

    /// The school's id for a child, or nil (with the error set) when the server did not give it.
    private func requireSchool(for child: Child) -> String? {
        guard let schoolId = child.schoolId, !schoolId.isEmpty else {
            actionError = lang.t("تعذر تحديد مدرسة الابن.", "The child's school could not be identified.")
            return nil
        }
        return schoolId
    }

    // MARK: Absence excuses

    /// Sends the school an absence excuse for a child, from one school day to another, with the report if there is one (one request, as on the website:
    /// the request and its file are saved together). Returns true when the school received it; it is then «under review».
    func tellAbsence(child: Child, from: String, to: String, kind: String, note: String, file: FormFile? = nil) async -> Bool {
        guard let schoolId = requireSchool(for: child) else { return false }
        sending = true
        defer { sending = false }
        if let file = file {
            let fields = ["op": "create", "schoolId": schoolId, "studentId": child.id, "from": from, "to": to, "kind": kind, "note": note]
            guard await run(asAction: true, { try await api.postForm(Done.self, "/api/parent/absence", fields: fields, file: file) }) != nil else { return false }
        } else {
            let body = AbsenceCreate(schoolId: schoolId, studentId: child.id, from: from, to: to, kind: kind, note: note)
            guard await run(asAction: true, { try await api.post(Done.self, "/api/parent/absence", body: body) }) != nil else { return false }
        }
        await reloadAbsence()
        return true
    }

    func cancelAbsence(_ notice: AbsenceNotice) async {
        sending = true
        defer { sending = false }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/absence", body: AbsenceCancel(id: notice.id)) })
        await reloadAbsence()
    }

    // MARK: Trips and activities

    /// Approves or declines (with the reason). Returns true when the school's list took the answer.
    func answer(_ item: ActivityItem, approve: Bool, declineKind: String, note: String) async -> Bool {
        sending = true
        defer { sending = false }
        let body = ActivityAnswer(answerId: item.answerId, answer: approve ? "approved" : "declined", declineKind: approve ? "" : declineKind, note: approve ? "" : note)
        let done = await run(asAction: true, { try await api.post(Done.self, "/api/parent/activities", body: body) }) != nil
        await reloadActivities()
        return done
    }

    // MARK: Emergency contacts and notes

    func addContact(child: Child, name: String, relation: String, relationText: String, phone: String) async -> Bool {
        guard let schoolId = requireSchool(for: child) else { return false }
        sending = true
        defer { sending = false }
        let body = ContactAdd(children: [FamilyChildRef(schoolId: schoolId, studentId: child.id)], name: name, relation: relation, relationText: relationText, phone: phone)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/parent/child-info", body: body) }) != nil else { return false }
        await reloadInfo()
        return true
    }

    func addNote(child: Child, category: String, text: String, share: Bool) async -> Bool {
        guard let schoolId = requireSchool(for: child) else { return false }
        sending = true
        defer { sending = false }
        let body = NoteAdd(children: [FamilyChildRef(schoolId: schoolId, studentId: child.id)], category: category, text: text, share: share)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/parent/child-info", body: body) }) != nil else { return false }
        await reloadInfo()
        return true
    }

    func remove(contact: FamilyContact) async {
        sending = true
        defer { sending = false }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/child-info", body: FamilyRemove(op: "contact_remove", id: contact.id)) })
        await reloadInfo()
    }

    func remove(note: FamilyNote) async {
        sending = true
        defer { sending = false }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/child-info", body: FamilyRemove(op: "note_remove", id: note.id)) })
        await reloadInfo()
    }

    // MARK: Complaints

    /// Opens a complaint. Returns its id when the school received it.
    func raise(child: Child, kind: String, details: String, eventDay: String, place: String, people: String) async -> String? {
        guard let schoolId = requireSchool(for: child) else { return nil }
        sending = true
        defer { sending = false }
        let body = ComplaintCreate(schoolId: schoolId, studentId: child.id, kind: kind, details: details, eventDay: eventDay, place: place, people: people)
        guard let made = await run(asAction: true, { try await api.post(ComplaintMade.self, "/api/parent/complaints", body: body) }) else { return nil }
        await reloadComplaints()
        return made.id ?? ""
    }

    /// Loads one complaint with its conversation, and marks the school's reply as read.
    func open(complaintId: String) async {
        let query = [URLQueryItem(name: "id", value: complaintId)]
        guard let value = await run(asAction: true, { try await api.get(ComplaintDetail.self, "/api/parent/complaints", query: query) }) else { return }
        thread = value
        if value.complaint.unread {
            _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/complaints", body: ComplaintAct(op: "read", id: complaintId)) })
            await reloadComplaints()
        }
    }

    /// Writes on his own complaint. Returns true when the school received it.
    func reply(complaintId: String, text: String) async -> Bool {
        sending = true
        defer { sending = false }
        guard await run(asAction: true, { try await api.post(Done.self, "/api/parent/complaints", body: ComplaintReply(id: complaintId, text: text)) }) != nil else { return false }
        await reloadComplaints()
        await open(complaintId: complaintId)
        return true
    }

    func closeComplaint(id: String) async {
        sending = true
        defer { sending = false }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/complaints", body: ComplaintAct(op: "close", id: id)) })
        await reloadComplaints()
        await open(complaintId: id)
    }
}
