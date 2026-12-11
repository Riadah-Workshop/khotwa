import SwiftUI

/// What the «المقارنات» tab remembers while the person moves between tabs: the kind of comparison, the classes and the student chosen, and the
/// period compared with (nil until the person chooses one, when it is the period before).
@MainActor
final class ReportCompareState: ObservableObject {
    @Published var kind: CompareKind = .classes
    @Published var classes: [String] = []
    @Published var otherPick: PeriodPick?
    @Published var student: ReportPerson?
}

/// «المقارنات»: a class against another, a period against another, or a student against himself.
struct ReportCompareView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ReportStore
    @ObservedObject var state: ReportCompareState
    let setup: ReportSetup
    let pick: PeriodPick
    let mode: String
    let scope: ReportScope
    let period: ReportPeriod?
    let data: ReportData?
    let summary: ReportSummary?

    @State private var choosingClasses = false
    @State private var choosingStudent = false

    private var arabic: Bool { lang.language.isArabic }

    /// A student against himself needs names, which a brief report never has.
    private var kind: CompareKind { state.kind == .student && mode == "brief" ? .classes : state.kind }

    private var second: PeriodPick {
        state.otherPick ?? ReportLogic.defaultOtherPick(pick, today: setup.today)
    }

    private var otherPeriod: ReportPeriod? {
        ReportLogic.resolve(second, today: setup.today, calendar: setup.calendar)
    }

    private var otherItems: [URLQueryItem]? {
        guard kind == .periods, let found = otherPeriod else { return nil }
        return ReportLogic.reportQuery(period: found, mode: mode, scope: scope, setup: setup)
    }

    /// The student's own report for a period: his name only, in a detailed report.
    private func studentItems(_ found: ReportPeriod?) -> [URLQueryItem]? {
        guard kind == .student, let person = state.student, let range = found else { return nil }
        let only = ReportScope(grades: [], classes: [], people: [person])
        return ReportLogic.reportQuery(period: range, mode: "detail", scope: only, setup: setup)
    }

    private var requestKey: String {
        func text(_ items: [URLQueryItem]?) -> String {
            guard let found = items else { return "-" }
            return found.map { $0.name + "=" + ($0.value ?? "") }.joined(separator: "&")
        }
        return text(otherItems) + "|" + text(studentItems(period)) + "|" + text(studentItems(otherPeriod))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            kindPicker
            switch kind {
            case .classes: classesCompare
            case .periods: periodsCompare
            case .student: studentCompare
            }
        }
        .task(id: requestKey) {
            await store.loadSlot(.other, otherItems)
            await store.loadSlot(.studentNow, studentItems(period))
            await store.loadSlot(.studentBefore, studentItems(otherPeriod))
        }
        .sheet(isPresented: $choosingClasses) {
            ReportClassChoiceSheet(state: state, classes: summary?.classes ?? [])
        }
        .sheet(isPresented: $choosingStudent) {
            ReportStudentChoiceSheet(store: store, state: state)
        }
    }

    // MARK: Kind

    private func kindName(_ value: CompareKind) -> String {
        switch value {
        case .classes: return lang.t("فصل مقابل فصل", "Class against class")
        case .periods: return lang.t("فترة مقابل فترة", "Period against period")
        case .student: return lang.t("الطالب مقابل نفسه", "A student against himself")
        }
    }

    private var kindPicker: some View {
        let choices: [CompareKind] = mode == "detail" ? [.classes, .periods, .student] : [.classes, .periods]
        let value = Binding<CompareKind>(get: { kind }, set: { state.kind = $0 })
        return HStack {
            Text(lang.t("نوع المقارنة", "Kind of comparison")).font(.subheadline.weight(.semibold))
            Spacer()
            Picker(lang.t("نوع المقارنة", "Kind of comparison"), selection: value) {
                ForEach(choices, id: \.self) { Text(kindName($0)).tag($0) }
            }
            .pickerStyle(.menu)
        }
        .card()
    }

    // MARK: A delta

    private func chip(_ delta: ReportDelta) -> some View {
        let tone: Tone = delta.direction == .better ? .green : delta.direction == .worse ? .red : .slate
        return Pill(text: ReportLogic.deltaChip(delta, arabic: arabic), tone: tone)
    }

    private func periodName(_ found: ReportPeriod?) -> String {
        guard let value = found else { return "" }
        return arabic ? value.label.ar : value.label.en
    }

    private func heading(_ title: String, _ detail: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.headline)
            if let text = detail { Text(text).font(.footnote).foregroundColor(.secondary) }
        }
    }

    private func loading() -> some View {
        HStack(spacing: 8) {
            ProgressView()
            Text(lang.t("جارٍ التحميل…", "Loading…")).font(.footnote).foregroundColor(.secondary)
        }
    }

    private func notice(_ text: String, tone: Tone) -> some View {
        Text(text)
            .font(.subheadline).foregroundColor(tone.ink)
            .frame(maxWidth: .infinity, alignment: .leading).padding(12)
            .background(tone.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func periodSeries(_ before: ReportPeriod) -> [ReportSeries] {
        let names = ReportLogic.periodSeriesNames(before: before, now: period, arabic: arabic)
        return names.enumerated().map { ReportSeries(id: $0.offset, name: $0.element) }
    }

    private func groups(_ totals: [ReportTotals]) -> [ReportGroup] {
        ReportLogic.measureGroups(totals).enumerated().map { entry in
            ReportGroup(id: String(entry.offset), label: arabic ? entry.element.label.ar : entry.element.label.en, values: entry.element.values)
        }
    }

    private var currentPeriodText: String {
        guard let found = period else { return "" }
        return ReportPeriodPicker.text(found, lang)
    }

    private var comparisonDetail: String {
        let start: String = lang.t("تُقارَن الفترة الحالية (", "The current period (")
        let end: String = lang.t(") بهذه الفترة، بالاختيار نفسه من الصفوف والفصول.", ") against this one, with the same grades and classes.")
        return start + currentPeriodText + end
    }

    private var studentDetail: String {
        let start: String = lang.t("تُقارَن فترته الحالية (", "His current period (")
        let end: String = lang.t(") بفترة المقارنة أدناه.", ") against the comparison period below.")
        return start + currentPeriodText + end
    }

    private var comparisonPeriodCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            heading(lang.t("فترة المقارنة", "The period to compare with"), comparisonDetail)
            ReportPeriodPicker(pick: Binding<PeriodPick>(get: { second }, set: { state.otherPick = $0 }), setup: setup, title: lang.t("فترة المقارنة", "Comparison period"))
        }
        .card()
    }

    // MARK: Class against class

    private var chosenClasses: [ReportClass] {
        let all: [ReportClass] = summary?.classes ?? []
        return state.classes.compactMap { key in all.first(where: { ReportLogic.classKey($0.grade, $0.classroom) == key }) }
    }

    private var chosenText: String {
        if state.classes.isEmpty { return lang.t("اختر الفصول", "Choose classes") }
        let names: [String] = state.classes.map { $0.replacingOccurrences(of: "|", with: " / ") }
        return names.joined(separator: "، ")
    }

    @ViewBuilder
    private var classesCompare: some View {
        if let figures = summary, figures.totals.recorded > 0 {
            VStack(alignment: .leading, spacing: 10) {
                heading(
                    lang.t("اختر من فصلين إلى أربعة فصول", "Choose two to four classes"),
                    lang.t("الفصول التي لها رصد في الفترة والاختيار الحاليين.", "The classes recorded in the current period and selection."))
                HStack {
                    Pill(text: chosenText, tone: .teal)
                    Spacer()
                    Button(lang.t("اختيار", "Choose")) { choosingClasses = true }.buttonStyle(SoftButtonStyle(tone: .teal))
                }
            }
            .card()
            if state.classes.count >= 2 {
                classesChart
            } else {
                notice(lang.t("اختر فصلين على الأقل لرؤية المقارنة.", "Choose at least two classes to see the comparison."), tone: .blue)
            }
        } else {
            EmptyState(icon: "chart.bar", title: lang.t("لا توجد بيانات في هذه الفترة لمقارنتها.", "There is nothing in this period to compare."))
        }
    }

    @ViewBuilder
    private var classesChart: some View {
        let chosen = chosenClasses
        if !chosen.isEmpty {
            let series: [ReportSeries] = chosen.enumerated().map { ReportSeries(id: $0.offset, name: $0.element.grade + " / " + $0.element.classroom) }
            let rates: [ReportTotals] = chosen.map { ReportLogic.totals($0) }
            ReportGroupedBars(
                title: lang.t("الفصول المختارة", "The chosen classes"),
                note: lang.t("نسبة الحضور والغياب والتأخر لكل فصل في الفترة نفسها.", "Attendance, absence and lateness rates of each class over the same period."),
                series: series, groups: groups(rates))
        }
    }

    // MARK: Period against period

    @ViewBuilder
    private var periodsCompare: some View {
        comparisonPeriodCard
        let slot = store.slot(.other)
        if let message = slot.error { notice(message, tone: .red) }
        if let before = otherPeriod {
            if let report = data, let loaded = slot.data, let figures = summary {
                periodsResult(before: before, report: report, loaded: loaded, figures: figures)
                    .opacity(slot.loading ? 0.5 : 1)
            } else if slot.error == nil && period != nil {
                loading()
            }
        } else {
            notice(lang.t("فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.", "The comparison period has not begun, or its dates are not right."), tone: .amber)
        }
    }

    @ViewBuilder
    private func periodsResult(before: ReportPeriod, report: ReportData, loaded: ReportData, figures: ReportSummary) -> some View {
        let earlier = ReportLogic.summarize(loaded)
        let delta = ReportLogic.compare(earlier.totals, figures.totals)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(lang.t("كيف تغيّر الغياب؟", "How did absence change?")).font(.headline)
                Spacer()
                chip(delta)
            }
            Text(ReportLogic.periodsSentence(delta, arabic: arabic)).font(.subheadline).foregroundColor(.secondary)
        }
        .card()
        ReportGroupedBars(
            title: lang.t("الفترتان معاً", "The two periods together"), note: nil,
            series: periodSeries(before), groups: groups([delta.before, delta.after]))
        let byClass = ReportLogic.compareClasses(before: loaded.classes, after: report.classes)
        if !byClass.isEmpty { classChanges(byClass) }
    }

    private func classChanges(_ rows: [ReportClassDelta]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading(
                lang.t("الفصول: من تحسّن ومن تراجع", "Classes: who improved and who slipped"),
                lang.t("الفصول التي رُصدت في الفترتين، الأسوأ أولاً.", "Classes recorded in both periods, worst first."))
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in classChangeRow(row) }
        }
        .card()
    }

    private func classChangeRow(_ row: ReportClassDelta) -> some View {
        let before: String = ReportLogic.rate(row.delta.before.absenceRate)
        let after: String = ReportLogic.rate(row.delta.after.absenceRate)
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(row.grade + " / " + row.classroom).font(.subheadline.weight(.semibold))
                Spacer()
                chip(row.delta)
            }
            Text(lang.t("الغياب قبل", "Absence before") + " " + before + " • " + lang.t("الآن", "now") + " " + after)
                .font(.footnote).foregroundColor(.secondary)
        }
        .padding(.vertical, 4)
    }

    // MARK: A student against himself

    @ViewBuilder
    private var studentCompare: some View {
        VStack(alignment: .leading, spacing: 10) {
            heading(lang.t("اختر الطالب", "Choose the student"), nil)
            HStack {
                if let person = state.student {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(person.name).font(.subheadline.weight(.semibold))
                        Text(person.grade + " / " + person.classroom).font(.footnote).foregroundColor(.secondary)
                    }
                } else {
                    Text(lang.t("لم يُختر طالب بعد", "No student chosen yet")).font(.subheadline).foregroundColor(.secondary)
                }
                Spacer()
                Button(lang.t("ابحث بالاسم", "Search by name")) { choosingStudent = true }.buttonStyle(SoftButtonStyle(tone: .teal))
            }
            Text(studentDetail).font(.footnote).foregroundColor(.secondary)
            ReportPeriodPicker(pick: Binding<PeriodPick>(get: { second }, set: { state.otherPick = $0 }), setup: setup, title: lang.t("فترة المقارنة", "Comparison period"))
        }
        .card()
        studentResult
    }

    @ViewBuilder
    private var studentResult: some View {
        let now = store.slot(.studentNow)
        let then = store.slot(.studentBefore)
        if let person = state.student {
            if let before = otherPeriod {
                if let current = now.data, let past = then.data {
                    studentDelta(person, before: before, now: current, then: past)
                } else if let message = now.error ?? then.error {
                    notice(message, tone: .red)
                } else {
                    loading()
                }
            } else {
                notice(lang.t("فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.", "The comparison period has not begun, or its dates are not right."), tone: .amber)
            }
        } else {
            notice(lang.t("اختر طالباً لرؤية مقارنته بنفسه.", "Choose a student to see him against himself."), tone: .blue)
        }
    }

    @ViewBuilder
    private func studentDelta(_ person: ReportPerson, before: ReportPeriod, now: ReportData, then: ReportData) -> some View {
        let after = ReportLogic.summarize(now).totals
        let earlier = ReportLogic.summarize(then).totals
        let delta = ReportLogic.compare(earlier, after)
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(person.name).font(.headline)
                    Text(person.grade + " / " + person.classroom).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
                chip(delta)
            }
            Text(ReportLogic.studentSentence(delta, arabic: arabic)).font(.subheadline).foregroundColor(.secondary)
        }
        .card()
        ReportGroupedBars(
            title: lang.t("الطالب في الفترتين", "The student in both periods"), note: nil,
            series: periodSeries(before), groups: groups([delta.before, delta.after]))
    }
}

