import SwiftUI

/// The three colours of the website's report charts («حاضر», «متأخر», «غائب»). Every figure is also written out, so colour is never the only sign.
enum ReportPalette {
    static let present = Color(light: 0x25A789, dark: 0x3CC4A4)
    static let late = Color(light: 0x5C78BD, dark: 0x8AA3E0)
    static let absent = Color(light: 0xDC7786, dark: 0xE892A0)
}

/// A chart with its title and note, and the same numbers as a table («عرض كجدول»), as on the website.
struct ReportFigure<Content: View>: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    let note: String?
    let head: [String]
    let rows: [[String]]
    let content: Content
    @State private var asTable = false

    init(title: String, note: String? = nil, head: [String], rows: [[String]], @ViewBuilder content: () -> Content) {
        self.title = title
        self.note = note
        self.head = head
        self.rows = rows
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.headline)
                    if let text = note { Text(text).font(.footnote).foregroundColor(.secondary) }
                }
                Spacer()
                Button(asTable ? lang.t("عرض كرسم", "View as chart") : lang.t("عرض كجدول", "View as table")) { asTable.toggle() }
                    .font(.footnote.weight(.semibold))
            }
            if asTable { table } else { content }
        }
        .card()
    }

    private var table: some View {
        VStack(alignment: .leading, spacing: 6) {
            tableLine(head, bold: true)
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                Divider()
                tableLine(row, bold: false)
            }
        }
    }

    private func tableLine(_ cells: [String], bold: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            ForEach(Array(cells.enumerated()), id: \.offset) { index, cell in
                Text(cell)
                    .font(bold ? .caption.weight(.bold) : .caption)
                    .monospacedDigit()
                    .frame(maxWidth: .infinity, alignment: index == 0 ? .leading : .trailing)
            }
        }
    }
}

/// How the recorded days split between present, late and absent: one bar, and the figures under it.
struct ReportSplitBar: View {
    @EnvironmentObject private var lang: LanguageStore
    let totals: ReportTotals

    private struct Part: Identifiable {
        let id: String
        let name: String
        let value: Int
        let color: Color
    }

    private var parts: [Part] {
        [
            Part(id: "present", name: lang.t("حاضر دون تأخر", "Present on time"), value: totals.present, color: ReportPalette.present),
            Part(id: "late", name: lang.t("حضر متأخراً", "Late"), value: totals.late, color: ReportPalette.late),
            Part(id: "absent", name: lang.t("غائب", "Absent"), value: totals.absent, color: ReportPalette.absent),
        ]
    }

    private func share(_ value: Int) -> String {
        ReportLogic.rate(ReportLogic.percent(value, totals.recorded))
    }

    var body: some View {
        ReportFigure(
            title: lang.t("توزيع الحضور والتأخر والغياب", "How the recorded days split"),
            note: lang.t("كل يوم رُصد فيه طالب، بحسب حالته.", "Every recorded student-day, by status."),
            head: [lang.t("الحالة", "Status"), lang.t("أيام الطلاب", "Student-days"), lang.t("النسبة", "Share")],
            rows: parts.map { [$0.name, String($0.value), share($0.value)] }
        ) {
            VStack(alignment: .leading, spacing: 10) {
                bar
                ForEach(parts) { part in
                    HStack(spacing: 8) {
                        Circle().fill(part.color).frame(width: 10, height: 10)
                        Text(part.name).font(.subheadline)
                        Spacer()
                        Text(String(part.value)).font(.subheadline.weight(.semibold)).monospacedDigit()
                        Text(share(part.value)).font(.footnote).foregroundColor(.secondary).monospacedDigit()
                    }
                }
            }
        }
    }

    private var bar: some View {
        GeometryReader { proxy in
            HStack(spacing: 2) {
                ForEach(parts.filter { $0.value > 0 }) { part in
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(part.color)
                        .frame(width: max(2, proxy.size.width * CGFloat(part.value) / CGFloat(max(1, totals.recorded))))
                }
            }
        }
        .frame(height: 22)
    }
}

/// A rate scale that ends on a round number, as the website's charts do.
enum ReportScale {
    static func nice(_ value: Double) -> Double {
        if !(value > 0) { return 5 }
        let power = pow(10, floor(log10(value)))
        for step in [1.0, 2.0, 2.5, 5.0, 10.0] where step * power >= value { return step * power }
        return 10 * power
    }
}

/// Absence and lateness over the period, day by day, week by week or month by month. Time runs left to right.
struct ReportTrend: View {
    @EnvironmentObject private var lang: LanguageStore
    let buckets: [ReportBucket]

