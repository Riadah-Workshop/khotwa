import SwiftUI

/// The boxes a kind of case asks for (its choices, times and short answers), as the rows of a form section.
/// Used by the single-case form and by the group form, so both ask exactly the same things.
struct CaseAnswerRows: View {
    @EnvironmentObject private var lang: LanguageStore
    @Binding var draft: CaseDraft

    var body: some View {
        ForEach(CaseKinds.fields(for: draft.type).filter { $0.visible(draft.extra) }) { field in
            fieldRow(field)
        }
    }

    @ViewBuilder
    private func fieldRow(_ field: CaseField) -> some View {
        let label: String = lang.language.isArabic ? field.ar : field.en
        let shownLabel: String = field.required ? label + " *" : label
        switch field.kind {
        case .text:
            VStack(alignment: .leading, spacing: 4) {
                Text(shownLabel).font(.footnote).foregroundColor(.secondary)
                TextField("", text: answer(field.key))
            }
        case .time:
            TimeAnswerRow(title: shownLabel, value: answer(field.key), optional: !field.required, day: draft.occurredAt)
        case .choice(let options):
            let shown = options.filter { $0 != "لم يوثق بعد" }
            Picker(shownLabel, selection: answer(field.key)) {
                Text(field.required ? lang.t("اختر", "Choose") : lang.t("لم يوثق بعد", "Not recorded yet")).tag("")
                ForEach(shown, id: \.self) { option in
                    Text(CaseKinds.word(option, lang)).tag(option)
                }
            }
        }
    }

    private func answer(_ key: String) -> Binding<String> {
        Binding(get: { draft.extra[key] ?? "" }, set: { draft.answer(key, $0) })
    }
}

/// A time-of-day answer («21:30»). Optional ones can be left unset.
struct TimeAnswerRow: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    @Binding var value: String
    let optional: Bool
    let day: Date

    var body: some View {
        if value.isEmpty && optional {
            Button {
                value = DateText.clock(Date())
            } label: {
                Label(title, systemImage: "plus.circle")
            }
        } else {
            HStack {
                DatePicker(title, selection: pickerDate, displayedComponents: .hourAndMinute)
                if optional {
                    Button {
                        value = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill").foregroundColor(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(lang.t("إزالة", "Remove"))
                }
            }
        }
    }

    private var pickerDate: Binding<Date> {
        Binding(
            get: { DateText.date(atClock: value, on: day) ?? day },
            set: { value = DateText.clock($0) }
        )
    }
}
