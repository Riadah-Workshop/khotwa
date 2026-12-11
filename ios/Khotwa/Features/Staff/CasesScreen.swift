import SwiftUI

/// A request to open the case form (a new case, or an edit).
struct CaseFormRequest: Identifiable {
    let id = UUID()
    let draft: CaseDraft
}

/// The sheets every case screen can open: the case form and the parent notice (offered right after «save and notify»).
struct CaseSheets: ViewModifier {
    @ObservedObject var store: StaffStore
    let recorder: String
    @Binding var form: CaseFormRequest?
    @Binding var notice: CaseRef?

    func body(content: Content) -> some View {
        content
            .sheet(item: $form) { request in
                CaseFormScreen(store: store, draft: request.draft, recorder: recorder) { id, notify in
                    guard notify else { return }
                    // The form sheet is still closing: wait for it before the next one opens.
                    Task {
                        try? await Task.sleep(nanoseconds: 700_000_000)
                        notice = CaseRef(id: id)
                    }
                }
            }
            .sheet(item: $notice) { ref in
                ParentNoticeSheet(store: store, caseID: ref.id)
            }
    }
}

extension View {
    func caseSheets(store: StaffStore, recorder: String, form: Binding<CaseFormRequest?>, notice: Binding<CaseRef?>) -> some View {
        modifier(CaseSheets(store: store, recorder: recorder, form: form, notice: notice))
    }
}

enum CaseFilter: String, CaseIterable, Identifiable {
    case all, follow, today
    var id: String { rawValue }
}

/// «الحالات»: every case of the school, newest first, with the ones that need follow-up one tap away.
struct CasesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let account: Account

    @State private var filter = CaseFilter.all
    @State private var type = ""
    @State private var query = ""
    @State private var form: CaseFormRequest?
    @State private var notice: CaseRef?

    private let limit = 150

    var body: some View {
        NavigationStack {
            Group {
                if let message = store.loadError, store.data == nil {
                    LoadFailure(message: message) { Task { await store.load() } }
                } else if store.data == nil {
                    ProgressView()
                } else {
                    list
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الحالات", "Cases"))
            .searchable(text: $query, prompt: lang.t("اسم الطالب أو نوع الحالة أو التفاصيل", "Student, kind of case or details"))
            .refreshable { await store.load() }
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        form = CaseFormRequest(draft: CaseDraft.new(schoolStart: store.schoolStart))
                    } label: {
                        Image(systemName: "plus.circle.fill")
                    }
                    .disabled(store.data == nil)
                    .accessibilityLabel(lang.t("حالة جديدة", "New case"))
                }
            }
            .navigationDestination(for: String.self) { id in
                StudentDetailView(store: store, studentID: id, recorder: account.name)
            }
            .navigationDestination(for: CaseRef.self) { ref in
                CaseDetailView(store: store, caseID: ref.id, recorder: account.name)
            }
            .caseSheets(store: store, recorder: account.name, form: $form, notice: $notice)
        }
    }

    private var shown: [StaffCase] {
        let today = DateText.today()
        let words = query.trimmed.split(separator: " ").map(String.init)
        return store.allCases.filter { saved in
            switch filter {
            case .all: break
            case .follow: if saved.followStatus != "open" { return false }
            case .today: if DateText.riyadhDay(fromISO: saved.occurredAt ?? "") != today { return false }
            }
            if !type.isEmpty && saved.type != type { return false }
            if words.isEmpty { return true }
            let haystack = (store.student(saved.studentId)?.name ?? "") + " " + saved.type + " " + (saved.details ?? "")
            return words.allSatisfy { haystack.localizedStandardContains($0) }
        }
    }

    private var list: some View {
        let rows = shown
        return List {
            Section {
                Picker(lang.t("عرض", "Show"), selection: $filter) {
                    Text(lang.t("الكل", "All")).tag(CaseFilter.all)
                    Text(lang.t("تحتاج متابعة", "Follow-up") + " (\(store.followUpCount))").tag(CaseFilter.follow)
                    Text(lang.t("اليوم", "Today")).tag(CaseFilter.today)
                }
                .pickerStyle(.segmented)
                Picker(lang.t("نوع الحالة", "Kind of case"), selection: $type) {
                    Text(lang.t("كل الأنواع", "All kinds")).tag("")
                    ForEach(CaseKinds.types, id: \.self) { kind in
                        Text(CaseKinds.typeName(kind, lang)).tag(kind)
                    }
                }
            }
            Section {
                ForEach(rows.prefix(limit)) { saved in
                    NavigationLink(value: CaseRef(id: saved.id)) {
                        CaseListRow(store: store, saved: saved)
                    }
                }
            } footer: {
                if rows.count > limit {
                    Text(lang.t("يظهر أحدث \(limit) حالة. استخدم البحث أو التصفية لتضييق القائمة.", "Showing the latest \(limit). Use search or the filters to narrow the list."))
                }
            }
        }
        .listStyle(.insetGrouped)
        .overlay {
            if rows.isEmpty {
                EmptyState(
                    icon: filter == .follow ? "checkmark.seal" : "doc.text.magnifyingglass",
                    title: filter == .follow ? lang.t("لا توجد حالات تحتاج متابعة", "Nothing needs follow-up") : lang.t("لا توجد حالات", "No cases")
                )
            }
        }
    }
}

