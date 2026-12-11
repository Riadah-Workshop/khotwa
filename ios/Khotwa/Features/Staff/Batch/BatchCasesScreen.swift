import SwiftUI

/// «التسجيل الجماعي»: write one case once (late, early leave, a note…) and record it for many students in one go.
/// Same rules as the website's batch form; the group is reviewed before it is saved.
struct BatchCasesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    @State private var draft: BatchCaseDraft
    @State private var problem: String?
    @State private var reviewing = false
    @State private var outcome: BatchOutcome?
    /// What the last saved group was, kept for the shared list.
    @State private var savedType = ""
    @State private var savedDay = ""

    init(staff: StaffStore) {
        self.staff = staff
        _draft = State(initialValue: BatchCaseDraft.new(schoolStart: staff.schoolStart))
    }

    var body: some View {
        Group {
            if staff.data != nil {
                form
            } else if let failure = staff.loadError {
                LoadFailure(message: failure) { Task { await staff.load() } }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("التسجيل الجماعي", "Group case entry"))
        .navigationBarTitleDisplayMode(.inline)
        .task { if staff.data == nil { await staff.load() } }
    }

    private var form: some View {
        List {
            introSection
            if let done = outcome { resultSection(done) }
            sharedSection
            if !CaseKinds.fields(for: draft.type).isEmpty { answersSection }
            writtenSection
            studentsSection
            footerSection
        }
        .listStyle(.insetGrouped)
        .scrollDismissesKeyboard(.interactively)
        .environment(\.calendar, DateText.calendar)
        .environment(\.timeZone, DateText.riyadh)
        .onChange(of: draft) { _ in problem = nil }
        .onAppear { staff.actionError = nil }
        .sheet(isPresented: $reviewing) {
            BatchReviewSheet(staff: staff, draft: draft, names: chosenNames, onSaved: saved)
        }
    }

    private var chosenNames: [String] {
        draft.studentIds.compactMap { staff.student($0)?.name }
    }

    // MARK: Sections

    private var introSection: some View {
        Section {
            Text(lang.t("اختر الطلاب؛ تُطبّق البيانات المشتركة على الطلاب المحددين، ويُحفظ لكل طالب سجل مستقل.", "Select students to apply shared details. Each receives a separate record."))
                .font(.subheadline)
        }
    }

    private func resultSection(_ done: BatchOutcome) -> some View {
        let line: String = BatchCases.resultLine(saved: done.saved.count, skipped: done.skipped, lang)
        return Section {
            Label(line, systemImage: "checkmark.circle.fill")
                .font(.subheadline.weight(.semibold))
                .foregroundColor(Tone.green.ink)
            if !done.skippedNames.isEmpty {
                Text(done.skippedNames.joined(separator: "، ")).font(.footnote).foregroundColor(.secondary)
            }
            if !done.saved.isEmpty {
                ShareLink(item: shareText(done)) {
                    Label(lang.t("مشاركة قائمة الطلاب", "Share the list of students"), systemImage: "square.and.arrow.up")
                }
            }
        }
    }

    private func shareText(_ done: BatchOutcome) -> String {
        let students: [StaffStudent] = done.saved.compactMap { staff.student($0.studentId) }
        return BatchCases.listText(type: savedType, day: savedDay, students: students, lang)
    }

    private var sharedSection: some View {
        Section(header: Text(lang.t("البيانات المشتركة", "Shared details"))) {
            DatePicker(
                lang.t("التاريخ والوقت — الرياض *", "Date and time — Riyadh *"),
                selection: Binding(get: { draft.shared.occurredAt }, set: { draft.move(to: $0) }),
                in: ...Date(),
                displayedComponents: [.date, .hourAndMinute]
            )
            Picker(lang.t("نوع الحالة *", "Kind of case *"), selection: Binding(
                get: { draft.type },
                set: { draft.start(type: $0, schoolStart: staff.schoolStart) }
            )) {
                ForEach(BatchCases.types, id: \.self) { type in
                    Text(CaseKinds.typeName(type, lang)).tag(type)
                }
            }
            Picker(lang.t("المتابعة", "Follow-up"), selection: $draft.shared.followStatus) {
                Text(lang.t("لا تحتاج إلى متابعة", "No follow-up needed")).tag("none")
                Text(lang.t("تحتاج إلى متابعة", "Needs follow-up")).tag("open")
            }
        }
    }

    private var answersSection: some View {
        Section(header: Text(CaseKinds.typeName(draft.type, lang))) {
            CaseAnswerRows(draft: $draft.shared)
        }
    }

    @ViewBuilder
    private var writtenSection: some View {
        if !CaseKinds.detailsFromFields(draft.type) {
            Section(header: Text(lang.t("تفاصيل الحالة للمجموعة *", "Shared case details *")), footer: Text("\(draft.shared.details.count) / 3000")) {
                TextEditor(text: Binding(get: { draft.shared.details }, set: { draft.shared.details = String($0.prefix(3000)) })).frame(minHeight: 90)
            }
        }
        if draft.type != CaseKinds.violation || draft.shared.extra["actionChoice"] == "أخرى" {
            Section(header: Text(lang.t("الإجراء المتخذ *", "Action taken *")), footer: Text("\(draft.shared.action.count) / 3000")) {
                TextEditor(text: Binding(get: { draft.shared.action }, set: { draft.shared.action = String($0.prefix(3000)) })).frame(minHeight: 70)
            }
        }
    }

    private var studentsSection: some View {
        Section(header: Text(lang.t("الطلاب", "Students"))) {
            NavigationLink {
                StudentMultiPicker(
                    staff: staff,
                    limit: BatchCases.studentsMax,
                    already: BatchCases.alreadyLate(staff.allCases, type: draft.type, day: draft.day),
                    alreadyNote: lang.t("مسجل بالتأخر اليوم المحدد", "Lateness already recorded on this date"),
                    selectLabel: lang.t("تحديد الطلاب المعروضين غير المسجلين", "Select displayed students not yet recorded"),
                    footer: lang.t("يمكن تحديد حتى 200 طالب في العملية الواحدة.", "Select up to 200 students per operation."),
                    picked: $draft.studentIds
                )
            } label: {
                studentsRow
            }
        }
    }

    private var studentsRow: some View {
        let count: Int = draft.studentIds.count
        let title: String = String(count) + " " + lang.t("طالب محدد", "students chosen")
        let preview: String = previewNames
        return VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.body.weight(.semibold))
            if preview.isEmpty {
                Text(lang.t("اختر الطلاب", "Choose the students")).font(.footnote).foregroundColor(.secondary)
            } else {
                Text(preview).font(.footnote).foregroundColor(.secondary).lineLimit(2)
            }
        }
    }

    /// The first names of the group, «and N more» after the third.
    private var previewNames: String {
        let names: [String] = chosenNames
        let first: String = names.prefix(3).joined(separator: "، ")
        if names.count > 3 { return first + " " + lang.t("و", "and") + " " + String(names.count - 3) + " " + lang.t("آخرين", "more") }
        return first
    }

    private var footerSection: some View {
        Section {
            if let text = problem {
                Label(text, systemImage: "exclamationmark.circle.fill").foregroundColor(Tone.red.ink).font(.footnote)
            }
            Button(lang.t("مراجعة وحفظ المجموعة", "Review and save the group")) { review() }
                .buttonStyle(PrimaryButtonStyle())
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .disabled(staff.saving)
        }
    }

    // MARK: Actions

    private func review() {
        problem = draft.problem(lang)
        guard problem == nil else { return }
        staff.actionError = nil
        reviewing = true
    }

    private func saved(_ done: BatchOutcome) {
        savedType = draft.type
        savedDay = draft.day
        outcome = done
        draft.finish()
    }
}
