import SwiftUI

/// The period of a student report: the school year, a term, a month, a week or two dates. The same periods the attendance reports have, taken from
/// the school's own calendar (the server works the dates out; this only shows which one is chosen and moves it).
struct StudentReportPeriodBar: View {
    @EnvironmentObject private var lang: LanguageStore
    @Binding var pick: PeriodPick
    let today: String
    let calendar: ReportCalendar?

    private var items: [ChipItem<PeriodKind>] {
        StudentReportQuery.kinds.map { ChipItem(id: $0, label: ReportPeriodPicker.kindName($0, lang)) }
    }

    private func choose(_ kind: PeriodKind) {
        var next = pick
        next.kind = kind
        next.offset = 0
        if kind == .term, let calendar = calendar { next.term = ReportLogic.currentTerm(calendar, today: today) }
        if kind == .term, calendar == nil, next.term < 1 { next.term = 1 }
        if kind == .custom {
            if next.from.isEmpty { next.from = String(today.prefix(8)) + "01" }
            if next.to.isEmpty { next.to = today }
        }
        pick = next
    }

    var body: some View {
        let kind = Binding<PeriodKind>(get: { pick.kind }, set: { choose($0) })
        return VStack(alignment: .leading, spacing: 10) {
            ChipBar(items: items, selection: kind)
                .padding(.horizontal, -16)
            if pick.kind == .week || pick.kind == .month { stepButtons }
            if pick.kind == .term { termPicker }
            if pick.kind == .custom { dateRows }
        }
    }

    private var stepButtons: some View {
        let arabic: Bool = lang.language.isArabic
        let limit: Int = pick.kind == .month ? StudentReportQuery.monthsBack : StudentReportQuery.weeksBack
        return HStack(spacing: 10) {
            Button { pick = StudentReportQuery.step(pick, by: -1) } label: {
                Label(lang.t("السابق", "Earlier"), systemImage: arabic ? "chevron.right" : "chevron.left")
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            .disabled(pick.offset <= -limit)
            Button { pick = StudentReportQuery.step(pick, by: 1) } label: {
                Label(lang.t("التالي", "Later"), systemImage: arabic ? "chevron.left" : "chevron.right")
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            .disabled(pick.offset >= 0)
        }
    }

    private var termPicker: some View {
        let count: Int = max(1, calendar?.terms.count ?? 2)
        return HStack {
            Text(lang.t("الفصل", "Term")).font(.subheadline)
            Spacer()
            Picker(lang.t("الفصل", "Term"), selection: $pick.term) {
                ForEach(1...count, id: \.self) { number in
                    Text(lang.t("الفصل الدراسي ", "Term ") + String(number)).tag(number)
                }
            }
            .pickerStyle(.menu)
        }
    }

    private var dateRows: some View {
        let limit: Date = DateText.date(fromDay: today) ?? Date()
        let from = Binding<Date>(get: { DateText.date(fromDay: pick.from) ?? limit }, set: { pick.from = DateText.day($0) })
        let to = Binding<Date>(get: { DateText.date(fromDay: pick.to) ?? limit }, set: { pick.to = DateText.day($0) })
        return VStack(spacing: 6) {
            DatePicker(lang.t("من", "From"), selection: from, in: ...limit, displayedComponents: .date)
            DatePicker(lang.t("إلى", "To"), selection: to, in: ...limit, displayedComponents: .date)
            if !StudentReportQuery.ready(pick) {
                Text(lang.t("اختر يومين بالترتيب: من ثم إلى.", "Choose two days in order: From, then To."))
                    .font(.footnote)
                    .foregroundColor(Tone.amber.ink)
            }
        }
        .environment(\.calendar, DateText.calendar)
        .environment(\.timeZone, DateText.riyadh)
    }
}