struct CaseListRow: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let saved: StaffCase

    var body: some View {
        let tone = CaseKinds.tone(saved.type)
        let name: String = store.student(saved.studentId)?.name ?? lang.t("طالب مؤرشف", "Archived student")
        return HStack(alignment: .top, spacing: 12) {
            Image(systemName: CaseKinds.icon(saved.type))
                .font(.subheadline.weight(.semibold))
                .foregroundColor(tone.ink)
                .frame(width: 34, height: 34)
                .background(tone.soft)
                .clipShape(Circle())
            VStack(alignment: .leading, spacing: 4) {
                Text(name).font(.subheadline.weight(.semibold))
                Text(CaseKinds.typeName(saved.type, lang)).font(.footnote).foregroundColor(tone.ink)
                Text(DateText.stamp(fromISO: saved.occurredAt ?? "", lang.language)).font(.caption).foregroundColor(.secondary)
                if let details = saved.details, !details.isEmpty {
                    Text(details).font(.footnote).foregroundColor(.secondary).lineLimit(2)
                }
                HStack(spacing: 6) {
                    if let pill = FollowStyle.pill(saved.followStatus, lang) { Pill(text: pill.0, tone: pill.1) }
                    if store.isNotified(saved.id) { Pill(text: lang.t("أُشعر ولي الأمر", "Parent notified"), tone: .green, icon: "checkmark") }
                }
            }
        }
        .padding(.vertical, 4)
    }
}

