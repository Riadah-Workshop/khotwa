import Foundation

/// The administrator's holidays and change log (the website's `/api/admin/holidays` and `/api/admin/change-log`).
@MainActor
final class AdminToolsStore: RemoteStore {
    // Holidays
    @Published private(set) var holidays: [AdminHoliday]?
    @Published private(set) var saving = false

    // Change log
    @Published private(set) var rows: [ChangeEntry] = []
    @Published private(set) var page: ChangePage?
    @Published private(set) var loadingMore = false
    /// 1 (today), 7 or 30 days back.
    @Published private(set) var days = 7
    @Published private(set) var role = ""
    @Published private(set) var query = ""

    // MARK: Holidays

    func loadHolidays() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(HolidayList.self, "/api/admin/holidays") }) { holidays = value.holidays }
    }

    /// Adds a holiday, or changes the one with `id`. Returns true when it was saved.
    func saveHoliday(id: String?, name: String, nameEn: String, start: String, end: String) async -> Bool {
        guard !saving, HolidayRules.validName(name), HolidayRules.validEnglishName(nameEn), HolidayRules.validRange(start: start, end: end) else { return false }
        saving = true
        defer { saving = false }
        let body = HolidaySave(id: id, name: name.trimmed, nameEn: nameEn.trimmed, start: start, end: end)
        guard await run(asAction: true, { try await api.post(HolidayDone.self, "/api/admin/holidays", body: body) }) != nil else { return false }
        await loadHolidays()
        return true
    }

    func deleteHoliday(_ id: String) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        guard await run(asAction: true, { try await api.post(HolidayDone.self, "/api/admin/holidays", body: HolidayDelete(id: id)) }) != nil else { return false }
        await loadHolidays()
        return true
    }

    // MARK: Change log

    func setDays(_ value: Int) async {
        guard [1, 7, 30].contains(value), value != days else { return }
        days = value
        await loadChanges()
    }

    func setRole(_ value: String) async {
        guard value.isEmpty || ChangeLogRules.roles.contains(value), value != role else { return }
        role = value
        await loadChanges()
    }

    func setQuery(_ value: String) async {
        let text = String(value.trimmed.prefix(ChangeLogRules.queryMax))
        guard text != query else { return }
        query = text
        await loadChanges()
    }

    private func items(cursor: String?) -> [URLQueryItem] {
        var list = [
            URLQueryItem(name: "from", value: ChangeLogRules.fromDay(days: days)),
            URLQueryItem(name: "to", value: DateText.today()),
            URLQueryItem(name: "limit", value: String(ChangeLogRules.pageSize)),
        ]
        if !role.isEmpty { list.append(URLQueryItem(name: "role", value: role)) }
        if !query.isEmpty { list.append(URLQueryItem(name: "q", value: query)) }
        if let cursor = cursor { list.append(URLQueryItem(name: "cursor", value: cursor)) }
        return list
    }

    /// The first page of the chosen period.
    func loadChanges() async {
        loading = true
        loadError = nil
        let wanted = (days, role, query)
        defer { loading = false }
        let found = await run { try await api.get(ChangePage.self, "/api/admin/change-log", query: items(cursor: nil)) }
        guard let value = found, wanted == (days, role, query) else { return }
        page = value
        rows = value.rows
    }

    /// The next page, added under the rows already shown.
    func loadMore() async {
        guard let cursor = page?.next, !loadingMore else { return }
        loadingMore = true
        defer { loadingMore = false }
        let wanted = (days, role, query)
        let found = await run(asAction: true, { try await api.get(ChangePage.self, "/api/admin/change-log", query: items(cursor: cursor)) })
        guard let value = found, wanted == (days, role, query) else { return }
        let known = Set(rows.map { $0.id })
        rows += value.rows.filter { !known.contains($0.id) }
        page = value
    }
}
