import Foundation

/// Student Affairs' side of what families tell the school: parents' complaints, absence notices and notes. One holder, because the «More» menu shows
/// the three numbers together. The routes are the website's own (app/api/complaints, app/api/absence-notices, app/api/child-info).
@MainActor
final class CommunicationStore: RemoteStore {
    /// The website's limits for a reply or a private note.
    static let minText = 2
    static let maxText = 2000

    /// The numbers on the menu.
    @Published private(set) var waitingComplaints = 0
    @Published private(set) var unseenNotices = 0
    /// How many of `unseenNotices` are excuses for days already gone.
    @Published private(set) var unseenPastNotices = 0
    @Published private(set) var unseenNotes = 0
    var waiting: Int { waitingComplaints + unseenNotices + unseenNotes }

    // Complaints
    @Published private(set) var complaints: StaffComplaintList?
    @Published private(set) var complaintScope = "open"
    @Published private(set) var thread: StaffComplaintDetail?
    @Published private(set) var sending = false
    /// What happened to the last reply, for the line above the thread.
    @Published var notice: String?

    // Absence notices
    @Published private(set) var notices: StaffNoticeList?
    @Published private(set) var noticeMode = "today"
    @Published private(set) var marking = false

    // Parents' notes
    @Published private(set) var notes: StaffNoteList?
    @Published private(set) var noteScope = "new"

    private func countQuery() -> [URLQueryItem] { [URLQueryItem(name: "count", value: "1")] }

    /// Only the numbers, quietly: a failure leaves the old numbers and shows nothing.
    func refreshCounts() async {
        if let value = try? await api.get(StaffComplaintCount.self, "/api/complaints", query: countQuery()) { waitingComplaints = value.waiting }
        await refreshNoticeCounts()
        if let value = try? await api.get(StaffNoteCount.self, "/api/child-info", query: countQuery()) { unseenNotes = value.unseen }
    }

    /// The absence notices' numbers: `unseenNotices` is today's unread notices and the unread excuses for days gone together, `unseenPastNotices` the latter.
    func refreshNoticeCounts() async {
        if let value = try? await api.get(StaffNoticeCount.self, "/api/absence-notices", query: countQuery()) {
            unseenNotices = value.unseen
            unseenPastNotices = value.past ?? 0
        }
    }

    // MARK: Complaints

    func selectComplaintScope(_ scope: String) async {
        guard scope == "open" || scope == "all", scope != complaintScope else { return }
        complaintScope = scope
        complaints = nil
        await loadComplaints()
    }

    func loadComplaints() async {
        loading = true
        loadError = nil
        let wanted = complaintScope
        defer { loading = false }
        let found = await run { try await api.get(StaffComplaintList.self, "/api/complaints", query: [URLQueryItem(name: "scope", value: wanted)]) }
        guard let value = found, wanted == complaintScope else { return }
        complaints = value
        waitingComplaints = value.counts.waiting
    }

    /// The list again without the spinner, after something changed in a ticket.
    private func reloadComplaints() async {
        let wanted = complaintScope
        let found = try? await api.get(StaffComplaintList.self, "/api/complaints", query: [URLQueryItem(name: "scope", value: wanted)])
        guard let value = found, wanted == complaintScope else { return }
        complaints = value
        waitingComplaints = value.counts.waiting
    }

    /// Opens a ticket with all its messages (the school's private notes too). A ticket nobody on the school's side has read is marked read.
    func openComplaint(_ id: String) async {
        if thread?.complaint.id != id { thread = nil }
        let found = await run(asAction: true, { try await api.get(StaffComplaintDetail.self, "/api/complaints", query: [URLQueryItem(name: "id", value: id)]) })
        guard let value = found else { return }
        thread = value
        if value.complaint.unread {
            _ = try? await api.post(StaffComplaintDone.self, "/api/complaints", body: StaffComplaintSeen(id: id))
            await reloadComplaints()
        }
    }

    /// Answers the parent on the same ticket; `status` is what the ticket becomes (`investigating`, `answered` or `closed`).
    func reply(_ id: String, text: String, status: String) async -> Bool {
        guard !sending, ["investigating", "answered", "closed"].contains(status) else { return false }
        sending = true
        notice = nil
        defer { sending = false }
        let body = StaffComplaintReply(id: id, text: text.trimmed, status: status)
        guard let done = await run(asAction: true, { try await api.post(StaffComplaintDone.self, "/api/complaints", body: body) }) else { return false }
        if done.told == false {
            notice = lang.t("حُفظ الرد، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.", "The reply is saved, but the parent could not be notified. Contact him directly.")
        }
        await openComplaint(id)
        await reloadComplaints()
        return true
    }