/// One case: what was recorded, the follow-up, the parent notices, and the edit.
struct CaseDetailView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let caseID: String
    let recorder: String

    @State private var form: CaseFormRequest?
    @State private var notice: CaseRef?
    @State private var following = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let saved = store.savedCase(caseID) {
                    header(saved)
                    facts(saved)
                    followUp(saved)
                    parent(saved)
                } else {
                    EmptyState(icon: "doc.questionmark", title: lang.t("الحالة غير موجودة", "Case not found"))
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("تفاصيل الحالة", "Case details"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if let saved = store.savedCase(caseID) {
                    Button(lang.t("تعديل", "Edit")) { form = CaseFormRequest(draft: CaseDraft.editing(saved)) }
                }
            }
        }
        .refreshable { await store.reload() }
        .caseSheets(store: store, recorder: recorder, form: $form, notice: $notice)
        .sheet(isPresented: $following) { FollowSheet(store: store, caseID: caseID) }
    }

    private func header(_ saved: StaffCase) -> some View {
        let tone = CaseKinds.tone(saved.type)
        let student = store.student(saved.studentId)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Image(systemName: CaseKinds.icon(saved.type))
                    .font(.headline)
                    .foregroundColor(tone.ink)
                    .frame(width: 42, height: 42)
                    .background(tone.soft)
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(CaseKinds.typeName(saved.type, lang)).font(.headline)
                    Text(DateText.stamp(fromISO: saved.occurredAt ?? "", lang.language)).font(.footnote).foregroundColor(.secondary)
                }
            }
            if let student = student {
                NavigationLink(value: student.id) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(student.name).font(.subheadline.weight(.semibold)).foregroundColor(.primary)
                            Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
                        }
                        Spacer()
                        Image(systemName: lang.language.isArabic ? "chevron.left" : "chevron.right").foregroundColor(.secondary)
                    }
                }
                .buttonStyle(.plain)
            }
            if let actor = saved.actor, !actor.isEmpty {
                Text(lang.t("سجّلها: ", "Recorded by: ") + actor).font(.caption).foregroundColor(.secondary)
            }
        }
        .card()
    }

    private func facts(_ saved: StaffCase) -> some View {
        let rows = CaseKinds.rows(saved.type, CaseKinds.values(fromJSON: saved.extra), lang)
        return VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                fact(row.0, row.1)
            }
            if !CaseKinds.detailsFromFields(saved.type), let details = saved.details, !details.isEmpty {
                fact(lang.t("التفاصيل", "Details"), details)
            }
            if let action = saved.action, !action.isEmpty {
                fact(lang.t("الإجراء المتخذ", "Action taken"), action)
            }
        }
        .card()
    }

    private func fact(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundColor(.secondary)
            Text(value).font(.subheadline)
        }
    }

    private func followUp(_ saved: StaffCase) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                SectionHeader(title: lang.t("المتابعة", "Follow-up"))
                Spacer()
                if let pill = FollowStyle.pill(saved.followStatus, lang) { Pill(text: pill.0, tone: pill.1) }
                else { Pill(text: lang.t("لا تحتاج متابعة", "No follow-up"), tone: .slate) }
            }
            if let outcome = saved.outcome, !outcome.isEmpty {
                fact(lang.t("نتيجة المتابعة", "Result"), outcome)
            }
            if saved.followStatus == "open" {
                Button(lang.t("تحديث المتابعة", "Update follow-up")) { following = true }
                    .buttonStyle(PrimaryButtonStyle(tone: .amber))
            }
        }
        .card()
    }

    private func parent(_ saved: StaffCase) -> some View {
        let history = store.contactsByCase[saved.id] ?? []
        let notified = store.isNotified(saved.id)
        let student = store.student(saved.studentId)
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                SectionHeader(title: lang.t("إشعار ولي الأمر", "Parent notice"))
                Spacer()
                if notified { Pill(text: lang.t("تم الإشعار", "Notified"), tone: .green, icon: "checkmark") }
            }
            ForEach(history) { contact in
                HStack {
                    Text(contact.status == "sent" ? lang.t("تم تأكيد الإرسال", "Sent") : lang.t("فُتح واتساب", "WhatsApp opened")).font(.subheadline)
                    Spacer()
                    Text(DateText.stamp(fromISO: contact.createdAt ?? "", lang.language)).font(.caption).foregroundColor(.secondary)
                }
            }
            if history.isEmpty {
                Text(lang.t("لم يُشعر ولي الأمر بعد.", "The parent has not been notified yet.")).font(.footnote).foregroundColor(.secondary)
            }
            if !notified {
                if StaffFigures.whatsappNumber(student?.phone) != nil {
                    Button(lang.t("إشعار ولي الأمر", "Notify the parent")) { notice = CaseRef(id: saved.id) }
                        .buttonStyle(SoftButtonStyle(tone: .green))
                } else {
                    Text(lang.t("لا يوجد رقم صالح لولي الأمر. حدّثه في إدارة الطلاب بالموقع.", "There is no valid number for the parent. Update it in student management on the website."))
                        .font(.footnote)
                        .foregroundColor(Tone.amber.ink)
                }
            }
        }
        .card()
    }
}
