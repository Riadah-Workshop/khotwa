import SwiftUI

/// «أوراق عدم التفاعل»: the papers handed to the students whose parents have not interacted with the school platform. Record the hand-over, note the
/// signature, follow up the ones not brought back, and mark a whole class quickly the way the attendance round does.
struct PapersScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: PapersStore
    @ObservedObject var staff: StaffStore
    @State private var mode = "list"
    @State private var editing: PaperDraft?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var chips: [ChipItem<String>] {
        [ChipItem(id: "list", label: lang.t("الأوراق", "Papers")), ChipItem(id: "round", label: lang.t("رصد الصف", "Class round"))]
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: $mode)
            if let message = store.loadError, store.rows == nil {
                ScrollView { LoadFailure(message: message) { Task { await store.load() } }.padding(18) }
            } else if let rows = store.rows {
                if mode == "list" {
                    PapersList(store: store, rows: rows, editing: $editing)
                } else {
                    PapersRound(store: store, staff: staff)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                Spacer()
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("أوراق عدم التفاعل", "Non-interaction papers"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if mode == "list" && store.rows != nil {
                    Button { editing = PaperDraft.new() } label: { Image(systemName: "plus") }
                        .accessibilityLabel(lang.t("تسجيل ورقة", "Record a paper"))
                }
            }
        }
        .task { await store.load() }
        .sheet(item: $editing) { draft in PaperSheet(store: store, staff: staff, draft: draft) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }
}

private struct PapersList: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: PapersStore
    let rows: [PlatformPaper]
    @Binding var editing: PaperDraft?
    @State private var query = ""
    @State private var status = ""
    @State private var pending = false

    private var shown: [PlatformPaper] { PaperRules.filter(rows, query: query, status: status, pending: pending) }

    var body: some View {
        List {
            Section {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                    StatTile(value: String(rows.count), label: lang.t("إجمالي الأوراق", "All papers"), tone: .blue)
                    StatTile(value: String(rows.filter { $0.returned == 1 }.count), label: lang.t("أُعيدت", "Returned"), tone: .green)
                    StatTile(value: String(rows.filter { $0.returned == 0 }.count), label: lang.t("لم تُعد", "Not returned"), tone: .red)
                    StatTile(value: String(rows.filter { $0.status == PaperRules.followUp }.count), label: lang.t("تحتاج متابعة", "Needs follow-up"), tone: .amber)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            Section {
                Toggle(lang.t("الأوراق التي لم تُعد فقط", "Only papers not brought back"), isOn: $pending)
                Picker(lang.t("الحالة", "Status"), selection: $status) {
                    Text(lang.t("كل الحالات", "All statuses")).tag("")
                    ForEach(PaperRules.statuses, id: \.self) { Text(PaperRules.statusName($0, lang)).tag($0) }
                }
            }
            if shown.isEmpty {
                EmptyState(icon: "doc.text", title: rows.isEmpty ? lang.t("لم تُسجّل أوراق بعد", "No papers recorded yet") : lang.t("لا توجد أوراق مطابقة", "No matching papers"), message: rows.isEmpty ? lang.t("سجّل أول ورقة من زر الإضافة.", "Record the first paper with the add button.") : lang.t("غيّر البحث أو الحالة.", "Change the search or the status."))
                    .listRowBackground(Color.clear)
            }
            ForEach(shown) { paper in
                Button { editing = PaperDraft(paper) } label: { row(paper) }.buttonStyle(.plain)
            }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("اسم الطالب", "Student name"))
        .refreshable { await store.load() }
    }

    private func row(_ paper: PlatformPaper) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(paper.name).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: PaperRules.statusName(paper.status, lang), tone: PaperRules.tone(paper.status))
            }
            Text(classLabel(paper.grade, paper.classroom) + " • " + DateText.medium(paper.deliveredAt, lang.language)).font(.caption).foregroundColor(.secondary)
            HStack(spacing: 12) {
                Label(paper.signed == 1 ? lang.t("موقعة", "Signed") : lang.t("غير موقعة", "Not signed"), systemImage: paper.signed == 1 ? "signature" : "xmark.circle").font(.caption)
                Label(paper.returned == 1 ? lang.t("أُعيدت", "Returned") : lang.t("لم تُعد", "Not returned"), systemImage: paper.returned == 1 ? "checkmark.circle" : "arrow.uturn.backward.circle").font(.caption)
            }
            .foregroundColor(.secondary)
            if !paper.notes.isEmpty { Text(paper.notes).font(.footnote).foregroundColor(.secondary).lineLimit(2) }
        }
    }
}

/// The paper being recorded or changed.
struct PaperDraft: Identifiable, Equatable {
    let id: String
    var serverId: String?
    var revision: Int?
    var studentId: String
    var studentName: String
    var deliveredAt: String
    var status: String
    var signed: Bool
    var returned: Bool
    var notes: String

