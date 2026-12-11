import SwiftUI

/// The four colours the website's comparison charts use, one for each thing compared (a class, or a period). The names are written beside
/// them, so colour is never the only sign.
enum ReportSeriesPalette {
    static let colors: [Color] = [
        Color(light: 0x257DE0, dark: 0x5B9FEA), Color(light: 0xF47230, dark: 0xF79561),
        Color(light: 0x00B894, dark: 0x2FD0AE), Color(light: 0xF2A600, dark: 0xF5BC3D),
    ]

    static func color(_ index: Int) -> Color { colors[index % colors.count] }
}

/// One thing compared (a class, or a period) and its colour.
struct ReportSeries: Identifiable {
    let id: Int
    let name: String
}

/// One measure («الحضور», «الغياب», «التأخر») with its value for each thing compared (nil: nothing recorded).
struct ReportGroup: Identifiable {
    let id: String
    let label: String
    let values: [Double?]
}

/// The same measures for two periods, or for two to four classes: a group of bars for each measure, and the same numbers as a table.
struct ReportGroupedBars: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    let note: String?
    let series: [ReportSeries]
    let groups: [ReportGroup]

    private var top: Double {
        ReportScale.nice(groups.flatMap { $0.values }.map { $0 ?? 0 }.max() ?? 0)
    }

    private var head: [String] { [lang.t("المقياس", "Measure")] + series.map { $0.name } }

    private var rows: [[String]] {
        groups.map { group in [group.label] + group.values.map { ReportLogic.rate($0) } }
    }

    var body: some View {
        ReportFigure(title: title, note: note, head: head, rows: rows) {
            VStack(alignment: .leading, spacing: 12) {
                legend
                HStack(alignment: .bottom, spacing: 12) {
                    ForEach(groups) { group in groupView(group) }
                }
                .frame(height: 190, alignment: .bottom)
                .environment(\.layoutDirection, .leftToRight)
            }
        }
    }

    private var legend: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(series) { item in
                HStack(spacing: 6) {
                    Circle().fill(ReportSeriesPalette.color(item.id)).frame(width: 10, height: 10)
                    Text(item.name).font(.caption).foregroundColor(.secondary).lineLimit(1)
                }
            }
        }
    }

    private func groupView(_ group: ReportGroup) -> some View {
        VStack(spacing: 4) {
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(Array(group.values.enumerated()), id: \.offset) { index, value in
                    bar(value, index: index)
                }
            }
            .frame(height: 150, alignment: .bottom)
            Text(group.label).font(.caption2).foregroundColor(.secondary).lineLimit(1).frame(height: 20)
        }
        .frame(maxWidth: .infinity, alignment: .bottom)
    }

    private func bar(_ value: Double?, index: Int) -> some View {
        let shown = value ?? 0
        let height = max(shown > 0 ? 3 : 0, 120 * CGFloat(shown / top))
        let text: String = value.map { ReportLogic.number($0) } ?? "—"
        return VStack(spacing: 2) {
            Text(text).font(.system(size: 10, weight: .semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
            RoundedRectangle(cornerRadius: 4, style: .continuous)
                .fill(ReportSeriesPalette.color(index))
                .frame(height: height)
        }
        .frame(maxWidth: 34, alignment: .bottom)
    }
}
