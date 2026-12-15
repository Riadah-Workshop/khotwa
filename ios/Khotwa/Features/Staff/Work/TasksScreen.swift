import SwiftUI

/// «مواعيد المتابعة القادمة»: the next step of a case or a student, who does it and by when, with what came of it once it is done.
/// Nothing is sent from here: the dates only appear inside the app, as on the website.
struct TasksScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: WorkStore
    @ObservedObject var staff: StaffStore
    @State private var group = "all"
    @State private var query = ""
    @State private var editing: TaskDraft?
    @State private var completing: StaffTask?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var chips: [ChipItem<String>] {
        WorkRules.groups.map { ChipItem(id: $0, label: WorkRules.groupName($0, lang), badge: WorkRules.count(store.tasks, group: $0)) }
    }

    private var rows: [StaffTask] {
        WorkRules.filter(store.tasks, group: group, query: query, studentName: { store.studentName($0, staff: staff) })
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: $group)
            if let message = store.loadError, store.data == nil {
                ScrollView { LoadFailure(message: message) { Task { await store.load() } }.padding(18) }
            } else if store.data == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                Spacer()
            } else {
                list
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("مواعيد المتابعة", "Follow-up appointments"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if store.data != nil {
                    Button { editing = TaskDraft.new(id: store.newId()) } label: { Image(systemName: "plus") }
                        .accessibilityLabel(lang.t("موعد متابعة جديد", "New follow-up appointment"))
                }
            }
        }
        .task {
            if staff.data == nil { await staff.load() }
            await store.load()
        }
        .sheet(item: $editing) { draft in TaskSheet(store: store, staff: staff, draft: draft) }
        .sheet(item: $completing) { task in TaskDoneSheet(store: store, task: task) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var list: some View {
        List {
            if rows.isEmpty {
                EmptyState(icon: "calendar.badge.clock", title: lang.t("لا توجد مواعيد تطابق الاختيار", "No appointments match"), message: lang.t("أضف موعدًا من زر الإضافة أو غيّر التصفية.", "Add one with the add button or change the filter."))
                    .listRowBackground(Color.clear)
            }
            ForEach(rows) { task in card(task) }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("الطالب أو المهمة أو المسؤول", "Student, task or person responsible"))
        .refreshable { await store.load() }
    }

    private func card(_ task: StaffTask) -> some View {
        let state = WorkRules.group(task)
        let name = store.studentName(task.studentId, staff: staff)
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(task.title).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: WorkRules.groupName(state, lang), tone: WorkRules.groupTone(state))
            }
            Text(DateText.medium(task.dueDate, lang.language) + ((task.responsible ?? "").isEmpty ? "" : " • " + (task.responsible ?? ""))).font(.caption).foregroundColor(.secondary)
            if !name.isEmpty { Label(name, systemImage: "person.fill").font(.caption).foregroundColor(.secondary) }
            if let id = task.caseId, !id.isEmpty, let linked = staff.savedCase(id) {
                Label(CaseKinds.typeName(linked.type, lang), systemImage: "folder.fill").font(.caption).foregroundColor(.secondary)
            }
            if let notes = task.notes, !notes.isEmpty { Text(notes).font(.footnote).foregroundColor(.secondary) }
            if let outcome = task.outcome, !outcome.isEmpty {
                Text(lang.t("نتيجة المتابعة: ", "Outcome: ") + outcome).font(.footnote).foregroundColor(Tone.green.ink)
            }
            HStack(spacing: 10) {
                if task.status == "open" {
                    Button(lang.t("توثيق الإنجاز", "Mark as done")) { completing = task }
                        .buttonStyle(PrimaryButtonStyle(tone: .green))
                    Button(lang.t("تعديل", "Edit")) { editing = TaskDraft(task) }
                        .buttonStyle(SoftButtonStyle(tone: .blue))
                } else {
                    Button(lang.t("إعادة فتح الموعد", "Open again")) { Task { _ = await store.setTask(task, done: false, outcome: task.outcome ?? "") } }
                        .buttonStyle(SoftButtonStyle(tone: .slate))
                }
            }
            .disabled(store.saving)
            .padding(.top, 2)
        }
        .padding(.vertical, 4)
    }
}

/// The appointment being written or changed.
struct TaskDraft: Identifiable, Equatable {
    let id: String
    var revision: Int?
    var studentId: String
    var caseId: String
    var title: String
    var dueDate: String
    var responsible: String
    var notes: String

    static func new(id: String) -> TaskDraft {
        TaskDraft(id: id, revision: nil, studentId: "", caseId: "", title: "", dueDate: DateText.today(), responsible: "", notes: "")
    }

