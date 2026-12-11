import SwiftUI

/// The case form: a new case (any of the nine kinds) or an edit. Opens as a sheet; the same rules as the website's form.
struct CaseFormScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffStore
    @State var draft: CaseDraft
    /// The signed-in person's name, shown at the bottom («recorded by»).
    let recorder: String
    /// Called with the saved case's id; `notify` is true when the person chose «save and notify the parent».
    let onSaved: (String, Bool) -> Void

    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                studentSection
                kindSection
                if !CaseKinds.fields(for: draft.type).isEmpty { answersSection }
                writtenSection
                followSection
                footerSection
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("تعذر حفظ الحالة", "Could not save the case"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .onAppear { store.actionError = nil }
        }
    }

    private var title: String {
        if draft.isEditing { return lang.t("تعديل الحالة", "Edit case") }
        return draft.type == CaseKinds.incident ? lang.t("تسجيل واقعة", "Record an incident") : lang.t("حالة جديدة", "New case")
    }

    private var student: StaffStudent? { store.student(draft.studentId) }

    // MARK: Sections

    private var studentSection: some View {
        Section(header: Text(lang.t("الطالب", "Student"))) {
            if draft.isEditing {
                studentRow
            } else {
                NavigationLink {
                    StudentPicker(store: store, selection: $draft.studentId)
                } label: {
                    studentRow
                }
            }
            DatePicker(
                lang.t("التاريخ والوقت — توقيت الرياض", "Date and time (Riyadh)"),
                selection: $draft.occurredAt,
                in: ...Date(),
                displayedComponents: [.date, .hourAndMinute]
            )
            if let note = repeatNote { Label(note, systemImage: "arrow.triangle.2.circlepath").font(.footnote).foregroundColor(Tone.amber.ink) }
        }
        .onChange(of: draft.studentId) { _ in
            if draft.type == CaseKinds.visit, (draft.extra["visitorName"] ?? "").isEmpty, let guardian = student?.guardian, !guardian.isEmpty {
                draft.answer("visitorName", guardian)
            }
        }
    }

    @ViewBuilder
    private var studentRow: some View {
        if let student = student {
            VStack(alignment: .leading, spacing: 2) {
                Text(student.name).font(.body.weight(.semibold))
                Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
            }
        } else {
            Text(lang.t("اختر الطالب", "Choose the student")).foregroundColor(.secondary)
        }
    }

    /// «Earlier records: 3 • last on …» for the kinds the website warns about.
    private var repeatNote: String? {
        let watched = [CaseKinds.morningLate, CaseKinds.earlyLeave, CaseKinds.violation, CaseKinds.lessonLate]
        guard !draft.studentId.isEmpty, watched.contains(draft.type) else { return nil }
        let earlier = (store.casesByStudent[draft.studentId] ?? []).filter { $0.type == draft.type && $0.id != draft.editingID }
        guard let last = earlier.first else { return nil }
        let when = DateText.stamp(fromISO: last.occurredAt ?? "", lang.language)
        return lang.t("عدد السجلات السابقة: \(earlier.count) • آخر تسجيل: \(when)", "Earlier records: \(earlier.count) • last on \(when)")
    }

    private var kindSection: some View {
        Section(header: Text(lang.t("نوع الحالة", "Kind of case"))) {
            Picker(lang.t("نوع الحالة", "Kind of case"), selection: Binding(
                get: { draft.type },
                set: { newType in
                    guard newType != draft.type else { return }
                    draft.start(type: newType, schoolStart: store.schoolStart, guardian: student?.guardian ?? "")
                }
            )) {
                ForEach(CaseKinds.types, id: \.self) { type in
                    Text(CaseKinds.typeName(type, lang)).tag(type)
                }
            }
        }
    }

    private var answersSection: some View {
        Section(header: Text(CaseKinds.typeName(draft.type, lang))) {
            ForEach(CaseKinds.fields(for: draft.type).filter { $0.visible(draft.extra) }) { field in
                fieldRow(field)
            }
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

    @ViewBuilder
    private var writtenSection: some View {
        if !CaseKinds.detailsFromFields(draft.type) {
            Section(header: Text(lang.t("تفاصيل الحالة / الملاحظة *", "Details / note *")), footer: Text("\(draft.details.count) / 3000")) {
                TextEditor(text: Binding(get: { draft.details }, set: { draft.details = String($0.prefix(3000)) })).frame(minHeight: 100)
            }
        }
        if draft.type != CaseKinds.violation || draft.extra["actionChoice"] == "أخرى" {
            Section(header: Text(lang.t("الإجراء المتخذ *", "Action taken *")), footer: Text("\(draft.action.count) / 3000")) {
                TextEditor(text: Binding(get: { draft.action }, set: { draft.action = String($0.prefix(3000)) })).frame(minHeight: 80)
            }
        }
    }

    private var followSection: some View {
        Section(header: Text(lang.t("المتابعة", "Follow-up"))) {
            Picker(lang.t("المتابعة", "Follow-up"), selection: $draft.followStatus) {
                Text(lang.t("لا تحتاج إلى متابعة", "No follow-up needed")).tag("none")
                Text(lang.t("تحتاج إلى متابعة", "Needs follow-up")).tag("open")
                if draft.isEditing { Text(lang.t("متابعة مغلقة", "Follow-up closed")).tag("done") }
            }
        }
    }

    private var footerSection: some View {
        Section(footer: Text(lang.t("مدخل البيانات: ", "Recorded by: ") + recorder)) {
            if let text = problem {
                Label(text, systemImage: "exclamationmark.circle.fill").foregroundColor(Tone.red.ink).font(.footnote)
            }
            if store.saving {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(draft.isEditing ? lang.t("حفظ التعديل", "Save changes") : lang.t("حفظ فقط", "Save only")) { submit(notify: false) }
                    .buttonStyle(PrimaryButtonStyle())
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                if !draft.isEditing && StaffFigures.whatsappNumber(student?.phone) != nil {
                    Button(lang.t("حفظ وإشعار ولي الأمر", "Save and notify the parent")) { submit(notify: true) }
                        .buttonStyle(SoftButtonStyle(tone: .green))
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
            }
        }
    }

    private func submit(notify: Bool) {
        problem = draft.problem(lang)
        guard problem == nil else { return }
        let ready = draft
        Task {
            if let id = await store.save(ready) {
                onSaved(id, notify)
                dismiss()
            }
        }
    }
}

/// A time-of-day answer («21:30»). Optional ones can be left unset.
private struct TimeAnswerRow: View {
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

/// Finds a student by name, grade or class and hands back the id.
struct StudentPicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffStore
    @Binding var selection: String
    @State private var query = ""

    private let limit = 100

    var body: some View {
        let found = store.search(query)
        List {
            Section {
                ForEach(found.prefix(limit)) { student in
                    Button {
                        selection = student.id
                        dismiss()
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(student.name).font(.body).foregroundColor(.primary)
                                Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
                            }
                            Spacer()
                            if student.id == selection { Image(systemName: "checkmark").foregroundColor(Brand.solid) }
                        }
                    }
                }
            } footer: {
                if found.count > limit {
                    Text(lang.t("يظهر أول \(limit) طالب. اكتب أكثر لتضييق البحث.", "Showing the first \(limit). Type more to narrow down."))
                }
            }
        }
        .searchable(text: $query, prompt: lang.t("اسم الطالب أو الصف أو الفصل", "Student name, grade or class"))
        .navigationTitle(lang.t("اختر الطالب", "Choose the student"))
        .navigationBarTitleDisplayMode(.inline)
        .overlay {
            if found.isEmpty { EmptyState(icon: "magnifyingglass", title: lang.t("لا توجد نتائج", "No results")) }
        }
    }
}
