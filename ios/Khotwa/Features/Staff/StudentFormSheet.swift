import SwiftUI

/// «إضافة طالب» / «تعديل بيانات الطالب»: name, grade, class, guardian, the guardian's number and notes.
struct StudentFormSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffStore
    @State private var draft: StudentDraft
    @State private var problem: String?

    init(store: StaffStore, start: StudentDraft) {
        self.store = store
        _draft = State(initialValue: start)
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var title: String {
        draft.id == nil ? lang.t("إضافة طالب", "Add student") : lang.t("تعديل بيانات الطالب", "Edit student details")
    }

    var body: some View {
        NavigationStack {
            Form {
                nameSection
                guardianSection
                notesSection
                if let text = problem {
                    Section { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.saving ? lang.t("جارٍ الحفظ…", "Saving…") : lang.t("حفظ الطالب", "Save student")) { Task { await save() } }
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
        let found = StudentDirectory.problem(draft, arabic: lang.language.isArabic)
        problem = found
        if found != nil { return }
        if await store.saveStudent(draft) { dismiss() }
    }

    private var nameSection: some View {
        Section {
            TextField(lang.t("اسم الطالب *", "Student name *"), text: $draft.name)
            TextField(lang.t("الصف *", "Grade *"), text: $draft.grade, prompt: Text(lang.t("مثال: السادس", "Example: Grade 6")))
            TextField(lang.t("الفصل *", "Class *"), text: $draft.classroom, prompt: Text(lang.t("مثال: أ", "Example: A")))
        }
    }

    private var guardianSection: some View {
        Section {
            TextField(lang.t("اسم ولي الأمر", "Parent / Guardian name"), text: $draft.guardian)
            TextField("05xxxxxxxx", text: $draft.phone)
                .keyboardType(.phonePad)
                .environment(\.layoutDirection, .leftToRight)
        } header: {
            Text(lang.t("رقم ولي الأمر", "Parent phone number"))
        }
    }

    private var notesSection: some View {
        let notesBinding = Binding(get: { draft.notes }, set: { draft.notes = String($0.prefix(StudentDirectory.notesMax)) })
        return Section {
            TextField(lang.t("ملاحظات", "Notes"), text: notesBinding, axis: .vertical)
                .lineLimit(3...8)
        }
    }
}
