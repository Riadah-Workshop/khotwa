import Foundation

/// The parent's cafeteria data (Fushati): wallets of every child, and for the chosen one the menu, the statement and the card.
@MainActor
final class CafeStore: RemoteStore {
    @Published var records: [CafeRecord] = []
    @Published var loaded = false
    @Published var menu: [MenuItem] = []
    @Published var history: CafeHistory?
    @Published var cardToken: String?
    @Published var busy = false
    /// A short confirmation shown under the wallet («saved»). Cleared when the person does something else.
    @Published var notice: String?

    /// The wallets of one child (a child can have a wallet in each cafeteria of the school).
    func records(for child: Child?) -> [CafeRecord] {
        guard let child = child else { return [] }
        return records.filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? $0.schoolId) }
    }

    func loadRecords() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(CafeBootstrap.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "bootstrap")]) }) {
            records = value.students
            loaded = true
        }
    }

    func loadDetails(_ record: CafeRecord) async {
        let base = [URLQueryItem(name: "cafeteriaId", value: record.cafeteria.id), URLQueryItem(name: "studentId", value: record.studentId)]
        if let value = await run(asAction: true, { try await api.get(MenuList.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "menu")] + base) }) { menu = value.menu }
        if let value = await run(asAction: true, { try await api.get(CafeHistory.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "history")] + base) }) { history = value }
    }

    func clearDetails() {
        menu = []
        history = nil
        cardToken = nil
    }

    /// The quick change at the school gate: the daily limit only.
    func saveDaily(_ record: CafeRecord, riyals: String) async -> Bool {
        busy = true
        notice = nil
        defer { busy = false }
        let body = OpBody(op: "set-daily-limit", data: DailyLimitData(cafeteriaId: record.cafeteria.id, studentId: record.studentId, dailyLimit: riyals))
        guard let saved = await run(asAction: true, { try await api.post(LimitSaved.self, "/api/fushati", body: body) }) else { return false }
        notice = lang.t("الحد اليومي الآن ", "The daily limit is now ") + Money.text(saved.dailyLimitMinor ?? 0, lang)
        await loadRecords()
        return true
    }

    func saveSettings(_ record: CafeRecord, daily: String, monthly: String, allowed: [String], purchases: Bool) async -> Bool {
        busy = true
        notice = nil
        defer { busy = false }
        let data = CafeSettingsData(cafeteriaId: record.cafeteria.id, studentId: record.studentId, dailyLimit: daily, monthlyLimit: monthly, allowedItemIds: allowed, active: purchases)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "settings", data: data)) }) != nil else { return false }
        notice = lang.t("تم حفظ الإعدادات", "Settings saved")
        await loadRecords()
        return true
    }

    /// The permanent card: the QR text for this child at this cafeteria.
    func showCard(_ record: CafeRecord) async {
        busy = true
        defer { busy = false }
        let query = [URLQueryItem(name: "op", value: "qr"), URLQueryItem(name: "cafeteriaId", value: record.cafeteria.id), URLQueryItem(name: "studentId", value: record.studentId)]
        if let value = await run(asAction: true, { try await api.get(CardToken.self, "/api/fushati", query: query) }) { cardToken = value.token }
    }

    /// A lost card: the old one stops working at once.
    func revokeCard(_ record: CafeRecord) async -> Bool {
        busy = true
        defer { busy = false }
        let body = OpBody(op: "rotate-card", data: CardRotateData(cafeteriaId: record.cafeteria.id, studentId: record.studentId))
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: body) }) != nil else { return false }
        cardToken = nil
        notice = lang.t("أُلغيت البطاقة القديمة. اعرض البطاقة الجديدة وأعد طباعتها.", "The old card was cancelled. Show the new card and print it again.")
        return true
    }

    /// Step 2 of adding credit: the amount, the bank reference and the picture of the transfer.
    func sendReceipt(_ record: CafeRecord, amount: String, reference: String, file: FormFile) async -> Bool {
        busy = true
        notice = nil
        defer { busy = false }
        let fields = ["cafeteriaId": record.cafeteria.id, "studentId": record.studentId, "amount": amount, "reference": reference]
        guard await run(asAction: true, { try await api.postForm(TransferSent.self, "/api/fushati/receipts", fields: fields, file: file) }) != nil else { return false }
        notice = lang.t("وصلت الحوالة. يضاف الرصيد بعد أن يتحقق مدير المقصف منها.", "The transfer was received. Credit is added once the cafeteria checks it.")
        await loadDetails(record)
        await loadRecords()
        return true
    }

    func receipt(_ transfer: TransferRow) async -> (Data, String)? {
        await run(asAction: true, { try await api.download("/api/fushati/receipts", query: [URLQueryItem(name: "id", value: transfer.id)]) })
    }
}
