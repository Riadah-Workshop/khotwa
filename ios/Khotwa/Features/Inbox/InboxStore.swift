import Foundation

/// The notifications of any signed-in account (parents, managers, Student Affairs, cafeteria staff): the list, the unread count, reading and marking.
@MainActor
final class InboxStore: RemoteStore {
    @Published var list: InboxList?
    @Published var opened: InboxFull?
    @Published var opening = false

    var unread: Int { list?.unread ?? 0 }
    var items: [InboxItem] { list?.items ?? [] }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(InboxList.self, "/api/inbox") }) { list = value }
    }

    /// Only the unread number: cheap, for the badge. A failure is silent (the badge keeps what it had).
    func refreshCount() async {
        struct Count: Decodable { let unread: Int }
        if let count = try? await api.get(Count.self, "/api/inbox", query: [URLQueryItem(name: "count", value: "1")]), let current = list {
            if count.unread != current.unread { await load() }
        } else if list == nil, let count = try? await api.get(Count.self, "/api/inbox", query: [URLQueryItem(name: "count", value: "1")]) {
            list = InboxList(items: [], unread: count.unread)
        }
    }

    /// Opens one message in full and marks it read.
    func open(_ item: InboxItem) async {
        opening = true
        defer { opening = false }
        guard let detail = await run(asAction: true, { try await api.get(InboxDetail.self, "/api/inbox", query: [URLQueryItem(name: "id", value: item.id)]) }) else { return }
        opened = detail.item
        if !item.read { await markRead([item.id]) }
    }

    func markRead(_ ids: [String]) async {
        guard !ids.isEmpty else { return }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/inbox", body: OpBody(op: "read", data: InboxIds(ids: ids))) })
        applyRead(ids)
    }

    func markAllRead() async {
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/inbox", body: OpBody(op: "read-all", data: EmptyData())) })
        applyRead(items.map { $0.id })
    }

    private func applyRead(_ ids: [String]) {
        guard let current = list else { return }
        let chosen = Set(ids)
        let updated = current.items.map { item -> InboxItem in
            guard chosen.contains(item.id), !item.read else { return item }
            return InboxItem(id: item.id, kind: item.kind, category: item.category, priority: item.priority, title: item.title, preview: item.preview, studentName: item.studentName, schoolName: item.schoolName, createdAt: item.createdAt, read: true)
        }
        list = InboxList(items: updated, unread: updated.filter { !$0.read }.count)
    }
}
