import SwiftUI

/// Choose a period: a kind, then which one (back and forth for weeks and months, a term number, or two dates). Used for the period of a report
/// and for the period it is compared with.
struct ReportPeriodPicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @Binding var pick: PeriodPick
    let setup: ReportSetup
    let title: String

    private var period: ReportPeriod? {
        ReportLogic.resolve(pick, today: setup.today, calendar: setup.calendar)
    }

    static func kindName(_ kind: PeriodKind, _ lang: LanguageStore) -> String {
        switch kind {
        case .week: return lang.t("أسبوع", "Week")
        case .month: return lang.t("شهر", "Month")
        case .term: return lang.t("فصل دراسي", "Term")
        case .year: return lang.t("العام الدراسي", "School year")
        case .custom: return lang.t("فترة محددة", "Custom")
        }
    }

    static func text(_ found: ReportPeriod, _ lang: LanguageStore) -> String {
        let range = ReportLogic.formatRange(found.from, found.to)
        return lang.language.isArabic ? found.label.ar + " · " + range.ar : found.label.en + " · " + range.en
    }

    private func setKind(_ kind: PeriodKind) {
        var next = pick
        next.kind = kind
        next.offset = 0
        if kind == .term { next.term = ReportLogic.currentTerm(setup.calendar, today: setup.today) }
        if next.from.isEmpty { next.from = String(setup.today.prefix(8)) + "01" }
        if next.to.isEmpty { next.to = setup.today }
        pick = next
    }

    var body: some View {
        let kind = Binding<PeriodKind>(get: { pick.kind }, set: { setKind($0) })
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title).font(.subheadline.weight(.semibold))
                Spacer()
                Picker(title, selection: kind) {
                    ForEach(PeriodKind.allCases, id: \.self) { Text(ReportPeriodPicker.kindName($0, lang)).tag($0) }
                }
                .pickerStyle(.menu)
            }
            if pick.kind == .week || pick.kind == .month { stepButtons }
            if pick.kind == .term { termPicker }
            if pick.kind == .custom { dateRows }
            if let found = period {
                Text(ReportPeriodPicker.text(found, lang)).font(.subheadline.weight(.bold))
            } else {
                Text(lang.t("هذه الفترة لم تبدأ بعد، أو أن التواريخ غير صحيحة", "This period has not begun, or the dates are not right"))
                    .font(.footnote).foregroundColor(Tone.amber.ink)
            }
        }
    }

    private var stepButtons: some View {
        HStack(spacing: 10) {
            Button { pick.offset -= 1 } label: {
                Label(lang.t("السابق", "Earlier"), systemImage: lang.language.isArabic ? "chevron.right" : "chevron.left")
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            Button { pick.offset = min(0, pick.offset + 1) } label: {
                Label(lang.t("التالي", "Later"), systemImage: lang.language.isArabic ? "chevron.left" : "chevron.right")
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            .disabled(pick.offset >= 0)
        }
    }

    private var termPicker: some View {
        HStack {
            Text(lang.t("الفصل", "Term")).font(.subheadline)
            Spacer()
            Picker(lang.t("الفصل", "Term"), selection: $pick.term) {
                ForEach(Array(setup.calendar.terms.indices), id: \.self) { index in
                    Text(lang.t("الفصل الدراسي ", "Term ") + String(index + 1)).tag(index + 1)
                }
            }
            .pickerStyle(.menu)
        }
    }

    private var dateRows: some View {
        let limit: Date = DateText.date(fromDay: setup.today) ?? Date()
        let from = Binding<Date>(get: { DateText.date(fromDay: pick.from) ?? limit }, set: { pick.from = DateText.day($0) })
        let to = Binding<Date>(get: { DateText.date(fromDay: pick.to) ?? limit }, set: { pick.to = DateText.day($0) })
        return VStack(spacing: 6) {
            DatePicker(lang.t("من", "From"), selection: from, in: ...limit, displayedComponents: .date)
            DatePicker(lang.t("إلى", "To"), selection: to, in: ...limit, displayedComponents: .date)
        }
        .environment(\.calendar, DateText.calendar)
        .environment(\.timeZone, DateText.riyadh)
    }
}