    init(id: String, revision: Int?, studentId: String, caseId: String, title: String, dueDate: String, responsible: String, notes: String) {
        self.id = id
        self.revision = revision
        self.studentId = studentId
        self.caseId = caseId
        self.title = title
        self.dueDate = dueDate
        self.responsible = responsible
        self.notes = notes
    }

    init(_ task: StaffTask) {
        self.init(id: task.id, revision: task.revision, studentId: task.studentId ?? "", caseId: task.caseId ?? "", title: task.title, dueDate: task.dueDate, responsible: task.responsible ?? "", notes: task.notes ?? "")
    }

    var payload: TaskSave {
        TaskSave(id: id, revision: revision, studentId: studentId.isEmpty ? nil : studentId, caseId: studentId.isEmpty || caseId.isEmpty ? nil : caseId,
                 title: title.trimmed, dueDate: dueDate, responsible: responsible.trimmed, notes: notes.trimmed)
    }
}

private struct TaskSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: WorkStore
    @ObservedObject var staff: StaffStore
    @State var draft: TaskDraft

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var problem: String? {
        WorkRules.taskProblem(title: draft.title, day: draft.dueDate, responsible: draft.responsible, notes: draft.notes, arabic: lang.language == .ar)
    }

    private var cases: [StaffCase] {
        (staff.casesByStudent[draft.studentId] ?? []).filter { !$0.isDeleted }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("ماذا سيتم؟ (مثال: متابعة حالة الطالب)", "What will be done?"), text: $draft.title)
                    DatePicker(lang.t("موعد المتابعة", "Due date"), selection: Binding(get: { DateText.date(fromDay: draft.dueDate) ?? Date() }, set: { draft.dueDate = DateText.day($0) }), displayedComponents: .date)
                        .environment(\.calendar, DateText.calendar)
                        .environment(\.timeZone, DateText.riyadh)
                    TextField(lang.t("المسؤول عن المتابعة", "Person responsible"), text: $draft.responsible)
                }
                Section(lang.t("الطالب (اختياري)", "Student (optional)")) {
                    NavigationLink {
                        StudentPicker(store: staff, selection: $draft.studentId)
                    } label: {
                        Text(draft.studentId.isEmpty ? lang.t("بلا طالب", "No student") : (staff.student(draft.studentId)?.name ?? draft.studentId))
                            .foregroundColor(draft.studentId.isEmpty ? .secondary : .primary)
                    }
                    if !draft.studentId.isEmpty {
                        Button(lang.t("إزالة الطالب", "Remove the student"), role: .destructive) {
                            draft.studentId = ""
                            draft.caseId = ""
                        }
                        if !cases.isEmpty {
                            Picker(lang.t("الحالة المرتبطة", "Linked case"), selection: $draft.caseId) {
                                Text(lang.t("دون حالة", "No case")).tag("")
                                ForEach(cases) { item in
                                    Text(CaseKinds.typeName(item.type, lang) + " — " + String((item.occurredAt ?? "").prefix(10))).tag(item.id)
                                }
                            }
                        }
                    }
                }
                Section(lang.t("ملاحظات", "Notes")) {
                    TextEditor(text: Binding(get: { draft.notes }, set: { draft.notes = String($0.prefix(WorkRules.notesMax)) })).frame(minHeight: 80)
                }
                if let text = problem, !draft.title.trimmed.isEmpty {
                    Section { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                }
            }
            .onChange(of: draft.studentId) { _ in
                if !cases.contains(where: { $0.id == draft.caseId }) { draft.caseId = "" }
            }
            .navigationTitle(draft.revision == nil ? lang.t("موعد متابعة جديد", "New appointment") : lang.t("تعديل الموعد", "Edit the appointment"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task { if await store.saveTask(draft.payload) { dismiss() } }
                    }
                    .disabled(problem != nil || store.saving)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.saving)
    }
}

private struct TaskDoneSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: WorkStore
    let task: StaffTask
    @State private var outcome = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(task.title).font(.subheadline.weight(.semibold))
                } footer: {
                    Text(lang.t("وثّق ما تم في هذه المتابعة. لا يُغلق الموعد دون نتيجة.", "Write what came of this follow-up. An appointment is not closed without it."))
                }
                Section(lang.t("نتيجة المتابعة", "Outcome")) {
                    TextEditor(text: Binding(get: { outcome }, set: { outcome = String($0.prefix(WorkRules.notesMax)) })).frame(minHeight: 120)
                }
            }
            .navigationTitle(lang.t("توثيق الإنجاز", "Mark as done"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task { if await store.setTask(task, done: true, outcome: outcome) { dismiss() } }
                    }
                    .disabled(!WorkRules.canComplete(outcome: outcome) || store.saving)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.saving)
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }
}
