import Foundation

/// The administrator's other screens: who is at the cafeteria now (presence), the subscription (to read) and the stock desk.
@MainActor
final class CafeAdminStore: RemoteStore {
    @Published var busy = false
    @Published var notice: String?

    // Presence.
    @Published var presence: PresenceMap?
    @Published var presenceDays = 7

    // Subscription.
    @Published var subscription: SubscriptionInfo?

    // The stock desk.
    @Published var stock: StockItems?
    @Published var history: StockHistory?

    // MARK: Presence (GET /api/fushati/presence?op=map, POST force-checkout and set-email-alerts)

    func loadPresence() async {
        loading = true
        loadError = nil
        defer { loading = false }
        let query = [URLQueryItem(name: "op", value: "map"), URLQueryItem(name: "days", value: String(presenceDays))]
        if let value = await run({ try await api.get(PresenceMap.self, "/api/fushati/presence", query: query) }) { presence = value }
    }

    /// Ends a stay nobody ended (the agent's phone lost its signal): the visit is closed at the moment the administrator does it, and says so.
    func endStay(_ visit: PresenceVisit) async -> Bool {
        busy = true
        defer { busy = false }
        let body = OpBody(op: "force-checkout", data: PresenceCheckoutBody(visitId: visit.id))
        guard await run(asAction: true, { try await api.post(PresenceChanged.self, "/api/fushati/presence", body: body) }) != nil else { return false }
        await loadPresence()
        return true
    }

    func setEmailAlerts(_ on: Bool) async {
        busy = true
        defer { busy = false }
        let body = OpBody(op: "set-email-alerts", data: PresenceEmailBody(enabled: on))
        if await run(asAction: true, { try await api.post(PresenceChanged.self, "/api/fushati/presence", body: body) }) != nil { await loadPresence() }
    }

    // MARK: Subscription (GET /api/fushati/subscription: a cafeteria administrator sees his own)

    func loadSubscription() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(SubscriptionInfo.self, "/api/fushati/subscription", query: []) }) { subscription = value }
    }

    // MARK: The stock desk (GET/POST /api/fushati/inventory)

    func loadStock(_ cafeteriaId: String) async {
        loading = true
        loadError = nil
        defer { loading = false }
        let query = [URLQueryItem(name: "op", value: "items"), URLQueryItem(name: "cafeteriaId", value: cafeteriaId)]
        if let value = await run({ try await api.get(StockItems.self, "/api/fushati/inventory", query: query) }) { stock = value }
    }

    func loadHistory(_ cafeteriaId: String, menuId: String?, days: Int) async {
        var query = [URLQueryItem(name: "op", value: "history"), URLQueryItem(name: "cafeteriaId", value: cafeteriaId), URLQueryItem(name: "days", value: String(days))]
        if let menuId = menuId { query.append(URLQueryItem(name: "menuId", value: menuId)) }
        if let value = await run(asAction: true, { try await api.get(StockHistory.self, "/api/fushati/inventory", query: query) }) { history = value }
    }

    /// One stock move: receive, return, waste, damage, expiry or count. The request id lets the server ignore a retry after a dropped connection.
    func move(_ item: StockItem, kind: String, quantity: Int, note: String, cost: String?, requestId: String, cafeteriaId: String) async -> StockMoved? {
        busy = true
        defer { busy = false }
        let data = StockMoveBody(menuId: item.id, kind: kind, quantity: quantity, note: note.trimmed, cost: cost, requestId: requestId)
        guard let done = await run(asAction: true, { try await api.post(StockMoved.self, "/api/fushati/inventory", body: OpBody(op: "move", data: data)) }) else { return nil }
        await loadStock(cafeteriaId)
        return done
    }

    /// Starts or stops following a product's stock, with its warning level and its cost price.
    func setup(_ item: StockItem, tracked: Bool, threshold: Int, cost: String?, cafeteriaId: String) async -> Bool {
        busy = true
        defer { busy = false }
        let data = StockSetupBody(menuId: item.id, tracked: tracked, threshold: threshold, cost: cost)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati/inventory", body: OpBody(op: "setup", data: data)) }) != nil else { return false }
        await loadStock(cafeteriaId)
        return true
    }

    /// What a scanned barcode is: a product of this cafeteria, or a new one, and what this person may do with it.
    func lookupBarcode(_ code: String, cafeteriaId: String) async -> BarcodeInfo? {
        busy = true
        defer { busy = false }
        let query = [URLQueryItem(name: "op", value: "barcode"), URLQueryItem(name: "cafeteriaId", value: cafeteriaId), URLQueryItem(name: "code", value: code)]
        return await run(asAction: true, { try await api.get(BarcodeInfo.self, "/api/fushati/inventory", query: query) })
    }

    /// One scan: a known barcode receives the quantity; an unknown one adds the product once (and receives).
    func scan(_ body: StockScanBody, cafeteriaId: String) async -> StockScanned? {
        busy = true
        defer { busy = false }
        guard let done = await run(asAction: true, { try await api.post(StockScanned.self, "/api/fushati/inventory", body: OpBody(op: "scan", data: body)) }) else { return nil }
        await loadStock(cafeteriaId)
        return done
    }
}
