import Foundation

/// The messages parents send through the school's contact form: the list, a message's history, the action taken, and replies by WhatsApp.
@MainActor
final class ParentMessagesStore: RemoteStore {
    @Published private(set) var list: ParentMessageList?
    @Published private(set) var events: [ParentMessageEvent] = []
    @Published private(set) var templates: [ReplyTemplate] = []
    @Published private(set) var saving = false
    @Published private(set) var status = "new"
    @Published private(set) var kind = ""

    /// New messages, for the number on the menu.
    @Published private(set) var waiting = 0

    /// The number of new messages only, quietly (`?count=1`: the website's own call for its badge).
    func refreshCount() async {
        if let value = try? await api.get(ParentMessageCount.self, "/api/messages", query: [URLQueryItem(name: "count", value: "1")]) { waiting = value.counts?["new"] ?? 0 }
    }

    private func query() -> [URLQueryItem] {
        [URLQueryItem(name: "status", value: status), URLQueryItem(name: "kind", value: kind)]
    }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentMessageList.self, "/api/messages", query: query()) }) {
            list = value
            if let new = value.counts?["new"] { waiting = new }
        }
    }

    func select(status newStatus: String) async {
        guard MessageRules.statuses.contains(newStatus) || newStatus.isEmpty, newStatus != status else { return }
        status = newStatus
        list = nil
        await load()
    }

    func select(kind newKind: String) async {
        guard newKind != kind else { return }
        kind = newKind
        list = nil
        await load()
    }

    /// A quiet reload after a change: the screen keeps what it shows if it fails.
    func reload() async {
        if let value = await run(asAction: false, { try await api.get(ParentMessageList.self, "/api/messages", query: query()) }) {
            list = value
            if let new = value.counts?["new"] { waiting = new }
        }
        loadError = nil
    }

    /// The replies saved on the website (the app only reads them).
    func loadTemplates() async {
        if let value = await run(asAction: false, { try await api.get(ReplyTemplateList.self, "/api/reply-templates") }) { templates = value.templates }
    }

    func loadEvents(_ id: String) async {
        events = []
        if let value = await run(asAction: false, { try await api.get(ParentMessageEvents.self, "/api/messages", query: [URLQueryItem(name: "events", value: id)]) }) { events = value.events }
    }

    /// Saves the status and the action taken. The server refuses a message a colleague changed meanwhile.
    func update(_ message: ParentMessage, status newStatus: String, notes: String) async -> Bool {
        guard !saving, MessageRules.statuses.contains(newStatus), notes.count <= MessageRules.notesMax else { return false }
        saving = true
        defer { saving = false }
        let body = ParentMessageUpdate(id: message.id, revision: message.revision, status: newStatus, notes: notes)
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/messages", body: body) })
        await reload()
        return answer != nil
    }

    /// Records a reply: «opened» when WhatsApp was opened with it, «sent» once the agent confirms it was sent.
    func record(_ message: ParentMessage, replyId: String, stage: String, text: String) async -> Bool {
        guard !saving, MessageRules.validPhone(message.phone), MessageRules.replyProblem(text, arabic: true) == nil else { return false }
        saving = true
        defer { saving = false }
        let body = ParentMessageReply(id: message.id, replyId: replyId, stage: stage, text: text.trimmed)
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/messages", body: body) })
        await loadEvents(message.id)
        await reload()
        return answer != nil
    }

    /// The picture a parent attached.
    func attachment(of message: ParentMessage) async -> ReceiptDoc? {
        guard let (bytes, type) = await run(asAction: true, { try await api.download("/api/messages", query: [URLQueryItem(name: "attachment", value: message.id)]) }) else { return nil }
        return ReceiptDoc(id: message.id, data: bytes, type: type)
    }
}
