import Foundation

/// «إشعار لأولياء الأمور»: send a notice to the parents of the chosen students, and see what the school sent (read or not, withdraw).
@MainActor
final class NoticeStore: RemoteStore {
    @Published private(set) var sent: [StaffSentNotice]?
    /// The answer to the last send: how many went, who has no app account, who was skipped.
    @Published private(set) var result: StaffNoticeSent?
    @Published private(set) var sending = false
    /// The notice whose full text is open, and that text.
    @Published private(set) var openedID: String?
    @Published private(set) var openedBody = ""
    /// The notice being withdrawn right now.
    @Published private(set) var withdrawing: String?
    /// The sent list could not be read (shown under the list, the form stays usable).
    @Published private(set) var sentError: String?

    func loadSent() async {
        sentError = nil
        loadError = nil
        let found = await run(asAction: false, { try await api.get(StaffSentList.self, "/api/inbox", query: [URLQueryItem(name: "sent", value: "student")]) })
        if let value = found {
            sent = value.items
        } else if sent == nil {
            sentError = loadError ?? lang.t("تعذر تحميل الإشعارات المرسلة", "Could not load the sent notices")
        }
    }

    func clearResult() { result = nil }

    /// Sends one notice to the parents of `studentIDs`. True when the server took it (even if some students were skipped).
    func send(studentIDs: [String], category: String, priority: String, title: String, body: String) async -> Bool {
        guard !sending, !studentIDs.isEmpty, studentIDs.count <= NoticeKinds.studentsMax else { return false }
        sending = true
        result = nil
        defer { sending = false }
        let payload = SendNoticePayload(studentIds: studentIDs, category: category, priority: priority, title: title.trimmed, body: body.trimmed)
        let answer = await run(asAction: true, { try await api.post(StaffNoticeSent.self, "/api/inbox", body: OpBody(op: "send-student", data: payload)) })
        guard let value = answer else { return false }
        result = value
        await loadSent()
        return value.sent > 0
    }

    /// Opens or closes the full text of one sent notice.
    func toggle(_ id: String) async {
        if openedID == id {
            openedID = nil
            return
        }
        let detail = await run(asAction: true, { try await api.get(InboxDetail.self, "/api/inbox", query: [URLQueryItem(name: "id", value: id)]) })
        if let value = detail {
            openedBody = value.item.body
            openedID = id
        } else {
            openedID = nil
        }
    }

    /// Takes one notice back from the parent's inbox.
    func withdraw(_ id: String) async -> Bool {
        guard withdrawing == nil else { return false }
        withdrawing = id
        defer { withdrawing = nil }
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/inbox", body: OpBody(op: "withdraw", data: WithdrawPayload(id: id))) })
        if answer != nil {
            if openedID == id { openedID = nil }
            await loadSent()
        }
        return answer != nil
    }
}
