import SwiftUI

/// «التقويم الدراسي»: the school year and its terms, which the term and school-year reports use. The default is an approximation until the
/// school saves its own. Saving changes the reports at once.
struct ReportCalendarView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ReportStore
    let setup: ReportSetup

    @State private var draft: CalendarDraft?
    @State private var saved = false
    @State private var problem: String?

    private var arabic: Bool { lang.language.isArabic }
    private var current: CalendarDraft { draft ?? CalendarDraft(setup.calendar) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(lang.t("التقويم الدراسي", "The school calendar")).font(.headline)
                Text(lang.t("تستخدمه تقارير «الفصل الدراسي» و«العام الدراسي».", "Used by the term and school-year reports."))
                    .font(.footnote).foregroundColor(.secondary)
            }
            if !setup.custom { approximate }
            spanCard(title: lang.t("العام الدراسي", "School year"), from: yearFrom, to: yearTo)
            ForEach(Array(current.terms.indices), id: \.self) { index in
                spanCard(title: lang.t("الفصل الدراسي ", "Term ") + String(index + 1), from: termFrom(index), to: termTo(index))
            }
            feedback
            actions
        }
        .alert(lang.t("تعذر الحفظ", "Could not save"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسناً", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    // MARK: Parts

    private var approximate: some View {
        Label(ReportLogic.approximateCalendarText(stale: setup.stale, arabic: arabic), systemImage: "exclamationmark.triangle.fill")
            .font(.footnote).foregroundColor(Tone.amber.ink)
            .frame(maxWidth: .infinity, alignment: .leading).padding(12)
            .background(Tone.amber.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func spanCard(title: String, from: Binding<Date>, to: Binding<Date>) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.subheadline.weight(.semibold))
            DatePicker(lang.t("من", "From"), selection: from, displayedComponents: .date)
            DatePicker(lang.t("إلى", "To"), selection: to, displayedComponents: .date)
        }
        .environment(\.calendar, DateText.calendar)
        .environment(\.timeZone, DateText.riyadh)
        .disabled(store.savingCalendar)
        .card()
    }

    @ViewBuilder
    private var feedback: some View {
        if let text = problem {
            Label(text, systemImage: "exclamationmark.triangle.fill")
                .font(.footnote).foregroundColor(Tone.red.ink)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Tone.red.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        if saved {
            Label(lang.t("تم الحفظ. الفترات الجديدة تظهر الآن في التقارير.", "Saved. The new periods are now in the reports."), systemImage: "checkmark.circle.fill")
                .font(.footnote).foregroundColor(Tone.green.ink)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Tone.green.soft).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    private var actions: some View {
        VStack(spacing: 10) {
            Button { Task { await save() } } label: {
                HStack {
                    if store.savingCalendar { ProgressView() }
                    Text(lang.t("حفظ التقويم", "Save the calendar"))
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(store.savingCalendar || draft == nil)
            Button { Task { await reset() } } label: {
                Text(lang.t("العودة إلى التقويم التقريبي", "Back to the approximate calendar")).frame(maxWidth: .infinity)
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            .disabled(store.savingCalendar || !setup.custom)
        }
    }

    // MARK: Editing

    private func day(_ text: String) -> Date {
        DateText.date(fromDay: text) ?? Date()
    }

    private func edit(_ change: @escaping (inout CalendarDraft) -> Void) {
        var next = current
        change(&next)
        draft = next
        saved = false
        problem = nil
    }

    private var yearFrom: Binding<Date> {
        Binding<Date>(get: { day(current.year.from) }, set: { value in edit { $0.year.from = DateText.day(value) } })
    }

    private var yearTo: Binding<Date> {
        Binding<Date>(get: { day(current.year.to) }, set: { value in edit { $0.year.to = DateText.day(value) } })
    }

    private func termFrom(_ index: Int) -> Binding<Date> {
        Binding<Date>(
            get: { index < current.terms.count ? day(current.terms[index].from) : Date() },
            set: { value in edit { if index < $0.terms.count { $0.terms[index].from = DateText.day(value) } } })
    }

    private func termTo(_ index: Int) -> Binding<Date> {
        Binding<Date>(
            get: { index < current.terms.count ? day(current.terms[index].to) : Date() },
            set: { value in edit { if index < $0.terms.count { $0.terms[index].to = DateText.day(value) } } })
    }

    private func save() async {
        let calendar = current.calendar
        if let wrong = ReportLogic.checkCalendar(calendar) {
            problem = ReportLogic.calendarProblemText(wrong, arabic: arabic)
            saved = false
            return
        }
        if await store.saveCalendar(calendar) {
            draft = nil
            saved = true
        }
    }

    private func reset() async {
        problem = nil
        if await store.resetCalendar() {
            draft = nil
            saved = true
        }
    }
}
