import SwiftUI

/// «تقارير الحضور والغياب»: statistics and charts for a week, a month, a term, the school year or any two dates; the whole school, grades,
/// classes or chosen students; detailed (with names) or brief (counts only). The route sends counts; the figures are worked out here as on the website.
struct AttendanceReportScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ReportStore
    let school: String

    @State private var pick = PeriodPick()
    @State private var mode = "detail"
    @State private var scope = ReportScope()
    @State private var tab = "overview"
    @State private var measure: RankBy = .absenceRate
    @State private var filter = ""
    @State private var showAll = false
    @State private var choosing = false
    @StateObject private var compare = ReportCompareState()

    private let studentRows = 60

    private var period: ReportPeriod? {
        guard let setup = store.setup else { return nil }
        return ReportLogic.resolve(pick, today: setup.today, calendar: setup.calendar)
    }

    /// Changes whenever the report on screen has to be asked for again.
    private var requestKey: String {
        guard let setup = store.setup, let found = period else { return "none" }
        let items = ReportLogic.reportQuery(period: found, mode: mode, scope: scope, setup: setup)
        return items.map { $0.name + "=" + ($0.value ?? "") }.joined(separator: "&")
    }

    private var effectiveTab: String { tab == "students" && mode == "brief" ? "overview" : tab }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let setup = store.setup {
                    controls(setup)
                    status
                    tabBar
                    content(setup)
                } else if store.loading {
                    ProgressView().frame(maxWidth: .infinity).padding(40)
                } else if let message = store.loadError {
                    LoadFailure(message: message) { Task { await store.loadSetup() } }
                }
            }
            .padding(16)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("تقارير الحضور والغياب", "Attendance and absence reports"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { shareItem }
        .task { if store.setup == nil { await store.loadSetup() } }
        .task(id: requestKey) { await refresh() }
        .onChange(of: lang.language) { _ in store.rebuildExports() }
        .onChange(of: store.setup?.calendar) { _ in keepTermInRange() }
        .sheet(isPresented: $choosing) {
            ReportScopeSheet(store: store, scope: $scope, mode: mode)
        }
    }

    private func refresh() async {
        guard let setup = store.setup, let found = period else {
            store.clearReport()
            return
        }
        await store.loadReport(ReportLogic.reportQuery(period: found, mode: mode, scope: scope, setup: setup))
    }

    /// A saved calendar can have fewer terms than the one that was chosen from.
    private func keepTermInRange() {
        guard let setup = store.setup, pick.term > setup.calendar.terms.count else { return }
        pick.term = ReportLogic.currentTerm(setup.calendar, today: setup.today)
    }

    // MARK: Share

    private var summary: ReportSummary? {
        store.report.map { ReportLogic.summarize($0) }
    }

    @ToolbarContentBuilder
    private var shareItem: some ToolbarContent {
        ToolbarItem(placement: .primaryAction) {
            if let found = period, let data = store.report, let figures = summary, figures.totals.recorded > 0 {
                Menu {
                    ShareLink(item: shareText(found, data, figures)) {
                        Label(lang.t("مشاركة التقرير", "Share the report"), systemImage: "text.alignleft")
                    }
                    ForEach(store.exports) { file in
                        ShareLink(item: file.url) {
                            Label(file.id == "students" ? lang.t("تصدير الطلاب", "Export students") : lang.t("تصدير الفصول", "Export classes"), systemImage: "tablecells")
                        }
                    }
                } label: {
                    Image(systemName: "square.and.arrow.up")
                }
                .accessibilityLabel(lang.t("مشاركة وتصدير", "Share and export"))
            }
        }
    }

    private func shareText(_ found: ReportPeriod, _ data: ReportData, _ figures: ReportSummary) -> String {
        let scopeName: String = ReportLogic.scopeText(scope, mode: mode, arabic: lang.language.isArabic)
        return ReportShare.text(school: school, period: found, scope: scopeName, brief: mode == "brief", summary: figures, report: data, lang)
    }

    // MARK: Controls

    private func controls(_ setup: ReportSetup) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(lang.t("إحصاءات ورسوم بيانية لأي فترة، مع مقارنات بين الفصول والفترات والطلاب.", "Statistics and charts for any period, with comparisons between classes, periods and students."))
                .font(.footnote).foregroundColor(.secondary)
            ReportPeriodPicker(pick: $pick, setup: setup, title: lang.t("الفترة", "Period"))
            Divider()
            scopeControls
            Divider()
            modeControls
        }
        .card()
    }

    private var scopeControls: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(lang.t("الصفوف", "Grades")).font(.subheadline.weight(.semibold))
                Spacer()
                Button(lang.t("اختيار", "Choose")) { choosing = true }
                    .buttonStyle(SoftButtonStyle(tone: .teal))
            }
            Pill(text: ReportLogic.scopeText(scope, mode: mode, arabic: lang.language.isArabic), tone: .teal)
        }
    }

    private var modeControls: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(lang.t("نوع التقرير", "Kind of report")).font(.subheadline.weight(.semibold))
            Picker(lang.t("نوع التقرير", "Kind of report"), selection: $mode) {
                Text(lang.t("تفصيلي (بالأسماء)", "Detailed (with names)")).tag("detail")
                Text(lang.t("مختصر (بلا أسماء)", "Brief (no names)")).tag("brief")
            }
            .pickerStyle(.segmented)
            if mode == "brief" {
                Text(lang.t("لا تصل أسماء الطلاب إلى هذه الصفحة إطلاقاً في التقرير المختصر. أعداد ورسوم فقط.", "Student names never reach this page in a brief report. Counts and charts only."))
                    .font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    // MARK: Status and tabs

    @ViewBuilder
    private var status: some View {
        if store.refreshing {
            HStack(spacing: 8) {
                ProgressView()
                Text(lang.t("جارٍ التحديث…", "Updating…")).font(.footnote).foregroundColor(.secondary)
            }
        }
        if let message = store.reportError {
            Label(message, systemImage: "exclamationmark.triangle.fill")
                .font(.footnote).foregroundColor(Tone.red.ink)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Tone.red.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        if period == nil {
            Label(lang.t("اختر فترة بدأت بالفعل بتواريخ صحيحة.", "Choose a period that has begun, with valid dates."), systemImage: "calendar.badge.exclamationmark")
                .font(.footnote).foregroundColor(Tone.amber.ink)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Tone.amber.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    private var tabBar: some View {
        var items: [ChipItem<String>] = [ChipItem(id: "overview", label: lang.t("نظرة عامة", "Overview")), ChipItem(id: "compare", label: lang.t("المقارنات", "Comparisons"))]
        if mode == "detail" { items.append(ChipItem(id: "students", label: lang.t("الطلاب", "Students"))) }
        items.append(ChipItem(id: "calendar", label: lang.t("التقويم الدراسي", "School calendar")))
        return ChipBar(items: items, selection: $tab)
            .padding(.horizontal, -16)
    }

    // MARK: Results

    @ViewBuilder
    private func content(_ setup: ReportSetup) -> some View {
        if effectiveTab == "calendar" {
            ReportCalendarView(store: store, setup: setup)
        } else if effectiveTab == "compare" {
            ReportCompareView(store: store, state: compare, setup: setup, pick: pick, mode: mode, scope: scope, period: period, data: store.report, summary: summary)
                .opacity(store.refreshing ? 0.5 : 1)
        } else {
            results
        }
    }

    @ViewBuilder
    private var results: some View {
        if let data = store.report, let figures = summary {
            Group {
                if figures.totals.recorded == 0 {
                    EmptyState(icon: "chart.bar", title: lang.t("لا يوجد حضور أو غياب مرصود في هذه الفترة والاختيار.", "No attendance was recorded in this period and selection."))
                } else if effectiveTab == "students" {
                    studentsTab(data)
                } else {
                    overview(data, figures)
                }
            }
            .opacity(store.refreshing ? 0.5 : 1)
        } else if store.reportError == nil && period != nil {
            EmptyState(icon: "chart.bar", title: lang.t("اختر الفترة لعرض التقرير.", "Choose a period to see the report."))
        }
    }

    private func overview(_ data: ReportData, _ figures: ReportSummary) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            tiles(figures)
            notes(figures)
            ReportSplitBar(totals: figures.totals)
            ReportTrend(buckets: figures.buckets)
            weekdayChart(figures)
            bandsChart(data)
            if figures.grades.count > 1 { gradeBars(figures) }
            classBars(figures)
        }
    }

    private func tiles(_ figures: ReportSummary) -> some View {
        let totals = figures.totals
        let columns = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]
        return LazyVGrid(columns: columns, spacing: 10) {
            StatTile(value: ReportLogic.rate(totals.attendanceRate), label: lang.t("نسبة الحضور", "Attendance rate"), tone: .green, icon: "checkmark.circle.fill")
            StatTile(value: ReportLogic.rate(totals.absenceRate), label: lang.t("نسبة الغياب", "Absence rate"), tone: .red, icon: "xmark.circle.fill")
            StatTile(value: String(totals.late), label: lang.t("حضر متأخراً", "Came late"), tone: .blue, icon: "clock.fill")
            StatTile(value: String(figures.studentsWithAbsence), label: lang.t("طلاب غابوا مرة على الأقل", "Students absent at least once"), tone: .violet, icon: "person.2.fill")
            StatTile(value: String(figures.schoolDays), label: lang.t("أيام دراسية مرصودة", "School days recorded"), tone: .slate, icon: "calendar")
        }
    }

    private func noteTone(_ tone: InsightTone) -> Tone {
        switch tone {
        case .good: return .green
        case .warn: return .amber
        case .info: return .blue
        }
    }

    @ViewBuilder
    private func notes(_ figures: ReportSummary) -> some View {
        if !figures.notes.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionHeader(title: lang.t("ملاحظات على الأرقام", "Notes on the numbers"))
                ForEach(figures.notes, id: \.id) { note in
                    let tone = noteTone(note.tone)
                    Text(lang.language.isArabic ? note.text.ar : note.text.en)
                        .font(.subheadline)
                        .foregroundColor(tone.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(tone.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
            }
        }
    }

    private func weekdayChart(_ figures: ReportSummary) -> some View {
        let arabic = lang.language.isArabic
        let columns: [ReportColumn] = figures.weekdays.map { row in
            let rate = ReportLogic.totals(row).absenceRate ?? 0
            return ReportColumn(id: String(row.weekday), label: arabic ? row.name.ar : row.name.en, value: rate, text: ReportLogic.number(rate) + "%")
        }
        let rows: [[String]] = figures.weekdays.map { row in
            let rate = ReportLogic.totals(row).absenceRate
            let shown: String = rate.map { ReportLogic.number($0) + "%" } ?? "—"
            return [arabic ? row.name.ar : row.name.en, shown, String(row.absent), String(row.days)]
        }
        return ReportColumns(
            title: lang.t("الغياب بحسب أيام الأسبوع", "Absence by day of the week"),
            note: lang.t("نسبة الغياب في كل يوم من أيام الأسبوع.", "Absence rate on each weekday."),
            head: [lang.t("اليوم", "Day"), lang.t("نسبة الغياب %", "Absence %"), lang.t("غائب", "Absent"), lang.t("أيام دراسية", "School days")],
            rows: rows, columns: columns, color: ReportPalette.absent)
    }

    private func bandsChart(_ data: ReportData) -> some View {
        let arabic = lang.language.isArabic
        let everyone = data.bands.reduce(0) { $0 + $1.count }
        let columns: [ReportColumn] = data.bands.map { band in
            ReportColumn(id: band.id, label: arabic ? band.label.ar : band.label.en, value: Double(band.count), text: String(band.count))
        }
        let rows: [[String]] = data.bands.map { band in
            let share: String = ReportLogic.percent(band.count, everyone).map { ReportLogic.number($0) + "%" } ?? "—"
            return [arabic ? band.label.ar : band.label.en, String(band.count), share]
        }
        return ReportColumns(
            title: lang.t("الطلاب بحسب عدد أيام الغياب", "Students by days of absence"),
            note: lang.t("كم طالباً لم يغب، وكم غاب قليلاً، وكم غاب كثيراً. أعداد فقط.", "How many students missed none, a few, or many days. Numbers only."),
            head: [lang.t("أيام الغياب", "Days of absence"), lang.t("الطلاب", "Students"), lang.t("النسبة", "Share")],
            rows: rows, columns: columns, color: ReportPalette.absent)
    }

    private func gradeBars(_ figures: ReportSummary) -> some View {
        let ranked = ReportLogic.rank(figures.grades, by: .absenceRate)
        let rows: [ReportRankRow] = ranked.map { ReportRankRow(id: $0.row.grade, label: $0.row.grade, counts: $0.row, students: nil) }
        return ReportRankBars(
            title: lang.t("الصفوف", "Grades"), note: lang.t("نسبة الغياب في كل صف.", "Absence rate in each grade."),
            measure: .absenceRate, rows: rows)
    }

    private func measureName(_ by: RankBy) -> String {
        switch by {
        case .absenceRate: return lang.t("نسبة الغياب (الأعلى أولاً)", "Absence rate (highest first)")
        case .lateRate: return lang.t("نسبة التأخر (الأعلى أولاً)", "Late rate (highest first)")
        case .attendanceRate: return lang.t("نسبة الحضور (الأقل أولاً)", "Attendance rate (lowest first)")
        }
    }

    private func classBars(_ figures: ReportSummary) -> some View {
        let ranked = ReportLogic.rank(figures.classes, by: measure)
        let rows: [ReportRankRow] = ranked.map { item in
            ReportRankRow(id: ReportLogic.classKey(item.row.grade, item.row.classroom), label: item.row.grade + " / " + item.row.classroom, counts: item.row, students: item.row.students)
        }
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(lang.t("رتّب الفصول بحسب", "Rank classes by")).font(.subheadline.weight(.semibold))
                Spacer()
                Picker(lang.t("رتّب الفصول بحسب", "Rank classes by"), selection: $measure) {
                    ForEach([RankBy.absenceRate, RankBy.lateRate, RankBy.attendanceRate], id: \.self) { Text(measureName($0)).tag($0) }
                }
                .pickerStyle(.menu)
            }
            ReportRankBars(
                title: lang.t("الفصول", "Classes"), note: lang.t("كل فصل بنسبة من رُصد فيه.", "Each class as a share of those recorded in it."),
                measure: measure, rows: rows)
        }
    }

    // MARK: Students

    private func studentsTab(_ data: ReportData) -> some View {
        guard let all = data.students else {
            return AnyView(EmptyState(icon: "person.2", title: lang.t("لا توجد بيانات.", "No data.")))
        }
        let needle = filter.trimmed
        let matching: [ReportStudent] = all.filter { needle.isEmpty || $0.name.contains(needle) }
        let list = ReportLogic.sortStudents(matching, by: .absent)
        let shown: [ReportStudent] = showAll ? list : Array(list.prefix(studentRows))
        return AnyView(
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: lang.t("الطلاب بحسب أيام الغياب", "Students by days of absence"), detail: String(list.count) + " " + lang.t("طالباً. الأكثر غياباً أولاً.", "student(s), most absent first."))
                TextField(lang.t("بحث بالاسم", "Search by name"), text: $filter)
                    .textFieldStyle(.roundedBorder)
                    .onChange(of: filter) { _ in showAll = false }
                ForEach(shown) { student in studentCard(student) }
                if list.count > shown.count {
                    Button(lang.t("عرض الكل", "Show all") + " (" + String(list.count) + ")") { showAll = true }
                        .buttonStyle(SoftButtonStyle(tone: .slate))
                }
            }
        )
    }

    /// «قارنه بنفسه»: opens the comparison of this student in the period against the period before.
    private func compareWithHimself(_ student: ReportStudent) {
        compare.student = ReportPerson(id: student.id, name: student.name, grade: student.grade, classroom: student.classroom)
        compare.kind = .student
        tab = "compare"
    }

    private func studentCard(_ student: ReportStudent) -> some View {
        let rate = ReportLogic.rate(ReportLogic.totals(student).absenceRate)
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(student.name).font(.subheadline.weight(.semibold))
                Spacer()
                Text(rate).font(.subheadline.weight(.bold)).foregroundColor(Tone.red.ink).monospacedDigit()
            }
            Text(student.grade + " / " + student.classroom).font(.footnote).foregroundColor(.secondary)
            HStack(spacing: 8) {
                Pill(text: lang.t("حاضر", "Present") + " " + String(student.present), tone: .green)
                Pill(text: lang.t("متأخر", "Late") + " " + String(student.late), tone: .blue)
                Pill(text: lang.t("غائب", "Absent") + " " + String(student.absent), tone: .red)
            }
            Button { compareWithHimself(student) } label: {
                Label(lang.t("قارنه بنفسه", "Against himself"), systemImage: "arrow.left.arrow.right")
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}