// MARK: Sheets

/// Two to four of the classes recorded in the period, to put side by side.
struct ReportClassChoiceSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var state: ReportCompareState
    let classes: [ReportClass]

    private func toggle(_ key: String) {
        if let index = state.classes.firstIndex(of: key) {
            state.classes.remove(at: index)
        } else if state.classes.count < ReportLogic.comparedClassesMax {
            state.classes.append(key)
        }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(Array(classes.enumerated()), id: \.offset) { _, row in
                    let key: String = ReportLogic.classKey(row.grade, row.classroom)
                    let chosen = state.classes.contains(key)
                    let full = state.classes.count >= ReportLogic.comparedClassesMax && !chosen
                    Button { toggle(key) } label: {
                        HStack {
                            Text(row.grade + " / " + row.classroom).foregroundColor(full ? .secondary : .primary)
                            Spacer()
                            if chosen { Image(systemName: "checkmark").foregroundColor(Tone.green.ink) }
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(full)
                }
            }
            .navigationTitle(lang.t("الفصول المقارَنة", "Classes to compare"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("مسح الاختيار", "Clear")) { state.classes = [] }.disabled(state.classes.isEmpty)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("تم", "Done")) { dismiss() }
                }
            }
        }
    }
}

/// One active student, found by name (two letters at least).
struct ReportStudentChoiceSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ReportStore
    @ObservedObject var state: ReportCompareState
    @State private var text = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField(lang.t("اكتب حرفين أو أكثر", "Type two letters or more"), text: $text)
                }
                Section {
                    ForEach(store.found) { person in
                        Button {
                            state.student = person
                            dismiss()
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(person.name).foregroundColor(.primary)
                                Text(person.grade + " / " + person.classroom).font(.footnote).foregroundColor(.secondary)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .navigationTitle(lang.t("ابحث بالاسم", "Search by name"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { dismiss() }
                }
            }
            .task(id: text) { await store.search(text) }
        }
    }
}
