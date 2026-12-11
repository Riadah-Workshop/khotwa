import Foundation

/// The cafeteria staff app's data: the cafeterias this person works in, what they may do in each, the till, the menu, transfers and sales.
@MainActor
final class CafeStaffStore: RemoteStore {
    @Published var data: StaffBootstrap?
    @Published var selectedCafeId = ""
    @Published var balances: [BalanceRow] = []
    @Published var balancesLoaded = false
    @Published var busy = false
    @Published var notice: String?

    // The till.
    @Published var token = ""
    @Published var lookup: CardLookup?
    @Published var cart: [String: Int] = [:]
    @Published var receipt: PurchaseDone?
    /// One id per attempt, so a retry after a dropped connection cannot sell twice (the server keeps the first answer).
    private var requestId: String?

    // MARK: What the person may do

    var cafes: [StaffCafe] { data?.cafeterias ?? [] }

    var cafe: StaffCafe? {
        cafes.first(where: { $0.id == selectedCafeId }) ?? cafes.first
    }

    func can(_ permission: String) -> Bool {
        guard let id = cafe?.id else { return false }
        return data?.permissions[id]?.contains(permission) ?? false
    }

    var mustChangePassword: Bool { data?.mustChangePassword ?? false }

    var menu: [StaffMenuItem] {
        let id = cafe?.id ?? ""
        return (data?.menu ?? []).filter { $0.cafeteriaId == id }
    }

    var transfers: [StaffTransfer] {
        let id = cafe?.id ?? ""
        return (data?.transfers ?? []).filter { $0.cafeteriaId == id }
    }

    var pendingTransfers: [StaffTransfer] { transfers.filter { $0.status == "pending" } }

    /// Posted sales of the chosen cafeteria for one Riyadh day, and for the month of that day.
    func sales(on day: String) -> (count: Int, total: Int) {
        let id = cafe?.id ?? ""
        let rows = (data?.purchases ?? []).filter { $0.cafeteriaId == id && DateText.riyadhDay(fromISO: $0.createdAt) == day }
        return (rows.count, rows.reduce(0) { $0 + $1.totalMinor })
    }

    func sales(inMonthOf day: String) -> (count: Int, total: Int) {
        let id = cafe?.id ?? ""
        let month = String(day.prefix(7))
        let rows = (data?.purchases ?? []).filter { $0.cafeteriaId == id && DateText.riyadhDay(fromISO: $0.createdAt).hasPrefix(month) }
        return (rows.count, rows.reduce(0) { $0 + $1.totalMinor })
    }

