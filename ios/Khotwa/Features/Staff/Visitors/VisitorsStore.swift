import Foundation

/// The school's visitors: the day or period, a step forward, notes and the child matched to a student, and the school's QR link.
@MainActor
final class VisitorsStore: RemoteStore {
    @Published private(set) var list: VisitList?
    @Published private(set) var events: [VisitEvent] = []
    @Published private(set) var saving = false
    @Published private(set) var waiting = 0
    @Published var from = DateText.today()
    @Published var to = DateText.today()

    private func query() -> [URLQueryItem] {
        [URLQueryItem(name: "from", value: from), URLQueryItem(name: "to", value: to)]
    }

    var visits: [Visit] { list?.visits ?? [] }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(VisitList.self, "/api/visits", query: query()) }) { list = value }
    }

    /// The same list without a spinner or an error box (the screen refreshes itself while it is open).
    func reload() async {
        if let value = await run(asAction: false, { try await api.get(VisitList.self, "/api/visits", query: query()) }) { list = value }
        loadError = nil
    }

    /// How many requests wait, for the number on the menu; quiet.
    func refreshCount() async {
        if let value = try? await api.get(VisitCount.self, "/api/visits", query: [URLQueryItem(name: "count", value: "1")]) { waiting = value.waiting }
    }

    func setPeriod(from newFrom: String, to newTo: String) async {
        guard Movements.validDay(newFrom), Movements.validDay(newTo), newFrom <= newTo else { return }
        from = newFrom
        to = newTo
        list = nil
        await load()
    }

    func newId() -> String { UUID().uuidString.lowercased() }

    /// Registers a visitor at the gate. The same id sent twice is one visit.
    func create(_ draft: VisitCreate) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let answer = await run(asAction: true, { try await api.post(VisitCreated.self, "/api/visits", body: draft) })
        await reload()
        await refreshCount()
        return answer != nil
    }

    /// A step forward, notes or the student matched. The server refuses a visit a colleague changed meanwhile.
    func update(_ change: VisitUpdate) async -> Bool {
        guard !saving else { return false }
        if let status = change.status, !VisitRules.statuses.contains(status) { return false }
        if let notes = change.notes, notes.count > VisitRules.notesMax { return false }
        saving = true
        defer { saving = false }
        let answer = await run(asAction: true, { try await api.post(VisitUpdated.self, "/api/visits", body: change) })
        await reload()
        await refreshCount()
        return answer != nil
    }

    func loadEvents(_ id: String) async {
        events = []
        if let value = await run(asAction: false, { try await api.get(VisitEvents.self, "/api/visits", query: [URLQueryItem(name: "events", value: id)]) }) { events = value.events }
    }

    /// Turns the visitor link on, gives it a new code, or turns it off.
    func portal(_ op: String) async -> Bool {
        guard !saving, ["portal-enable", "portal-rotate", "portal-disable"].contains(op) else { return false }
        saving = true
        defer { saving = false }
        let answer = await run(asAction: true, { try await api.post(VisitPortalAnswer.self, "/api/visits", body: VisitPortalCommand(op: op)) })
        await reload()
        return answer != nil
    }
}
