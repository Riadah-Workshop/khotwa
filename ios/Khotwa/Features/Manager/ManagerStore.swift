import Foundation

enum ManagerRange: Int, CaseIterable, Identifiable {
    case week = 7
    case month = 30
    case quarter = 90

    var id: Int { rawValue }
}

@MainActor
final class ManagerStore: RemoteStore {
    @Published var overview: ManagerOverview?
    @Published var range: ManagerRange = .month
    /// The report as a CSV file for the share sheet (the website's «تصدير CSV»); nil until a report is loaded.
    @Published private(set) var exportFile: URL?
    /// The school's cafeterias with their sales (the website's «مقصف فسحتي» tab); nil until asked.
    @Published private(set) var cafeterias: [CafeteriaSummary]?
    @Published private(set) var cafeteriaError: String?

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        let to = DateText.today()
        let from = DateText.day(DateText.addingDays(-(range.rawValue - 1)))
        let query = [URLQueryItem(name: "from", value: from), URLQueryItem(name: "to", value: to)]
        if let value = await run({ try await api.get(ManagerOverview.self, "/api/manager/overview", query: query) }) {
            overview = value
            exportFile = ManagerReportCSV.write(value, lang)
        }
    }

    /// The text for the share sheet (a few lines of the main figures).
    var summaryText: String {
        overview.map { ManagerReportText.make($0, lang) } ?? ""
    }

    func loadCafeterias() async {
        cafeteriaError = nil
        // A failure here is shown on the cafeteria screen only, never as the overview's own retry box.
        let found = await run(asAction: true, { try await api.get(CafeteriaSummaryList.self, "/api/fushati", query: [URLQueryItem(name: "op", value: "manager-summary")]) })
        if let value = found {
            cafeterias = value.cafeterias
        } else {
            cafeteriaError = actionError
            actionError = nil
        }
    }
}

/// Figures worked out from the server's counts (kept apart from the screen so they can be tested).
enum ManagerFigures {
    static func count(_ list: [NamedValue], _ name: String) -> Int {
        list.first(where: { $0.name == name })?.value ?? 0
    }

    /// Records the school kept in the period (present + late + absent).
    static func recorded(_ attendance: [NamedValue]) -> Int {
        count(attendance, "present") + count(attendance, "late") + count(attendance, "absent")
    }

    /// Share of records where the student came (present or late), as a whole percentage; nil when nothing was recorded.
    static func attendancePercent(_ attendance: [NamedValue]) -> Int? {
        let total = recorded(attendance)
        guard total > 0 else { return nil }
        let came = count(attendance, "present") + count(attendance, "late")
        return Int((Double(came) / Double(total) * 100).rounded())
    }
}