    // MARK: Loading

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffBootstrap.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "bootstrap")]) }) {
            data = value
            if !value.cafeterias.contains(where: { $0.id == selectedCafeId }) { selectedCafeId = value.cafeterias.first?.id ?? "" }
        }
    }

    func loadBalances() async {
        guard let id = cafe?.id, can("balances_view") else { return }
        if let value = await run(asAction: true, { try await api.get(BalanceList.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "balances"), URLQueryItem(name: "cafeteriaId", value: id)]) }) {
            balances = value.accounts
            balancesLoaded = true
        }
    }

    // MARK: The till

    /// Reads a student's card (the text inside the QR code).
    func findStudent(_ code: String) async {
        let text = code.trimmed
        guard !text.isEmpty else { return }
        busy = true
        defer { busy = false }
        receipt = nil
        if let value = await run(asAction: true, { try await api.get(CardLookup.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "lookup"), URLQueryItem(name: "token", value: text)]) }) {
            token = text
            // A card belongs to one cafeteria; a person who works in several is switched to that one.
            if value.cafeteriaId != cafe?.id, cafes.contains(where: { $0.id == value.cafeteriaId }) { selectedCafeId = value.cafeteriaId }
            lookup = value
            cart = [:]
            requestId = nil
        }
    }

    func setQuantity(_ item: StaffMenuItem, _ quantity: Int) {
        requestId = nil
        let clamped = max(0, min(20, quantity))
        if clamped == 0 { cart.removeValue(forKey: item.id) } else { cart[item.id] = clamped }
    }

    var cartTotal: Int {
        menu.reduce(0) { $0 + $1.priceMinor * (cart[$1.id] ?? 0) }
    }

    var cartCount: Int { cart.values.reduce(0, +) }

    /// The items this student may buy right now.
    var sellable: [StaffMenuItem] {
        guard let lookup = lookup else { return [] }
        return menu.filter { $0.sellable && (lookup.allowedItemIds.isEmpty || lookup.allowedItemIds.contains($0.id)) }
    }

    func confirmPurchase() async {
        guard lookup != nil, cartTotal > 0, let id = cafe?.id else { return }
        busy = true
        defer { busy = false }
        if requestId == nil { requestId = UUID().uuidString.lowercased() }
        let lines = cart.filter { $0.value > 0 }.map { PurchaseLine(id: $0.key, quantity: $0.value) }.sorted { $0.id < $1.id }
        let body = OpBody(op: "purchase", data: PurchaseData(requestId: requestId ?? "", token: token, cafeteriaId: id, items: lines))
        if let done = await run(asAction: true, { try await api.post(PurchaseDone.self, "/api/fushati", body: body) }) {
            receipt = done
            self.lookup = nil
            cart = [:]
            token = ""
            requestId = nil
            await load()
        }
    }

    func newSale() {
        lookup = nil
        receipt = nil
        cart = [:]
        token = ""
        requestId = nil
    }

    // MARK: Transfers

    func review(_ transfer: StaffTransfer, approve: Bool, note: String) async -> Bool {
        busy = true
        defer { busy = false }
        let body = OpBody(op: "review-transfer", data: TransferReview(id: transfer.id, status: approve ? "approved" : "rejected", note: note))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: body) }) != nil else { return false }
        await load()
        await loadBalances()
        return true
    }

    func receiptFile(_ transfer: StaffTransfer) async -> (Data, String)? {
        await run(asAction: true, { try await api.download("/api/fushati/receipts", query: [URLQueryItem(name: "id", value: transfer.id)]) })
    }

    func studentName(for transfer: StaffTransfer) -> String? {
        balances.first(where: { $0.id == transfer.accountId })?.studentName
    }

    // MARK: Products

    func addProduct(name: String, category: String, price: String?, barcode: String?) async -> Bool {
        guard let id = cafe?.id else { return false }
        busy = true
        defer { busy = false }
        let data = MenuCreate(cafeteriaId: id, name: name, category: category, price: price, barcode: barcode)
        guard let created = await run(asAction: true, { try await api.post(MenuCreated.self, "/api/fushati", body: OpBody(op: "create-menu", data: data)) }) else { return false }
        notice = created.pending == true
            ? lang.t("أُرسل المنتج. ينتظر السعر وموافقة المدير.", "The product was sent. It waits for a price and the manager's approval.")
            : lang.t("أُضيف المنتج.", "The product was added.")
        await load()
        return true
    }

    func editProduct(_ item: StaffMenuItem, name: String, category: String, price: String, active: Bool, available: Bool) async -> Bool {
        busy = true
        defer { busy = false }
        let data = MenuEdit(id: item.id, name: name, category: category, price: price, active: active, available: available)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "edit-menu", data: data)) }) != nil else { return false }
        notice = lang.t("حُفظ المنتج.", "The product was saved.")
        await load()
        return true
    }

    func deleteProduct(_ item: StaffMenuItem) async -> Bool {
        busy = true
        defer { busy = false }
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "delete-menu", data: MenuDelete(id: item.id))) }) != nil else { return false }
        notice = lang.t("حُذف المنتج.", "The product was removed.")
        await load()
        return true
    }

    func adjustStock(_ item: StaffMenuItem, delta: Int, tracked: Bool, threshold: Int, reason: String) async -> Bool {
        busy = true
        defer { busy = false }
        let data = StockAdjust(menuId: item.id, delta: delta, tracked: tracked, threshold: threshold, reason: reason)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "stock-adjust", data: data)) }) != nil else { return false }
        notice = lang.t("حُدّث المخزون.", "Stock updated.")
        await load()
        return true
    }

    // MARK: Reports

    /// The month's sales as a CSV file the person can share (needs the reports permission).
    func exportSales(from: String, to: String) async -> URL? {
        guard let id = cafe?.id, can("reports") else { return nil }
        busy = true
        defer { busy = false }
        let query = [
            URLQueryItem(name: "op", value: "export"), URLQueryItem(name: "cafeteriaId", value: id),
            URLQueryItem(name: "from", value: from), URLQueryItem(name: "to", value: to),
        ]
        guard let (bytes, _) = await run(asAction: true, { try await api.download("/api/fushati", query: query) }) else { return nil }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("khotwa-sales-" + from + ".csv")
        do {
            try bytes.write(to: url, options: .atomic)
            return url
        } catch {
            actionError = lang.t("تعذر حفظ الملف.", "The file could not be saved.")
            return nil
        }
    }

    // MARK: Password

    func changePassword(old: String, new: String) async -> Bool {
        busy = true
        defer { busy = false }
        let body = OpBody(op: "change-password", data: StaffPasswordChange(oldPassword: old, newPassword: new))
        return await run(asAction: true, { try await api.post(PasswordChanged.self, "/api/fushati", body: body) }) != nil
    }
}
