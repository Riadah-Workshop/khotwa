import SwiftUI

/// One admission or transfer request: who, which school, the date, the status, the follow-up checklist and notes.
struct MovementFormSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: MovementsStore
    @ObservedObject var staff: StaffStore
    let start: MovementDraft

    @State private var draft: MovementDraft
    @State private var pick = ""
    @State private var problem: String?

    init(store: MovementsStore, staff: StaffStore, start: MovementDraft) {
        self.store = store
        self.staff = staff
        self.start = start
        _draft = State(initialValue: start)
        _pick = State(initialValue: start.revision > 0 ? start.name : "")
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var students: [StaffStudent] { staff.data?.students ?? [] }

    var body: some View {
        NavigationStack {
            Form {
                studentSection
                if draft.studentId.isEmpty { nameSection }
                detailsSection
                checklistSection
                notesSection
                if let text = problem {
                    Section { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(Movements.kindName(draft.kind, lang))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء التعديل", "Cancel edit")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.saving ? lang.t("جارٍ الحفظ…", "Saving…") : lang.t("حفظ الطلب", "Save request")) { Task { await save() } }
                        .disabled(store.saving)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
        }
        .interactiveDismissDisabled(store.saving)
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private func save() async {
        let found = Movements.problem(draft, arabic: lang.language.isArabic)
        problem = found
        if found != nil { return }
        if await store.save(draft) { dismiss() }
    }

    // MARK: Student

    private var studentSection: some View {
        let list: [StaffStudent] = Movements.matches(students, words: pick)
        return Section {
            TextField(lang.t("اسم الطالب", "Student name"), text: $pick)
            if draft.kind != "outgoing" {
                optionRow(title: lang.t("طالب جديد غير مسجل في الدليل", "New student not in directory"), detail: nil, on: draft.studentId.isEmpty) { draft.link(nil) }
            }
            if !draft.studentId.isEmpty && !list.contains(where: { $0.id == draft.studentId }) {
                optionRow(title: draft.name, detail: nil, on: true) {}
            }
            ForEach(list) { student in
                studentRow(student)
            }
        } header: {
            Text(lang.t("ربط بطالب موجود — ابحث بالاسم", "Link an existing student — search by name"))
        } footer: {
            if draft.studentId.isEmpty && draft.kind != "outgoing" {
                Text(lang.t("يمكن حفظ طلبه قبل إضافته للدليل، ثم ربطه بملفه لاحقًا من تعديل الطلب.", "Save the application before adding the student to the directory, then link their file by editing this request."))
            }
        }
    }

    private func studentRow(_ student: StaffStudent) -> some View {
        let place: String = student.grade + " / " + student.classroom
        return optionRow(title: student.name, detail: place, on: draft.studentId == student.id) { draft.link(student) }
    }

    private func optionRow(title: String, detail: String?, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .foregroundColor(on ? Tone.teal.ink : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline)
                    if let detail = detail { Text(detail).font(.caption).foregroundColor(.secondary) }
                }
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var nameSection: some View {
        Section {
            TextField(lang.t("اسم الطالب", "Student name"), text: $draft.name)
            TextField(lang.t("الصف", "Grade"), text: $draft.grade)
            TextField(lang.t("الفصل (اختياري)", "Class (optional)"), text: $draft.classroom)
        }
    }

    // MARK: Details

    private var detailsSection: some View {
        let dayBinding = Binding<Date>(get: { DateText.date(fromDay: draft.date) ?? Date() }, set: { draft.date = DateText.day($0) })
        return Section {
            DatePicker(lang.t("تاريخ الطلب", "Request date"), selection: dayBinding, displayedComponents: .date)
                .environment(\.calendar, DateText.calendar)
                .environment(\.timeZone, DateText.riyadh)
            if draft.kind != "admission" {
                TextField(Movements.schoolLabel(draft.kind, lang), text: $draft.school)
            }
            TextField(lang.t("المسؤول", "Responsible person"), text: $draft.responsible)
            Picker(lang.t("الحالة", "Status"), selection: $draft.status) {
                ForEach(Movements.statuses, id: \.self) { Text(Movements.statusName($0, lang)).tag($0) }
            }
        }
    }

    private var checklistSection: some View {
        Section {
            ForEach(Movements.checks, id: \.self) { check in
                Toggle(Movements.checkName(check, lang), isOn: checkBinding(check))
            }
        } header: {
            Text(lang.t("قائمة المتابعة", "Follow-up checklist"))
        }
    }

    private func checkBinding(_ check: String) -> Binding<Bool> {
        Binding(get: { draft.checks.contains(check) }, set: { on in
            if on != draft.checks.contains(check) { draft.toggle(check: check) }
        })
    }

    private var notesSection: some View {
        let notesBinding = Binding(get: { draft.notes }, set: { draft.notes = String($0.prefix(Movements.notesMax)) })
        return Section {
            TextField(lang.t("ملاحظات (اختياري)", "Notes (optional)"), text: notesBinding, axis: .vertical)
                .lineLimit(2...8)
        }
    }
}
