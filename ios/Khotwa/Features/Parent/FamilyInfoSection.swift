import SwiftUI

/// «الطوارئ والملاحظات»: the people the school may call about the chosen child (mother, father, other family), and notes the school should know
/// (health, allergy, diet, mental or learning needs, family circumstances). Student Affairs reads both; the cafeteria's agent sees a note only when
/// the parent ticks «share with the cafeteria» on it. The website also changes a contact or a note and adds one to several children at once; the
/// app adds and deletes for the chosen child. The server decides what is allowed (app/api/parent/child-info).
struct FamilyInfoSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let child: Child
    @State private var showContact = false
    @State private var showNote = false
    @State private var contactToRemove: FamilyContact?
    @State private var noteToRemove: FamilyNote?

    private var contacts: [FamilyContact] {
        (store.info?.contacts ?? []).filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? "") }
    }

    private var notes: [FamilyNote] {
        (store.info?.notes ?? []).filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? "") }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if store.info == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else {
                contactsBlock
                notesBlock
            }
        }
        .sheet(isPresented: $showContact) { ContactFormView(store: store, child: child) }
        .sheet(isPresented: $showNote) { NoteFormView(store: store, child: child) }
        .confirmationDialog(lang.t("حذف جهة الاتصال؟", "Remove this contact?"), isPresented: Binding(get: { contactToRemove != nil }, set: { if !$0 { contactToRemove = nil } }), titleVisibility: .visible) {
            Button(lang.t("حذف", "Remove"), role: .destructive) {
                if let contact = contactToRemove { Task { await store.remove(contact: contact) } }
                contactToRemove = nil
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) { contactToRemove = nil }
        }
        .confirmationDialog(lang.t("حذف الملاحظة؟", "Remove this note?"), isPresented: Binding(get: { noteToRemove != nil }, set: { if !$0 { noteToRemove = nil } }), titleVisibility: .visible) {
            Button(lang.t("حذف", "Remove"), role: .destructive) {
                if let note = noteToRemove { Task { await store.remove(note: note) } }
                noteToRemove = nil
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) { noteToRemove = nil }
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showContact && !showNote }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var contactsBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("جهات الاتصال للطوارئ", "Emergency contacts")).font(.headline)
            Text(lang.t("الأم والأب وأفراد العائلة الذين يمكن للمدرسة الاتصال بهم عند الحاجة.", "The mother, the father and family members the school may call when needed.")).font(.footnote).foregroundColor(.secondary)
            Button {
                showContact = true
            } label: {
                Label(lang.t("إضافة جهة اتصال", "Add a contact"), systemImage: "person.crop.circle.badge.plus")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .blue))
            if contacts.isEmpty {
                EmptyState(icon: "phone", title: lang.t("لم تضف جهات اتصال بعد", "No emergency contacts yet"))
            } else {
                ForEach(contacts) { contact in contactRow(contact) }
            }
        }
    }

    private func contactRow(_ contact: FamilyContact) -> some View {
        let relation: String = contact.relation == "other" ? contact.relationText : FamilyKinds.relation(contact.relation, lang)
        return HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(contact.name).font(.subheadline.weight(.semibold))
                Text(relation).font(.footnote).foregroundColor(.secondary)
                Text(contact.phone).font(.footnote).monospacedDigit().environment(\.layoutDirection, .leftToRight)
            }
            Spacer()
            Button {
                contactToRemove = contact
            } label: {
                Image(systemName: "trash")
            }
            .buttonStyle(SoftButtonStyle(tone: .red))
            .disabled(store.sending)
            .accessibilityLabel(lang.t("حذف", "Remove"))
        }
        .card()
    }

    private var notesBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("ملاحظات عن ابنك", "Notes about your child")).font(.headline)
            Text(lang.t("يراها وكيل شؤون الطلاب. موظف المقصف لا يرى إلا ما تضع عليه علامة المشاركة.", "Student Affairs sees them. The cafeteria staff see only what you tick to share.")).font(.footnote).foregroundColor(.secondary)
            Button {
                showNote = true
            } label: {
                Label(lang.t("كتابة ملاحظة", "Write a note"), systemImage: "square.and.pencil")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .amber))
            if notes.isEmpty {
                EmptyState(icon: "heart.text.square", title: lang.t("لم تكتب ملاحظات بعد", "No notes yet"))
            } else {
                ForEach(notes) { note in noteRow(note) }
            }
        }
    }

    private func noteRow(_ note: FamilyNote) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Pill(text: FamilyKinds.category(note.category, lang), tone: .amber)
                if note.share { Pill(text: lang.t("يراها المقصف", "Seen by the cafeteria"), tone: .teal, icon: "fork.knife") }
                Spacer()
                Button {
                    noteToRemove = note
                } label: {
                    Image(systemName: "trash")
                }
                .buttonStyle(SoftButtonStyle(tone: .red))
                .disabled(store.sending)
                .accessibilityLabel(lang.t("حذف", "Remove"))
            }
            Text(note.text).font(.subheadline)
            if note.seen {
                Label(lang.t("اطلعت عليها المدرسة", "The school has read it"), systemImage: "checkmark.circle").font(.footnote).foregroundColor(Tone.green.ink)
            }
        }
        .card()
    }
}

