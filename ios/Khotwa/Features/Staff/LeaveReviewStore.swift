import Foundation

/// The body of an answer to a leave request: the website's route reads these keys at the top level (not inside `data`).
struct LeaveDecisionBody: Encodable, Equatable {
    let op: String
    let id: String
    let decision: String
    let note: String
}

/// Leave requests, the school's side: the list by status (waiting first), and the answer to one (approve or decline, with a note for the parent).
@MainActor
final class LeaveReviewStore: RemoteStore {
    static let statuses = ["pending", "approved", "declined", "cancelled", "all"]
    /// The website's limit for the note to the parent.
    static let noteLimit = 300

    @Published private(set) var list: StaffLeaveList?
    @Published private(set) var filter = "pending"
    /// How many requests wait for an answer (the number on the menu).
    @Published private(set) var pending = 0
    /// The request being answered right now.
    @Published private(set) var busy: String?
    /// What happened to the last answer, for the green or amber line above the list.
    @Published var notice: String?

    func select(_ status: String) async {
        guard LeaveReviewStore.statuses.contains(status), status != filter else { return }
        filter = status
        list = nil
        await load()
    }

    func load() async {
        loading = true
        loadError = nil
        let wanted = filter
        defer { loading = false }
        let found = await run { try await api.get(StaffLeaveList.self, "/api/leave", query: [URLQueryItem(name: "status", value: wanted)]) }
        guard let value = found, wanted == filter else { return }
        list = value
        pending = value.counts.pending
    }

    /// Only the number, quietly: a failure leaves the old number and shows nothing.
    func loadCount() async {
        let found = try? await api.get(StaffLeavePending.self, "/api/leave", query: [URLQueryItem(name: "count", value: "1")])
        if let value = found { pending = value.pending }
    }

    /// Answers one request. The list is loaded again either way, as the website does, so it shows what the server really holds.
    func decide(_ id: String, decision: String, note: String) async -> Bool {
        guard busy == nil, decision == "approved" || decision == "declined" else { return false }
        busy = id
        notice = nil
        defer { busy = nil }
        let body = LeaveDecisionBody(op: "decide", id: id, decision: decision, note: note.trimmed)
        let answer = await run(asAction: true, { try await api.post(StaffLeaveDecided.self, "/api/leave", body: body) })
        if let answer = answer {
            if answer.notified == false {
                notice = lang.t("حُفظ القرار، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.", "The answer is saved, but the notification to the parent could not be sent. Contact the parent directly.")
            } else if decision == "approved" {
                notice = lang.t("تمت الموافقة وأُرسل إشعار لولي الأمر.", "Approved. The parent was notified.")
            } else {
                notice = lang.t("تم الرفض وأُرسل إشعار لولي الأمر.", "Declined. The parent was notified.")
            }
        }
        await load()
        return answer != nil
    }
}
