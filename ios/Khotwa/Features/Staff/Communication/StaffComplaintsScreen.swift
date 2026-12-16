import SwiftUI

/// «الشكاوى»: what parents wrote about their children (hit, bad words, bullying, belongings, safety). New ones first; the agent opens one, investigates,
/// answers the parent on the same ticket, writes private notes only the school sees, and closes it.
struct StaffComplaintsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CommunicationStore

    private var scope: Binding<String> {
        Binding(get: { store.complaintScope }, set: { value in Task { await store.selectComplaintScope(value) } })
    }

    private var chips: [ChipItem<String>] {
        [
            ChipItem(id: "open", label: lang.t("المفتوحة", "Open"), badge: store.waitingComplaints),
            ChipItem(id: "all", label: lang.t("الكل", "All")),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: scope)
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.loadError, store.complaints == nil {
                        LoadFailure(message: message) { Task { await store.loadComplaints() } }
                    } else if let list = store.complaints {
                        if list.complaints.isEmpty {
                            EmptyState(icon: "checkmark.shield", title: lang.t("لا توجد شكاوى", "No complaints"), message: lang.t("ستظهر هنا شكاوى أولياء الأمور عن أبنائهم.", "Parents' complaints about their children will appear here."))
                        } else {
                            ForEach(list.complaints) { complaint in
                                NavigationLink {
                                    StaffComplaintThread(store: store, complaintId: complaint.id)
                                } label: {
                                    row(complaint)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .refreshable { await store.loadComplaints() }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الشكاوى", "Complaints"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadComplaints() }
    }

    private func row(_ complaint: StaffComplaint) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(complaint.studentName).font(.subheadline.weight(.bold))
                if complaint.unread { Pill(text: lang.t("جديدة لديك", "Needs you"), tone: .red) }
                Spacer()
                Pill(text: StaffComplaintLabels.status(complaint.status, lang), tone: ComplaintKinds.tone(complaint.status))
            }
            Text(classLabel(complaint.grade, complaint.classroom)).font(.caption).foregroundColor(.secondary)
            Text(ComplaintKinds.label(complaint.kind, lang)).font(.footnote.weight(.semibold))
            Text(complaint.details).font(.footnote).foregroundColor(.secondary).lineLimit(2)
            Text(DateText.stamp(fromISO: complaint.updatedAt, lang.language)).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

/// One ticket: what the parent wrote, the conversation, the school's private notes, and the agent's answer.
struct StaffComplaintThread: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CommunicationStore
    let complaintId: String

    @State private var mode = "reply"
    @State private var text = ""
    @State private var status = "answered"
    @State private var asking: String?

    private var detail: StaffComplaintDetail? {
        store.thread?.complaint.id == complaintId ? store.thread : nil
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let detail = detail {
                    header(detail.complaint)
                    if let line = store.notice {
                        Label(line, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink)
                    }
                    ForEach(detail.messages) { message in bubble(message) }
                    if detail.messages.isEmpty {
                        Text(lang.t("لم يُكتب شيء بعد على هذه الشكوى.", "Nothing has been written on this complaint yet.")).font(.footnote).foregroundColor(.secondary)
                    }
                    if detail.complaint.status == "closed" {
                        Label(lang.t("هذه الشكوى مغلقة. لا تُقبل رسائل جديدة عليها.", "This complaint is closed. It takes no new messages."), systemImage: "lock.fill")
                            .font(.footnote)
                            .foregroundColor(.secondary)
                    } else {
                        composer(detail.complaint)
                    }
                } else if let message = store.actionError {
                    LoadFailure(message: message) { Task { await store.openComplaint(complaintId) } }
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الشكوى", "Complaint"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.openComplaint(complaintId) }
        .toolbar { menu }
        .confirmationDialog(question, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
            if asking == "closed" {
                Button(lang.t("إغلاق الشكوى", "Close the complaint"), role: .destructive) { Task { _ = await store.setStatus(complaintId, status: "closed") } }
            } else {
                Button(lang.t("بدء التحقيق", "Start investigating")) { Task { _ = await store.setStatus(complaintId, status: "investigating") } }
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        } message: {
            Text(lang.t("سيصل إشعار لولي الأمر. لا يمكن إعادة فتح الشكوى بعد إغلاقها.", "The parent is notified. A complaint cannot be reopened once it is closed."))
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var question: String {
        asking == "closed"
            ? lang.t("إغلاق هذه الشكوى دون رسالة؟", "Close this complaint without a message?")
            : lang.t("بدء التحقيق في هذه الشكوى؟", "Start investigating this complaint?")
    }

    @ToolbarContentBuilder
    private var menu: some ToolbarContent {
        ToolbarItem(placement: .primaryAction) {
            if let detail = detail, detail.complaint.status != "closed" {
                Menu {
                    if detail.complaint.status != "investigating" {
                        Button { asking = "investigating" } label: { Label(lang.t("بدء التحقيق", "Start investigating"), systemImage: "magnifyingglass") }
                    }
                    Button(role: .destructive) { asking = "closed" } label: { Label(lang.t("إغلاق دون رسالة", "Close without a message"), systemImage: "lock") }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel(lang.t("إجراءات", "Actions"))
            }
        }
    }

    private func header(_ complaint: StaffComplaint) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(complaint.studentName).font(.headline)
                Spacer()
                Pill(text: StaffComplaintLabels.status(complaint.status, lang), tone: ComplaintKinds.tone(complaint.status))
            }
            Text(classLabel(complaint.grade, complaint.classroom)).font(.caption).foregroundColor(.secondary)
            Text(ComplaintKinds.label(complaint.kind, lang)).font(.subheadline.weight(.semibold))
            Text(complaint.details).font(.subheadline)
            if !complaint.eventDay.isEmpty {
                Label(DateText.long(complaint.eventDay, lang.language), systemImage: "calendar").font(.footnote).foregroundColor(.secondary)
            }
            if !complaint.place.isEmpty {
                Label(complaint.place, systemImage: "mappin.and.ellipse").font(.footnote).foregroundColor(.secondary)
            }
            if !complaint.people.isEmpty {
                Label(complaint.people, systemImage: "person.2").font(.footnote).foregroundColor(.secondary)
            }
            Text(DateText.stamp(fromISO: complaint.createdAt, lang.language)).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func bubble(_ message: StaffComplaintMessage) -> some View {
        let isNote = message.by == "note"
        let tone: Tone = message.by == "parent" ? .slate : (isNote ? .amber : .blue)
        let who: String = message.by == "parent"
            ? lang.t("ولي الأمر", "Parent")
            : (message.name.isEmpty ? lang.t("المدرسة", "The school") : message.name)
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                if isNote { Image(systemName: "lock.fill").font(.caption2) }
                Text(who + " • " + DateText.stamp(fromISO: message.at, lang.language)).font(.caption)
                if isNote { Text(lang.t("ملاحظة خاصة", "Private note")).font(.caption.weight(.bold)) }
            }
            .foregroundColor(.secondary)
            Text(message.text).font(.subheadline)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone.soft)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func composer(_ complaint: StaffComplaint) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Picker("", selection: $mode) {
                Text(lang.t("رد على ولي الأمر", "Reply to the parent")).tag("reply")
                Text(lang.t("ملاحظة خاصة", "Private note")).tag("note")
            }
            .pickerStyle(.segmented)
            if mode == "note" {
                Text(lang.t("لا يراها ولي الأمر أبدًا. للتوثيق بين موظفي المدرسة.", "The parent never sees it. For the school's own record.")).font(.footnote).foregroundColor(.secondary)
            }
            TextEditor(text: Binding(get: { text }, set: { text = String($0.prefix(CommunicationStore.maxText)) }))
                .frame(minHeight: 110)
                .accessibilityLabel(mode == "reply" ? lang.t("نص الرد", "Reply text") : lang.t("نص الملاحظة", "Note text"))
                .padding(6)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            Text("\(text.trimmed.count) / \(CommunicationStore.maxText)").font(.caption).foregroundColor(.secondary)
            if mode == "reply" {
                Picker(lang.t("بعد الرد تصبح الشكوى", "After the reply the complaint is"), selection: $status) {
                    Text(lang.t("تم الرد", "Answered")).tag("answered")
                    Text(lang.t("قيد التحقيق", "Investigating")).tag("investigating")
                    Text(lang.t("مغلقة", "Closed")).tag("closed")
                }
                .pickerStyle(.menu)
            }
            let sendTone: Tone = mode == "reply" ? .blue : .amber
            Button(mode == "reply" ? lang.t("إرسال الرد", "Send the reply") : lang.t("حفظ الملاحظة", "Save the note")) { send(complaint) }
                .buttonStyle(PrimaryButtonStyle(tone: sendTone))
                .disabled(!canSend)
        }
        .card()
    }

    private var canSend: Bool {
        let length = text.trimmed.count
        return length >= CommunicationStore.minText && length <= CommunicationStore.maxText && !store.sending
    }

    private func send(_ complaint: StaffComplaint) {
        Task {
            let sent: Bool
            if mode == "reply" {
                sent = await store.reply(complaint.id, text: text, status: status)
            } else {
                sent = await store.addNote(complaint.id, text: text)
            }
            if sent { text = "" }
        }
    }
}
