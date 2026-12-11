import Foundation

/// The other reports a comparison needs, besides the one on the overview: the period compared with, and a student in the two periods.
enum ReportSlotName: Hashable {
    case other, studentNow, studentBefore
}

/// One of those reports: what is on screen (kept while the next one comes), whether the next one is coming, and why it could not be loaded.
struct ReportSlot {
    var data: ReportData?
    var loading = false
    var error: String?
}

/// «تقارير الحضور والغياب»: the setup (today, the school calendar, grades and classes), one report at a time, the reports a comparison needs,
/// the student finder for a report about chosen students, the Excel files of the report, and the school calendar (the only thing it writes).
@MainActor
final class ReportStore: RemoteStore {
    @Published private(set) var setup: ReportSetup?
    @Published private(set) var report: ReportData?
    /// A report is being loaded (the one on screen is dimmed meanwhile).
    @Published private(set) var refreshing = false
    /// The report asked for could not be loaded: shown under the controls, with what was loaded before kept on screen.
    @Published private(set) var reportError: String?
    @Published private(set) var found: [ReportPerson] = []
    @Published private(set) var slots: [ReportSlotName: ReportSlot] = [:]
    /// The Excel files of the report on screen: the classes, and (a detailed report) the students.
    @Published private(set) var exports: [ReportExportFile] = []
    /// The school calendar is being saved or reset.
    @Published private(set) var savingCalendar = false

    func slot(_ name: ReportSlotName) -> ReportSlot { slots[name] ?? ReportSlot() }

    func loadSetup() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ReportSetup.self, "/api/attendance-report", query: [URLQueryItem(name: "op", value: "setup")]) }) { setup = value }
    }

    /// One report. A newer request cancels an older one, which must leave what the newer one shows alone.
    func loadReport(_ items: [URLQueryItem]) async {
        refreshing = true
        loadError = nil
        let value = await run({ try await api.get(ReportData.self, "/api/attendance-report", query: items) })
        if Task.isCancelled { return }
        refreshing = false
        if let loaded = value {
            report = loaded
            reportError = nil
            rebuildExports()
        } else {
            reportError = loadError ?? lang.t("تعذر تحميل التقرير", "The report could not be loaded")
        }
        loadError = nil
    }

    /// No period to show a report for (it has not begun, or the dates are wrong): nothing is loaded and nothing stays on screen.
    func clearReport() {
        report = nil
        reportError = nil
        refreshing = false
        exports = []
    }

    /// Writes the Excel files again (the report changed, or the language did, and the headings are in it).
    func rebuildExports() {
        guard let data = report else {
            exports = []
            return
        }
        exports = ReportExport.write(data, arabic: lang.language.isArabic)
    }

    /// One more report for a comparison. nil items means there is nothing to compare now: the slot is emptied. A newer request cancels an older one.
    func loadSlot(_ name: ReportSlotName, _ items: [URLQueryItem]?) async {
        guard let query = items else {
            slots[name] = nil
            return
        }
        var current = slot(name)
        current.loading = true
        current.error = nil
        slots[name] = current
        loadError = nil
        let value = await run({ try await api.get(ReportData.self, "/api/attendance-report", query: query) })
        if Task.isCancelled { return }
        var next = slot(name)
        next.loading = false
        if let loaded = value {
            next.data = loaded
            next.error = nil
        } else {
            next.error = loadError ?? lang.t("تعذر تحميل التقرير", "The report could not be loaded")
        }
        slots[name] = next
        loadError = nil
    }

    // MARK: School calendar

    /// Saves the school year and its terms. The route answers with the calendar now in force, and the reports use it at once.
    func saveCalendar(_ calendar: ReportCalendar) async -> Bool {
        await changeCalendar(ReportCalendarPayload(op: "calendar", calendar: calendar))
    }

    /// Goes back to the approximate calendar.
    func resetCalendar() async -> Bool {
        await changeCalendar(ReportResetPayload(op: "reset-calendar"))
    }

    private func changeCalendar<Body: Encodable>(_ body: Body) async -> Bool {
        savingCalendar = true
        actionError = nil
        defer { savingCalendar = false }
        guard let saved = await run(asAction: true, { try await api.post(ReportCalendarSaved.self, "/api/attendance-report", body: body) }), let old = setup else { return false }
        setup = ReportSetup(today: old.today, calendar: saved.calendar, custom: saved.custom, stale: saved.stale, grades: old.grades, limits: old.limits)
        return true
    }

    /// A few active students by name; two letters at least, as the route wants.
    func search(_ text: String) async {
        let word = text.trimmed
        if word.count < ReportLogic.searchMin || word.count > ReportLogic.searchMax {
            found = []
            return
        }
        try? await Task.sleep(nanoseconds: 300_000_000)
        if Task.isCancelled { return }
        let items = [URLQueryItem(name: "op", value: "students"), URLQueryItem(name: "q", value: word)]
        if let value = await run({ try await api.get(ReportPeople.self, "/api/attendance-report", query: items) }) {
            if !Task.isCancelled { found = value.students }
        }
        loadError = nil
    }
}