    private var rates: [(absence: Double, late: Double)] {
        buckets.map { bucket in
            let found = ReportLogic.totals(bucket)
            return (found.absenceRate ?? 0, found.lateRate ?? 0)
        }
    }

    private var top: Double {
        ReportScale.nice(rates.map { max($0.absence, $0.late) }.max() ?? 0)
    }

    private func label(_ bucket: ReportBucket) -> String {
        lang.language.isArabic ? bucket.label.ar : bucket.label.en
    }

    private var tableRows: [[String]] {
        buckets.enumerated().map { index, bucket in
            let pair = rates[index]
            let absence: String = ReportLogic.number(pair.absence) + "%"
            let late: String = ReportLogic.number(pair.late) + "%"
            return [label(bucket), String(bucket.present), String(bucket.late), String(bucket.absent), absence, late]
        }
    }

    var body: some View {
        ReportFigure(
            title: lang.t("الغياب والتأخر عبر الفترة", "Absence and lateness over time"),
            note: lang.t("كل نقطة هي نسبة من الطلاب الذين رُصدوا في ذلك اليوم أو الأسبوع أو الشهر.", "Each point is a share of the students recorded in that day, week or month."),
            head: [lang.t("الفترة", "Period"), lang.t("حاضر", "Present"), lang.t("متأخر", "Late"), lang.t("غائب", "Absent"), lang.t("نسبة الغياب %", "Absence %"), lang.t("نسبة التأخر %", "Late %")],
            rows: tableRows
        ) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 14) {
                    key(ReportPalette.absent, lang.t("نسبة الغياب", "Absence rate"))
                    key(ReportPalette.late, lang.t("نسبة التأخر", "Late rate"))
                }
                plot
                axis
            }
            .environment(\.layoutDirection, .leftToRight)
        }
    }

    private func key(_ color: Color, _ text: String) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 10, height: 10)
            Text(text).font(.footnote)
        }
    }

    private func point(_ index: Int, _ value: Double, in size: CGSize) -> CGPoint {
        let steps = max(1, buckets.count - 1)
        let x = buckets.count <= 1 ? size.width / 2 : size.width * CGFloat(index) / CGFloat(steps)
        let y = size.height * (1 - CGFloat(value / top))
        return CGPoint(x: x, y: y)
    }

    private func line(_ values: [Double], in size: CGSize) -> Path {
        var path = Path()
        for (index, value) in values.enumerated() {
            let spot = point(index, value, in: size)
            if index == 0 { path.move(to: spot) } else { path.addLine(to: spot) }
        }
        return path
    }

    private var plot: some View {
        HStack(alignment: .top, spacing: 6) {
            VStack(alignment: .trailing) {
                ForEach([4, 3, 2, 1, 0], id: \.self) { step in
                    Text(ReportLogic.number((top * Double(step) / 4 * 10).rounded() / 10) + "%").font(.caption2).foregroundColor(.secondary)
                    if step > 0 { Spacer() }
                }
            }
            .frame(width: 40, height: 150)
            GeometryReader { proxy in
                ZStack {
                    ForEach(0..<5, id: \.self) { step in
                        Path { path in
                            let y = proxy.size.height * CGFloat(step) / 4
                            path.move(to: CGPoint(x: 0, y: y))
                            path.addLine(to: CGPoint(x: proxy.size.width, y: y))
                        }
                        .stroke(Color.secondary.opacity(0.18), lineWidth: 1)
                    }
                    series(rates.map { $0.late }, color: ReportPalette.late, in: proxy.size)
                    series(rates.map { $0.absence }, color: ReportPalette.absent, in: proxy.size)
                }
            }
            .frame(height: 150)
        }
    }

    private func series(_ values: [Double], color: Color, in size: CGSize) -> some View {
        ZStack {
            line(values, in: size).stroke(color, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
            ForEach(Array(values.enumerated()), id: \.offset) { index, value in
                Circle().fill(color).frame(width: 7, height: 7).position(point(index, value, in: size))
            }
        }
    }

    /// The first, the middle and the last label: enough to read the scale without crowding a phone.
    private var axis: some View {
        HStack {
            if let first = buckets.first { Text(label(first)).font(.caption2).foregroundColor(.secondary) }
            Spacer()
            if buckets.count > 2 { Text(label(buckets[buckets.count / 2])).font(.caption2).foregroundColor(.secondary) }
            Spacer()
            if buckets.count > 1, let last = buckets.last { Text(label(last)).font(.caption2).foregroundColor(.secondary) }
        }
        .padding(.leading, 46)
    }
}

