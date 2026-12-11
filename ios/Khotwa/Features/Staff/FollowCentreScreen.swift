import SwiftUI
import UIKit

/// «مركز متابعة الغياب»: students with three school days in a row or ten absences, their follow-up, and the parent's message.
struct FollowCentreScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore

    enum Filter: String, CaseIterable, Identifiable {
        case open, done, all
        var id: String { rawValue }
    }

    @State private var filter = Filter.open
    @State private var query = ""
    @State private var edit: FollowEdit?
    @State private var preview: FollowRef?
    @State private var numberProblem: String?

    var body: some View {
        Group {
            if let data = store.data {
                list(data)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .sheet(item: $edit) { value in
            FollowEditSheet(store: store, draft: value).environmentObject(lang)
        }
        .sheet(item: $preview) { ref in
            FollowWhatsAppSheet(store: store, studentID: ref.id) { contact in updateAfterPreview(ref.id, contact: contact) }
                .environmentObject(lang)
        }
    }

    // MARK: The list

    private func rows(_ data: StaffData) -> [StaffAbsenceFollow] {
        let eligible = RepeatedAbsence.eligibleIDs(data)
        let words = query.trimmed
        var found: [StaffAbsenceFollow] = []
        for follow in data.absenceFollowups ?? [] {
            if filter != .all && follow.status != filter.rawValue { continue }
            if filter == .open && !eligible.contains(follow.studentId) { continue }
            let name: String = store.student(follow.studentId)?.name ?? ""
            if !words.isEmpty && !name.contains(words) { continue }
            found.append(follow)
        }
        return found.sorted { $0.lastAbsent > $1.lastAbsent }
    }

    private func filterLabel(_ value: Filter) -> String {
        switch value {
        case .open: return lang.t("المتابعات المفتوحة", "Open follow-ups")
        case .done: return lang.t("المتابعات المغلقة", "Closed follow-ups")
        case .all: return lang.t("كل المتابعات", "All follow-ups")
        }
    }

    private func list(_ data: StaffData) -> some View {
        let shown = rows(data)
        let eligible = RepeatedAbsence.eligibleIDs(data)
        let openCount = (data.absenceFollowups ?? []).filter { $0.status == "open" && eligible.contains($0.studentId) }.count
        let hint: String = lang.t("تفتح متابعة عند ٣ أيام دراسية متتالية أو ١٠ أيام غياب متراكمة. تُحفظ المتابعات السابقة وملاحظاتها في كل المتابعات، ويُؤكد إرسال واتساب يدويًا.", "Follow-up opens at 3 consecutive school days or 10 cumulative absence days. Previous follow-ups and notes remain in All follow-ups. WhatsApp sending is confirmed manually.")
        return List {
            Section {
                HStack {
                    Text(lang.t("مركز متابعة الغياب", "Absence follow-up center")).font(.headline)
                    Spacer()
                    Pill(text: String(openCount) + lang.t(" متابعة مفتوحة", " open follow-ups"), tone: .amber)
                }
                Picker(lang.t("حالة المتابعة", "Follow-up status"), selection: $filter) {
                    ForEach(Filter.allCases) { value in
                        Text(filterLabel(value)).tag(value)
                    }
                }
                .pickerStyle(.menu)
            } footer: {
                Text(hint)
            }
            Section {
                if shown.isEmpty {
                    EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد حالات متابعة مطابقة لمعيار ٣ أيام متتالية أو ١٠ أيام متراكمة.", "No follow-ups match 3 consecutive or 10 cumulative absence days."))
                }
                ForEach(shown) { follow in
                    card(follow, data)
                }
            }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("البحث عن طالب…", "Search for a student…"))
    }

    private func contactLabel(_ status: String) -> String {
        if status == "sent" { return lang.t("إرسال أكده المستخدم", "Sending confirmed by user") }
        if status == "opened" { return lang.t("تم فتح واتساب", "WhatsApp opened") }
        return lang.t("لم يسجل تواصل", "No contact recorded")
    }

    private func card(_ follow: StaffAbsenceFollow, _ data: StaffData) -> some View {
        let student = store.student(follow.studentId)
        let history = RepeatedAbsence.history(data.absenceEvents ?? [], studentID: follow.studentId)
        return VStack(alignment: .leading, spacing: 8) {
            cardHeader(follow, student)
            cardFacts(follow, student)
            cardButtons(follow, student)
            if numberProblem == follow.studentId {
                Text(lang.t("رقم ولي الأمر غير صالح لواتساب. راجعه في ملف الطالب.", "The parent phone number is not valid for WhatsApp. Review it in the student profile."))
                    .font(.footnote)
                    .foregroundColor(Tone.red.ink)
            }
            if !history.isEmpty {
                DisclosureGroup(lang.t("سجل الإجراءات", "Action history")) {
                    ForEach(history) { event in
                        historyRow(event)
                    }
                }
                .font(.footnote)
            }
        }
        .padding(.vertical, 4)
    }

    private func cardHeader(_ follow: StaffAbsenceFollow, _ student: StaffStudent?) -> some View {
        let isOpen: Bool = follow.status == "open"
        let stateText: String = isOpen ? lang.t("قيد المتابعة", "Open follow-up") : lang.t("مغلقة", "Closed")
        let stateTone: Tone = isOpen ? .amber : .green
        return HStack {
            NavigationLink(value: follow.studentId) {
                Text(student?.name ?? "").font(.subheadline.weight(.semibold))
            }
            Spacer()
            Pill(text: stateText, tone: stateTone)
        }
    }

    private func cardFacts(_ follow: StaffAbsenceFollow, _ student: StaffStudent?) -> some View {
        let grade: String = student?.grade ?? ""
        let classroom: String = student?.classroom ?? ""
        var line: String = grade + " / " + classroom
        line += lang.t(" • إجمالي الغياب: ", " • Total absences: ")
        line += String(follow.totalCount)
        line += lang.t(" • آخر غياب: ", " • Last absence: ")
        line += follow.lastAbsent
        let contact: String = lang.t("التواصل: ", "Contact: ") + contactLabel(follow.contactStatus)
        return VStack(alignment: .leading, spacing: 8) {
            Text(line).font(.footnote).foregroundColor(.secondary)
            Text(contact).font(.footnote)
            if !follow.notes.isEmpty { Text(follow.notes).font(.subheadline) }
        }
    }

    private func cardButtons(_ follow: StaffAbsenceFollow, _ student: StaffStudent?) -> some View {
        let phone: String = student?.phone ?? ""
        let canPrepare: Bool = !phone.isEmpty && follow.contactStatus != "sent"
        return HStack(spacing: 8) {
            if follow.status != "done" {
                Button(lang.t("تحديث المتابعة", "Update follow-up")) { openEdit(follow.studentId, contact: nil) }
                    .buttonStyle(SoftButtonStyle(tone: .green))
                    .disabled(store.saving)
            } else {
                Pill(text: lang.t("تمت المتابعة", "Follow-up completed"), tone: .green)
            }
            if canPrepare {
                Button(lang.t("تجهيز واتساب", "Prepare WhatsApp message")) { prepare(follow, phone) }
                    .buttonStyle(SoftButtonStyle(tone: .blue))
                    .disabled(store.saving)
            }
        }
    }

    private func historyRow(_ event: StaffAbsenceEvent) -> some View {
        let when: String = DateText.stamp(fromISO: event.createdAt ?? "", lang.language)
        let by: String = (event.actor ?? "") + " • " + when
        return VStack(alignment: .leading, spacing: 2) {
            Text(event.notes).font(.footnote)
            Text(by).font(.caption).foregroundColor(.secondary)
        }
        .padding(.vertical, 2)
    }

    // MARK: Actions

    private func openEdit(_ studentID: String, contact: String?) {
        guard let follow = store.absenceFollow(of: studentID) else { return }
        edit = FollowEdit(studentID: studentID, status: follow.status, contact: contact ?? follow.contactStatus, notes: follow.notes)
    }

    /// The message sheet closes first; the update form opens once it is gone (two sheets cannot swap in the same moment).
    private func updateAfterPreview(_ studentID: String, contact: String) {
        preview = nil
        Task {
            try? await Task.sleep(nanoseconds: 500_000_000)
            openEdit(studentID, contact: contact)
        }
    }

    private func prepare(_ follow: StaffAbsenceFollow, _ phone: String) {
        if store.saving || follow.contactStatus == "sent" { return }
        if RepeatedAbsence.phone(phone).isEmpty {
            numberProblem = follow.studentId
            return
        }
        numberProblem = nil
        preview = FollowRef(id: follow.studentId)
    }
}

struct FollowRef: Identifiable, Hashable {
    let id: String
}

/// What the person is changing in a follow-up.
struct FollowEdit: Identifiable, Equatable {
    var id: String { studentID }
    let studentID: String
    var status: String
    var contact: String
    var notes: String
}

/// «تحديث متابعة الغياب»: the status, the contact state and the notes that say what was done (required).
struct FollowEditSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffStore
    @State var draft: FollowEdit

    private var canSave: Bool { !draft.notes.trimmed.isEmpty && !store.saving }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        NavigationStack {
            Form {
                choicesSection
                notesSection
                saveSection
            }
            .navigationTitle(lang.t("تحديث متابعة الغياب", "Update absence follow-up"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { cancelButton }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
        }
    }

    private var choicesSection: some View {
        Section {
            Picker(lang.t("حالة المتابعة", "Follow-up status"), selection: $draft.status) {
                Text(lang.t("قيد المتابعة", "Open follow-up")).tag("open")
                Text(lang.t("إغلاق المتابعة", "Close follow-up")).tag("done")
            }
            Picker(lang.t("حالة التواصل", "Contact status"), selection: $draft.contact) {
                Text(lang.t("لم يسجل تواصل", "No contact recorded")).tag("none")
                Text(lang.t("تم فتح واتساب", "WhatsApp opened")).tag("opened")
                Text(lang.t("أؤكد أنني أرسلت الرسالة يدويًا", "Confirm message sent manually")).tag("sent")
            }
        }
    }

    private var notesSection: some View {
        Section {
            TextEditor(text: $draft.notes)
                .frame(minHeight: 120)
                .onChange(of: draft.notes) { value in
                    if value.count > 3000 { draft.notes = String(value.prefix(3000)) }
                }
        } header: {
            Text(lang.t("الإجراء والملاحظات *", "Action and notes *"))
        } footer: {
            Text(lang.t("وثّق نتيجة التواصل أو إجراء المتابعة…", "Record the contact outcome or follow-up action…"))
        }
    }

    private var saveSection: some View {
        Section {
            if store.saving {
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
            } else {
                Button(lang.t("حفظ المتابعة", "Save follow-up")) { save() }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!canSave)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
    }

    private var cancelButton: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button(lang.t("إلغاء", "Cancel")) {
                store.actionError = nil
                dismiss()
            }
        }
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private func save() {
        let kind: String = draft.contact == "sent" ? "sent" : "update"
        let value = draft
        Task {
            let saved = await store.absenceFollow(value.studentID, status: value.status, contact: value.contact, notes: value.notes, kind: kind)
            if saved { dismiss() }
        }
    }
}

/// «رسالة متابعة الغياب المتكرر»: the website's message (read only), WhatsApp opened with it (recorded once), copy, and on to the update.
struct FollowWhatsAppSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: StaffStore
    let studentID: String
    let onUpdate: (String) -> Void

    @State private var logged = false
    @State private var notice = ""

    private var student: StaffStudent? { store.student(studentID) }
    private var follow: StaffAbsenceFollow? { store.absenceFollow(of: studentID) }
    private var number: String { RepeatedAbsence.phone(student?.phone ?? "") }

    private var message: String {
        guard let follow = follow else { return "" }
        let school: String = store.schoolName.trimmed.isEmpty ? AttendanceLogic.fallbackSchool : store.schoolName
        return RepeatedAbsence.message(name: student?.name ?? "", total: follow.totalCount, lastAbsent: follow.lastAbsent, school: school)
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        NavigationStack {
            Form {
                whoSection
                messageSection
                if !notice.isEmpty {
                    Section { Text(notice).font(.footnote) }
                }
                buttonsSection
            }
            .navigationTitle(lang.t("رسالة متابعة الغياب المتكرر", "Repeated absence follow-up message"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { closeButton }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
        }
    }

    private var whoSection: some View {
        let name: String = student?.name ?? ""
        let digits: String = "+" + number
        return Section {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.body.weight(.semibold))
                Text(digits).font(.footnote).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
            }
        }
    }

    private var messageSection: some View {
        let hint: String = lang.t("اضغط فتح واتساب، ثم أرسل الرسالة من واتساب. فتح الرابط وحده لا يؤكد الإرسال.", "Open WhatsApp, then send the message there. Opening the link does not confirm sending.")
        return Section {
            Text(message).font(.subheadline).textSelection(.enabled)
        } header: {
            Text(lang.t("نص الرسالة", "Message text"))
        } footer: {
            Text(hint)
        }
    }

    private var buttonsSection: some View {
        Section {
            Button(lang.t("فتح واتساب بالرسالة", "Open WhatsApp with message")) { openWhatsApp() }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(store.saving || number.isEmpty)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            Button(lang.t("نسخ الرسالة", "Copy message")) { copy() }
                .buttonStyle(SoftButtonStyle(tone: .blue))
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            Button(lang.t("تحديث المتابعة", "Update follow-up")) { update() }
                .buttonStyle(SoftButtonStyle(tone: .green))
                .disabled(store.saving)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
        }
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button(lang.t("إغلاق", "Close")) {
                store.actionError = nil
                dismiss()
            }
        }
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private func openWhatsApp() {
        guard let follow = follow, let url = RepeatedAbsence.whatsappURL(phone: student?.phone ?? "", message: message) else { return }
        let alreadyLogged = logged
        Task {
            if !alreadyLogged {
                let recorded = await store.absenceFollow(studentID, status: follow.status, contact: "opened", notes: RepeatedAbsence.openedNote, kind: "opened")
                if recorded {
                    logged = true
                    notice = lang.t("فُتح رابط واتساب وسُجّلت محاولة التواصل. أكّد الإرسال بعد إرساله يدويًا.", "The WhatsApp link was opened and the contact attempt recorded. Confirm sending after sending manually.")
                } else {
                    notice = lang.t("تعذّر توثيق محاولة التواصل. رابط واتساب ونسخ الرسالة ما زالا متاحين.", "The contact attempt could not be recorded. You can still open WhatsApp or copy the message.")
                }
                store.actionError = nil
            }
            openURL(url)
        }
    }

    private func copy() {
        UIPasteboard.general.string = message
        notice = lang.t("تم نسخ الرسالة. الصقها في محادثة ولي الأمر وأرسلها يدويًا.", "Message copied. Paste it into the parent chat and send it manually.")
    }

    private func update() {
        let current: String = follow?.contactStatus ?? "none"
        let contact: String = current == "sent" ? "sent" : (logged ? "opened" : current)
        onUpdate(contact)
    }
}