    /// A private note on the ticket: the parent never sees it.
    func addNote(_ id: String, text: String) async -> Bool {
        guard !sending else { return false }
        sending = true
        notice = nil
        defer { sending = false }
        let body = StaffComplaintNote(id: id, text: text.trimmed)
        guard await run(asAction: true, { try await api.post(StaffComplaintDone.self, "/api/complaints", body: body) }) != nil else { return false }
        await openComplaint(id)
        return true
    }

    /// Starts the investigation, or closes the ticket, with no message.
    func setStatus(_ id: String, status: String) async -> Bool {
        guard !sending, status == "investigating" || status == "closed" else { return false }
        sending = true
        notice = nil
        defer { sending = false }
        let body = StaffComplaintSetStatus(id: id, status: status)
        guard let done = await run(asAction: true, { try await api.post(StaffComplaintDone.self, "/api/complaints", body: body) }) else { return false }
        if done.told == false {
            notice = lang.t("حُفظ التغيير، لكن تعذر إرسال الإشعار لولي الأمر.", "The change is saved, but the parent could not be notified.")
        }
        await openComplaint(id)
        await reloadComplaints()
        return true
    }

    // MARK: Absence notices

    func selectNoticeMode(_ mode: String) async {
        guard mode == "today" || mode == "past" || mode == "upcoming", mode != noticeMode else { return }
        noticeMode = mode
        notices = nil
        await loadNotices()
    }

    func loadNotices() async {
        loading = true
        loadError = nil
        let wanted = noticeMode
        defer { loading = false }
        let query = wanted == "today" ? [] : [URLQueryItem(name: "scope", value: wanted)]
        let found = await run { try await api.get(StaffNoticeList.self, "/api/absence-notices", query: query) }
        guard let value = found, wanted == noticeMode else { return }
        notices = value
        // The numbers on the chips and the menu come from the count route, so they agree whichever list is open.
        await refreshNoticeCounts()
    }

    /// «قرأتها»: the notices are marked read (one that is already read keeps its first reader).
    func markNoticesSeen(_ ids: [String]) async {
        guard !marking, !ids.isEmpty else { return }
        marking = true
        defer { marking = false }
        let body = StaffNoticesSeen(ids: Array(ids.prefix(100)))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/absence-notices", body: body) }) != nil else { return }
        await loadNotices()
    }

    /// A notice's attachment (a doctor's note, a ticket): the picture or PDF the parent sent.
    func attachment(for notice: StaffNotice) async -> ReceiptDoc? {
        let query = [URLQueryItem(name: "file", value: notice.id), URLQueryItem(name: "view", value: "1")]
        guard let (bytes, type) = await run(asAction: true, { try await api.download("/api/absence-notices", query: query) }) else { return nil }
        return ReceiptDoc(id: notice.id, data: bytes, type: type)
    }

    // MARK: Parents' notes

    func selectNoteScope(_ scope: String) async {
        guard scope == "new" || scope == "all", scope != noteScope else { return }
        noteScope = scope
        notes = nil
        await loadNotes()
    }

    func loadNotes() async {
        loading = true
        loadError = nil
        let wanted = noteScope
        defer { loading = false }
        let found = await run { try await api.get(StaffNoteList.self, "/api/child-info", query: [URLQueryItem(name: "scope", value: wanted)]) }
        guard let value = found, wanted == noteScope else { return }
        notes = value
        if wanted == "new" { unseenNotes = value.counts.unseen }
    }

    func markNotesSeen(_ ids: [String]) async {
        guard !marking, !ids.isEmpty else { return }
        marking = true
        defer { marking = false }
        let body = StaffNotesSeen(ids: Array(ids.prefix(100)))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/child-info", body: body) }) != nil else { return }
        await loadNotes()
        await refreshCounts()
    }
}

/// One student's family file: the emergency contacts and the notes the parents gave (the website's student file).
@MainActor
final class FamilyFileStore: RemoteStore {
    @Published private(set) var file: StaffFamilyFile?

    func load(_ studentId: String) async {
        loading = true
        loadError = nil
        defer { loading = false }
        let query = [URLQueryItem(name: "student", value: studentId)]
        if let value = await run({ try await api.get(StaffFamilyFile.self, "/api/child-info", query: query) }) { file = value }
    }
}
