import Foundation

/// «تقارير الحضور والغياب»: the setup (today, the school calendar, grades and classes), one report at a time, and the student finder for a
/// report about chosen students. Reads only; the calendar is changed on the website.
@MainActor
final class ReportStore: RemoteStore {
    @Published private(set) var setup: ReportSetup?
    @Published private(set) var report: ReportData?
    /// A report is being loaded (the one on screen is dimmed meanwhile).
    @Published private(set) var refreshing = false
    /// The report asked for could not be loaded: shown under the controls, with what was loaded before kept on screen.
    @Published private(set) var reportError: String?
    @Published private(set) var found: [ReportPerson] = []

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