/// One column of a column chart.
struct ReportColumn: Identifiable {
    let id: String
    let label: String
    let value: Double
    let text: String
}

/// Columns side by side: absence by weekday (Sunday first) and the students by days of absence. Left to right, as the website draws them.
struct ReportColumns: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    let note: String
    let head: [String]
    let rows: [[String]]
    let columns: [ReportColumn]
    let color: Color

    private var top: Double {
        ReportScale.nice(columns.map { $0.value }.max() ?? 0)
    }

    var body: some View {
        ReportFigure(title: title, note: note, head: head, rows: rows) {
            HStack(alignment: .bottom, spacing: 8) {
                ForEach(columns) { column in
                    VStack(spacing: 4) {
                        Text(column.text).font(.caption2.weight(.semibold)).monospacedDigit()
                        RoundedRectangle(cornerRadius: 4, style: .continuous)
                            .fill(color)
                            .frame(height: max(column.value > 0 ? 3 : 0, 110 * CGFloat(column.value / top)))
                        Text(column.label).font(.caption2).foregroundColor(.secondary).lineLimit(2).multilineTextAlignment(.center).frame(height: 28, alignment: .top)
                    }
                    .frame(maxWidth: .infinity, alignment: .bottom)
                }
            }
            .frame(height: 170, alignment: .bottom)
            .environment(\.layoutDirection, .leftToRight)
        }
    }
}

/// One row of the class or grade ranking.
struct ReportRankRow: Identifiable {
    let id: String
    let label: String
    let counts: ReportCounting
    let students: Int?
}

/// Classes or grades from the worst to the best by one measure: a bar for each, and what is under it.
struct ReportRankBars: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    let note: String
    let measure: RankBy
    let rows: [ReportRankRow]

    private var values: [Double?] {
        rows.map { row in
            let found = ReportLogic.totals(row.counts)
            switch measure {
            case .absenceRate: return found.absenceRate
            case .attendanceRate: return found.attendanceRate
            case .lateRate: return found.lateRate
            }
        }
    }

    private var top: Double {
        measure == .attendanceRate ? 100 : ReportScale.nice(values.map { $0 ?? 0 }.max() ?? 0)
    }

    private var color: Color {
        switch measure {
        case .absenceRate: return ReportPalette.absent
        case .lateRate: return ReportPalette.late
        case .attendanceRate: return ReportPalette.present
        }
    }

    private var measureName: String {
        switch measure {
        case .absenceRate: return lang.t("نسبة الغياب %", "Absence %")
        case .lateRate: return lang.t("نسبة التأخر %", "Late %")
        case .attendanceRate: return lang.t("نسبة الحضور %", "Attendance %")
        }
    }

    private var tableRows: [[String]] {
        rows.enumerated().map { index, row in
            let shown: String = values[index].map { ReportLogic.number($0) + "%" } ?? "—"
            return [row.label, shown, String(row.counts.present), String(row.counts.late), String(row.counts.absent)]
        }
    }

    var body: some View {
        ReportFigure(
            title: title, note: note,
            head: [lang.t("الفصل", "Class"), measureName, lang.t("حاضر", "Present"), lang.t("متأخر", "Late"), lang.t("غائب", "Absent")],
            rows: tableRows
        ) {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                    line(row, value: values[index])
                }
            }
        }
    }

    private func line(_ row: ReportRankRow, value: Double?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(row.label).font(.subheadline)
                Spacer()
                Text(value.map { ReportLogic.rate($0) } ?? "—").font(.subheadline.weight(.semibold)).monospacedDigit()
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(color.opacity(0.16))
                    Capsule().fill(color).frame(width: max(value == nil || value == 0 ? 0 : 4, proxy.size.width * CGFloat((value ?? 0) / top)))
                }
            }
            .frame(height: 8)
            Text(detail(row)).font(.caption).foregroundColor(.secondary)
        }
    }

    private func detail(_ row: ReportRankRow) -> String {
        var text: String = lang.t("حاضر", "Present") + " " + String(row.counts.present)
        text += " • " + lang.t("متأخر", "Late") + " " + String(row.counts.late)
        text += " • " + lang.t("غائب", "Absent") + " " + String(row.counts.absent)
        if let students = row.students { text += " • " + lang.t("الطلاب", "Students") + " " + String(students) }
        return text
    }
}