    static func new() -> PaperDraft {
        PaperDraft(id: UUID().uuidString, serverId: nil, revision: nil, studentId: "", studentName: "", deliveredAt: DateText.today(), status: PaperRules.delivered, signed: false, returned: false, notes: "")
    }

    init(id: String, serverId: String?, revision: Int?, studentId: String, studentName: String, deliveredAt: String, status: String, signed: Bool, returned: Bool, notes: String) {
        self.id = id
        self.serverId = serverId
        self.revision = revision
        self.studentId = studentId
        self.studentName = studentName
        self.deliveredAt = deliveredAt
        self.status = status
        self.signed = signed
        self.returned = returned
        self.notes = notes
    }

    init(_ paper: PlatformPaper) {
        self.init(id: paper.id, serverId: paper.id, revision: paper.revision, studentId: paper.studentId, studentName: paper.name, deliveredAt: paper.deliveredAt, status: paper.status, signed: paper.signed == 1, returned: paper.returned == 1, notes: paper.notes)
    }

    var payload: PaperSave {
        PaperSave(id: serverId, revision: revision, studentId: studentId, deliveredAt: deliveredAt, status: status, signed: signed ? 1 : 0, returned: returned ? 1 : 0, notes: notes.trimmed)
    }
}

struct PaperSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: PapersStore
    @ObservedObject var staff: StaffStore
    @State var draft: PaperDraft
    @State private var search = ""

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var consistent: Bool {
        PaperRules.consistent(status: draft.status, signed: draft.signed ? 1 : 0, returned: draft.returned ? 1 : 0)
    }

    private var valid: Bool {
        !draft.studentId.isEmpty && PaperRules.validDay(draft.deliveredAt) && consistent && draft.notes.count <= PaperRules.notesMax
    }

    private var matches: [StaffStudent] {
        search.trimmed.isEmpty ? [] : Array(staff.search(search).prefix(8))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الطالب", "Student")) {
                    if draft.serverId != nil {
                        Text(draft.studentName)
                    } else {
                        if !draft.studentId.isEmpty { Label(draft.studentName, systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink) }
                        TextField(lang.t("ابحث باسم الطالب", "Search by the student's name"), text: $search)
                        ForEach(matches) { student in
                            Button {
                                draft.studentId = student.id
                                draft.studentName = student.name
                                search = ""
                            } label: {
                                HStack {
                                    Text(student.name).foregroundColor(.primary)
                                    Spacer()
                                    Text(classLabel(student.grade, student.classroom)).font(.caption).foregroundColor(.secondary)
                                }
                            }
                        }
                    }
                }
                Section {
                    DatePicker(lang.t("تاريخ التسليم", "Hand-over date"), selection: Binding(get: { DateText.date(fromDay: draft.deliveredAt) ?? Date() }, set: { draft.deliveredAt = DateText.day($0) }), displayedComponents: .date)
                        .environment(\.calendar, DateText.calendar)
                        .environment(\.timeZone, DateText.riyadh)
                        .disabled(draft.serverId != nil)
                    Picker(lang.t("الحالة", "Status"), selection: $draft.status) {
                        ForEach(PaperRules.statuses, id: \.self) { Text(PaperRules.statusName($0, lang)).tag($0) }
                    }
                    Toggle(lang.t("وقّعها ولي الأمر", "The parent signed it"), isOn: $draft.signed)
                    Toggle(lang.t("أعادها الطالب", "The student brought it back"), isOn: $draft.returned)
                    if !consistent {
                        Label(lang.t("الحالة لا تطابق بيانات التوقيع والإعادة.", "The status does not match the signature and return marks."), systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundColor(Tone.amber.ink)
                    }
                }
                Section(lang.t("ملاحظات المتابعة", "Follow-up notes")) {
                    TextEditor(text: Binding(get: { draft.notes }, set: { draft.notes = String($0.prefix(PaperRules.notesMax)) })).frame(minHeight: 90)
                }
            }
            .navigationTitle(draft.serverId == nil ? lang.t("تسجيل ورقة", "Record a paper") : lang.t("تعديل الورقة", "Edit the paper"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task {
                            if await store.save(draft.payload) { dismiss() }
                        }
                    }
                    .disabled(!valid || store.saving)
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

/// The class round: tap ✓ (brought it back) or ✕ (did not) in front of each student of a day's hand-over, then save the marks.
private struct PapersRound: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: PapersStore
    @ObservedObject var staff: StaffStore
    @State private var day = DateText.today()
    @State private var grade = ""
    @State private var classroom = ""
    @State private var query = ""
    /// The marks not saved yet, by student: true = brought back.
    @State private var marks: [String: Bool] = [:]
    @State private var line: String?

    private var students: [StaffStudent] {
        staff.activeStudents.filter { student in
            (grade.isEmpty || student.grade == grade)
                && (classroom.isEmpty || student.classroom == classroom)
                && (query.trimmed.isEmpty || student.name.contains(query.trimmed))
        }
        .sorted { first, second in
            let byGrade = first.grade.compare(second.grade, options: .numeric, locale: Locale(identifier: "ar"))
            if byGrade != .orderedSame { return byGrade == .orderedAscending }
            let byClass = first.classroom.compare(second.classroom, options: .numeric, locale: Locale(identifier: "ar"))
            if byClass != .orderedSame { return byClass == .orderedAscending }
            return first.name.compare(second.name, locale: Locale(identifier: "ar")) == .orderedAscending
        }
    }

    private var grades: [String] { Array(Set(staff.activeStudents.map { $0.grade })).sorted() }
    private var classes: [String] { Array(Set(staff.activeStudents.filter { grade.isEmpty || $0.grade == grade }.map { $0.classroom })).sorted() }

    /// What is shown for a student: the unsaved mark if there is one, otherwise what is saved for this day.
    private func current(_ student: StaffStudent) -> Bool? {
        if let mark = marks[student.id] { return mark }
        guard let saved = store.saved(studentId: student.id, day: day) else { return nil }
        return saved.returned == 1
    }

    private func choose(_ student: StaffStudent, _ returned: Bool) {
        line = nil
        let saved = store.saved(studentId: student.id, day: day)
        // Choosing what is already saved takes the pending mark back (the website's round does the same).
        if let saved = saved, (saved.returned == 1) == returned, returned || saved.status == PaperRules.notReturned {
            marks.removeValue(forKey: student.id)
        } else {
            marks[student.id] = returned
        }
    }

    private func save() async {
        let ordered = students.filter { marks[$0.id] != nil }
        let pending = ordered.compactMap { student -> (String, PaperSave)? in
            guard let mark = marks[student.id] else { return nil }
            return (student.id, PaperRules.roundMark(store.saved(studentId: student.id, day: day), studentId: student.id, day: day, returned: mark))
        }
        var saved = 0
        for (id, payload) in pending {
            if await store.saveRound([payload]) == 1 {
                marks.removeValue(forKey: id)
                saved += 1
            } else {
                break
            }
        }
        if saved > 0 { line = lang.t("تم حفظ \(saved) علامة.", "\(saved) marks were saved.") }
    }

    var body: some View {
        List {
            Section {
                DatePicker(lang.t("تاريخ تسليم الأوراق", "Hand-over date"), selection: Binding(get: { DateText.date(fromDay: day) ?? Date() }, set: { day = DateText.day($0) }), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                    .disabled(!marks.isEmpty || store.saving)
                Picker(lang.t("الصف", "Grade"), selection: $grade) {
                    Text(lang.t("جميع الصفوف", "All grades")).tag("")
                    ForEach(grades, id: \.self) { Text($0).tag($0) }
                }
                .onChange(of: grade) { _ in classroom = "" }
                Picker(lang.t("الفصل", "Class"), selection: $classroom) {
                    Text(lang.t("جميع الفصول", "All classes")).tag("")
                    ForEach(classes, id: \.self) { Text($0).tag($0) }
                }
                TextField(lang.t("بحث في القائمة", "Search the list"), text: $query)
            } footer: {
                Text(lang.t("اضغط ✓ إن أعاد الطالب الورقة أو ✕ إن لم يُعدها، ثم احفظ العلامات.", "Tap ✓ if the student brought the paper back, ✕ if not, then save the marks."))
            }
            if let text = line {
                Section { Label(text, systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink) }
            }
            Section(lang.t("\(students.count) طالبًا", "\(students.count) students")) {
                ForEach(students) { student in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(student.name).font(.subheadline)
                            Text(classLabel(student.grade, student.classroom)).font(.caption).foregroundColor(.secondary)
                        }
                        Spacer()
                        let state = current(student)
                        Button { choose(student, true) } label: {
                            Image(systemName: "checkmark.circle.fill").font(.title2).foregroundColor(state == true ? Tone.green.ink : Color(.tertiaryLabel))
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(lang.t("أعاد الورقة", "Brought it back") + " " + student.name)
                        Button { choose(student, false) } label: {
                            Image(systemName: "xmark.circle.fill").font(.title2).foregroundColor(state == false ? Tone.red.ink : Color(.tertiaryLabel))
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(lang.t("لم يُعدها", "Did not bring it back") + " " + student.name)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .safeAreaInset(edge: .bottom) {
            if !marks.isEmpty {
                Button(lang.t("حفظ العلامات (\(marks.count))", "Save the marks (\(marks.count))")) { Task { await save() } }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(store.saving)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 8)
                    .background(.ultraThinMaterial)
            }
        }
    }
}
