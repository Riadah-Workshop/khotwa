import SwiftUI

// MARK: Absence notices («إبلاغات الغياب»)

/// What parents told the school about a child's absence: today's, the excuses for days already gone («السابقة»: a parent may send one until the fifth
/// school day after the absence) and the coming ones. The absence officer already sees today's children flagged; here Student Affairs reads them by
/// class, opens the report and marks them read («قرأتها»), which is the review the parent sees.
struct StaffAbsenceNoticesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CommunicationStore
    @State private var document: ReceiptDoc?

    private var mode: Binding<String> {
        Binding(get: { store.noticeMode }, set: { value in Task { await store.selectNoticeMode(value) } })
    }

    private var chips: [ChipItem<String>] {
        [
            ChipItem(id: "today", label: lang.t("اليوم", "Today"), badge: max(store.unseenNotices - store.unseenPastNotices, 0)),
            ChipItem(id: "past", label: lang.t("السابقة", "Past excuses"), badge: store.unseenPastNotices),
            ChipItem(id: "upcoming", label: lang.t("القادمة", "Upcoming")),
        ]
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private struct NoticeGroup: Identifiable {
        let name: String
        let rows: [StaffNotice]
        var id: String { name }
    }

    /// The notices by class, in the order the server sent them.
    private func groups(_ list: StaffNoticeList) -> [NoticeGroup] {
        var order: [String] = []
        var byClass: [String: [StaffNotice]] = [:]
        for notice in list.notices {
            let name = classLabel(notice.grade, notice.classroom)
            if byClass[name] == nil { order.append(name) }
            byClass[name, default: []].append(notice)
        }
        return order.map { NoticeGroup(name: $0, rows: byClass[$0] ?? []) }
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: mode)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.loadError, store.notices == nil {
                        LoadFailure(message: message) { Task { await store.loadNotices() } }
                    } else if let list = store.notices {
                        content(list)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .refreshable { await store.loadNotices() }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("إبلاغات الغياب", "Absence notices"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadNotices() }
        .sheet(item: $document) { doc in ReceiptViewer(doc: doc, title: lang.t("مرفق الإبلاغ", "Notice attachment")) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    @ViewBuilder
    private func content(_ list: StaffNoticeList) -> some View {
        if let day = list.day {
            Text(DateText.long(day, lang.language)).font(.footnote).foregroundColor(.secondary)
        }
        let unseen = list.notices.filter { !$0.seen }.map { $0.id }
        if !unseen.isEmpty {
            Button {
                Task { await store.markNoticesSeen(unseen) }
            } label: {
                Label(lang.t("قرأتها كلها (\(unseen.count))", "Mark all as read (\(unseen.count))"), systemImage: "checkmark.circle")
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            .disabled(store.marking)
        }
        if list.notices.isEmpty {
            EmptyState(icon: "calendar.badge.checkmark", title: lang.t("لا توجد إبلاغات", "No notices"), message: lang.t("ستظهر هنا إبلاغات الأولياء وأعذارهم عن غياب أبنائهم.", "Parents' notices and excuses about their children's absence will appear here."))
        } else {
            ForEach(groups(list)) { group in
                VStack(alignment: .leading, spacing: 10) {
                    Text(group.name.isEmpty ? lang.t("بلا فصل", "No class") : group.name).font(.headline)
                    ForEach(group.rows) { notice in row(notice) }
                }
                .card()
            }
        }
    }

    private func row(_ notice: StaffNotice) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(notice.studentName).font(.subheadline.weight(.bold))
                if !notice.seen { Pill(text: lang.t("جديد", "New"), tone: .red) }
                Spacer()
                Pill(text: AbsenceKinds.label(notice.kind, lang), tone: .blue)
            }
            Text(notice.from == notice.to
                 ? DateText.long(notice.from, lang.language)
                 : DateText.short(notice.from, lang.language) + " – " + DateText.short(notice.to, lang.language))
                .font(.footnote)
                .foregroundColor(.secondary)
            if !notice.note.isEmpty { Text(notice.note).font(.footnote) }
            HStack(spacing: 10) {
                if let file = notice.file {
                    Button {
                        Task { document = await store.attachment(for: notice) }
                    } label: {
                        Label(file.name, systemImage: "paperclip").lineLimit(1)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
                if !notice.seen {
                    Button(lang.t("قرأتها", "Mark read")) { Task { await store.markNoticesSeen([notice.id]) } }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(store.marking)
                } else if !notice.seenBy.isEmpty {
                    Text(lang.t("قرأها ", "Read by ") + notice.seenBy).font(.caption).foregroundColor(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: Parents' notes («ملاحظات الأسر»)

/// What parents wrote about their children (health, allergy, diet, mental, learning, social, family). New ones first; the agent reads them, marks
/// them read and opens the child's family file with the emergency contacts.
struct StaffFamilyNotesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CommunicationStore

    private var scope: Binding<String> {
        Binding(get: { store.noteScope }, set: { value in Task { await store.selectNoteScope(value) } })
    }

    private var chips: [ChipItem<String>] {
        [
            ChipItem(id: "new", label: lang.t("الجديدة", "New"), badge: store.unseenNotes),
            ChipItem(id: "all", label: lang.t("الكل", "All")),
        ]
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: scope)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.loadError, store.notes == nil {
                        LoadFailure(message: message) { Task { await store.loadNotes() } }
                    } else if let list = store.notes {
                        content(list)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .refreshable { await store.loadNotes() }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("ملاحظات الأسر", "Family notes"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadNotes() }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    @ViewBuilder
    private func content(_ list: StaffNoteList) -> some View {
        let unseen = list.notes.filter { !$0.seen }.map { $0.id }
        if !unseen.isEmpty {
            Button {
                Task { await store.markNotesSeen(unseen) }
            } label: {
                Label(lang.t("قرأتها كلها (\(unseen.count))", "Mark all as read (\(unseen.count))"), systemImage: "checkmark.circle")
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            .disabled(store.marking)
        }
        if list.notes.isEmpty {
            EmptyState(icon: "heart.text.square", title: lang.t("لا توجد ملاحظات", "No notes"), message: lang.t("ستظهر هنا ملاحظات الأولياء عن أبنائهم.", "Parents' notes about their children will appear here."))
        } else {
            ForEach(list.notes) { note in
                VStack(alignment: .leading, spacing: 8) {
                    NavigationLink {
                        StaffFamilyFileView(studentId: note.studentId, studentName: note.studentName)
                    } label: {
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(note.studentName).font(.subheadline.weight(.bold))
                                Text(classLabel(note.grade, note.classroom)).font(.caption).foregroundColor(.secondary)
                            }
                            Spacer()
                            Image(systemName: "chevron.forward").font(.caption).foregroundColor(.secondary)
                        }
                    }
                    .buttonStyle(.plain)
                    NoteBlock(note: note)
                    if !note.seen {
                        Button(lang.t("قرأتها", "Mark read")) { Task { await store.markNotesSeen([note.id]) } }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .disabled(store.marking)
                    } else if !note.seenBy.isEmpty {
                        Text(lang.t("قرأها ", "Read by ") + note.seenBy).font(.caption).foregroundColor(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .card()
            }
        }
    }
}

/// One parent's note: its kind, its words, and whether the parent shared it with the cafeteria.
struct NoteBlock: View {
    @EnvironmentObject private var lang: LanguageStore
    let note: StaffNote

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Pill(text: FamilyKinds.category(note.category, lang), tone: FamilyKinds.food.contains(note.category) ? .amber : .violet)
                if note.share { Pill(text: lang.t("يظهر لمقصف فسحتي", "Shown to the cafeteria"), tone: .teal, icon: "fork.knife") }
                if !note.seen { Pill(text: lang.t("جديدة", "New"), tone: .red) }
            }
            Text(note.text).font(.subheadline)
            Text(DateText.stamp(fromISO: note.updatedAt, lang.language)).font(.caption).foregroundColor(.secondary)
        }
    }
}

// MARK: One student's family file

/// The emergency contacts (with a call button) and the notes the parents gave for one student.
struct StaffFamilyFileView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @StateObject private var store = FamilyFileStore()
    let studentId: String
    let studentName: String

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let message = store.loadError, store.file == nil {
                    LoadFailure(message: message) { Task { await store.load(studentId) } }
                } else if let file = store.file {
                    contacts(file.contacts)
                    notes(file.notes)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(studentName)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.load(studentId) }
        .task {
            store.attach(session: session, lang: lang)
            await store.load(studentId)
        }
    }

    private func contacts(_ list: [FamilyStaffContact]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("جهات الاتصال للطوارئ", "Emergency contacts")).font(.headline)
            if list.isEmpty {
                Text(lang.t("لم يضف ولي الأمر جهات اتصال.", "The parent has not added any contacts.")).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(list) { contact in
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(contact.name).font(.subheadline.weight(.semibold))
                        Text(relation(contact)).font(.caption).foregroundColor(.secondary)
                        Text(contact.phone).font(.footnote).monospacedDigit()
                    }
                    Spacer()
                    if let url = callURL(contact.phone) {
                        Link(destination: url) {
                            Image(systemName: "phone.fill")
                                .foregroundColor(.white)
                                .frame(width: 38, height: 38)
                                .background(Tone.green.ink)
                                .clipShape(Circle())
                        }
                        .accessibilityLabel(lang.t("اتصال", "Call") + " " + contact.name)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func notes(_ list: [StaffNote]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("ملاحظات الولي", "The parent's notes")).font(.headline)
            if list.isEmpty {
                Text(lang.t("لا توجد ملاحظات.", "No notes.")).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(list) { note in
                NoteBlock(note: note)
                if note.id != list.last?.id { Divider() }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func relation(_ contact: FamilyStaffContact) -> String {
        if contact.relation == "other", !contact.relationText.isEmpty { return contact.relationText }
        return FamilyKinds.relation(contact.relation, lang)
    }

    /// `tel:` with the digits only (and a leading +), so a number written with spaces or dashes still dials.
    private func callURL(_ phone: String) -> URL? {
        let digits = phone.filter { $0.isNumber || $0 == "+" }
        guard digits.count >= 5 else { return nil }
        return URL(string: "tel:" + digits)
    }
}