/// A new emergency contact: a name, how he is related, and a phone number (8 to 15 digits).
struct ContactFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let child: Child

    @State private var name = ""
    @State private var relation = "mother"
    @State private var relationText = ""
    @State private var phone = ""

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الاسم", "Name")) {
                    TextField(lang.t("اسم جهة الاتصال", "Contact's name"), text: $name)
                }
                Section(lang.t("الصلة", "Relation")) {
                    Picker(lang.t("الصلة", "Relation"), selection: $relation) {
                        ForEach(FamilyKinds.relations, id: \.self) { value in Text(FamilyKinds.relation(value, lang)).tag(value) }
                    }
                    if relation == "other" {
                        TextField(lang.t("اكتب الصلة", "Write the relation"), text: $relationText)
                    }
                }
                Section(header: Text(lang.t("رقم الجوال", "Phone number")), footer: Text(phoneBad ? lang.t("اكتب رقمًا صحيحًا (من 8 إلى 15 رقمًا).", "Write a valid number (8 to 15 digits).") : "")) {
                    TextField("05xxxxxxxx", text: $phone)
                        .keyboardType(.phonePad)
                        .environment(\.layoutDirection, .leftToRight)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(lang.t("جهة اتصال للطوارئ", "Emergency contact"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if store.sending {
                        ProgressView()
                    } else {
                        Button(lang.t("حفظ", "Save")) { send() }.disabled(!canSend)
                    }
                }
            }
            .onAppear { store.actionError = nil }
        }
    }

    private var digits: Int { phone.filter { $0.isNumber }.count }
    private var phoneBad: Bool { !phone.trimmed.isEmpty && !(8...15).contains(digits) }

    private var canSend: Bool {
        if store.sending { return false }
        if name.trimmed.count < 2 || !(8...15).contains(digits) { return false }
        return relation != "other" || relationText.trimmed.count >= 2
    }

    private func send() {
        Task {
            let sent = await store.addContact(child: child, name: name.trimmed, relation: relation, relationText: relation == "other" ? relationText.trimmed : "", phone: phone.trimmed)
            if sent { dismiss() }
        }
    }
}

/// A new note: what kind, the words, and whether the cafeteria's agent may see it (on by default for allergy and diet).
struct NoteFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let child: Child

    @State private var category = "health"
    @State private var text = ""
    @State private var share = false

    private let minText = 3
    private let maxText = 1000

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("نوع الملاحظة", "Kind of note")) {
                    Picker(lang.t("النوع", "Kind"), selection: $category) {
                        ForEach(FamilyKinds.categories, id: \.self) { value in Text(FamilyKinds.category(value, lang)).tag(value) }
                    }
                }
                Section(header: Text(lang.t("الملاحظة", "The note")), footer: Text("\(text.trimmed.count) / \(maxText)")) {
                    TextEditor(text: $text).frame(minHeight: 120)
                }
                Section(footer: Text(lang.t("إذا وضعت العلامة يرى موظف المقصف هذه الملاحظة عند بيع الطالب.", "If ticked, the cafeteria staff see this note when serving the child."))) {
                    Toggle(lang.t("مشاركة هذه الملاحظة مع المقصف", "Share this note with the cafeteria"), isOn: $share)
                }
                if let message = store.actionError {
                    Section { Text(message).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(lang.t("ملاحظة عن الطالب", "Note about the student"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if store.sending {
                        ProgressView()
                    } else {
                        Button(lang.t("إرسال", "Send")) { send() }.disabled(!canSend)
                    }
                }
            }
            .onAppear { store.actionError = nil }
            .onChange(of: category) { value in share = FamilyKinds.food.contains(value) }
        }
    }

    private var canSend: Bool {
        let length = text.trimmed.count
        return length >= minText && length <= maxText && !store.sending
    }

    private func send() {
        Task {
            let sent = await store.addNote(child: child, category: category, text: text.trimmed, share: share)
            if sent { dismiss() }
        }
    }
}
