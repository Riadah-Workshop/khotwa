import SwiftUI

/// «الشكاوى»: the parent tells Student Affairs that something happened to his child (he was hit, someone said bad words to him, bullying,
/// belongings taken, a safety worry), follows what the school does and answers back on the same ticket. The school investigates and replies there;
/// its private notes never reach the app. The server decides what is allowed (app/api/parent/complaints).
struct ComplaintsSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let child: Child
    @State private var showForm = false

    private var rows: [Complaint] {
        (store.complaints?.complaints ?? []).filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? "") }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                showForm = true
            } label: {
                Label(lang.t("شكوى جديدة", "New complaint"), systemImage: "exclamationmark.bubble")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .red))
            Text(lang.t("إذا تعرّض ابنك للضرب أو للألفاظ السيئة أو للتنمر، اكتب شكوى. يحقق فيها وكيل شؤون الطلاب ويرد عليك في الشكوى نفسها.", "If your child was hit, spoken to with bad words or bullied, write a complaint. Student Affairs investigates and replies on the same ticket."))
                .font(.footnote)
                .foregroundColor(.secondary)
            if store.complaints == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else if rows.isEmpty {
                EmptyState(icon: "checkmark.shield", title: lang.t("لا توجد شكاوى", "No complaints"), message: lang.t("ستجد هنا شكاواك وردود المدرسة عليها.", "Your complaints and the school's replies appear here."))
            } else {
                ForEach(rows) { complaint in
                    NavigationLink {
                        ComplaintThreadView(store: store, complaintId: complaint.id)
                    } label: {
                        row(complaint)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .sheet(isPresented: $showForm) { ComplaintFormView(store: store, child: child) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showForm }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func row(_ complaint: Complaint) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(ComplaintKinds.label(complaint.kind, lang)).font(.subheadline.weight(.semibold))
                if complaint.unread { Pill(text: lang.t("رد جديد", "New reply"), tone: .red) }
                Spacer()
                Pill(text: ComplaintKinds.status(complaint.status, lang), tone: ComplaintKinds.tone(complaint.status))
            }
            Text(complaint.details).font(.footnote).foregroundColor(.secondary).lineLimit(2)
            Text(DateText.stamp(fromISO: complaint.updatedAt, lang.language)).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

/// The new-complaint form: what happened, an explanation, and optionally the day, the place and who was involved.
struct ComplaintFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let child: Child

    @State private var kind = "hit"
    @State private var details = ""
    @State private var knowsDay = false
    @State private var eventDay = Date()
    @State private var place = ""
    @State private var people = ""

    private let minDetails = 10
    private let maxDetails = 2000

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الابن", "Child")) { Text(child.name) }
                Section(lang.t("ماذا حدث؟", "What happened?")) {
                    Picker(lang.t("النوع", "Kind"), selection: $kind) {
                        ForEach(ComplaintKinds.all, id: \.self) { value in Text(ComplaintKinds.label(value, lang)).tag(value) }
                    }
                }
                Section(header: Text(lang.t("اشرح ما حدث", "Describe what happened")), footer: Text("\(details.trimmed.count) / \(maxDetails)")) {
                    TextEditor(text: $details).frame(minHeight: 140)
                }
                Section(lang.t("تفاصيل إضافية (اختياري)", "More details (optional)")) {
                    Toggle(lang.t("أعرف يوم الحادثة", "I know the day it happened"), isOn: $knowsDay)
                    if knowsDay {
                        DatePicker(lang.t("اليوم", "Day"), selection: $eventDay, in: ...Date(), displayedComponents: .date)
                    }
                    TextField(lang.t("المكان (الفصل، الساحة، الحافلة…)", "Place (classroom, playground, bus…)"), text: $place)
                    TextField(lang.t("من المعنيّون؟ كما يعرفهم ابنك", "Who was involved? As your child knows them"), text: $people)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("شكوى جديدة", "New complaint"))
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
        }
    }

    private var canSend: Bool {
        let length = details.trimmed.count
        return length >= minDetails && length <= maxDetails && place.count <= 80 && people.count <= 200 && !store.sending
    }

    private func send() {
        Task {
            let made = await store.raise(child: child, kind: kind, details: details.trimmed, eventDay: knowsDay ? DateText.day(eventDay) : "", place: place.trimmed, people: people.trimmed)
            if made != nil { dismiss() }
        }
    }
}

/// One complaint with the whole conversation: what he wrote, the school's replies, a box to write back, and «solved — close it».
struct ComplaintThreadView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let complaintId: String
    @State private var reply = ""
    @State private var confirmClose = false

    private let minReply = 2
    private let maxReply = 2000

    /// The conversation of this complaint (the store holds the one opened last).
    private var detail: ComplaintDetail? {
        store.thread?.complaint.id == complaintId ? store.thread : nil
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let detail = detail {
                    header(detail.complaint)
                    ForEach(detail.messages) { message in bubble(message) }
                    if detail.messages.isEmpty {
                        Text(lang.t("وصلت الشكوى إلى المدرسة. سيظهر الرد هنا.", "The complaint reached the school. The reply will appear here.")).font(.footnote).foregroundColor(.secondary)
                    }
                    if detail.complaint.status == "closed" {
                        Label(lang.t("هذه الشكوى مغلقة. إن حدث شيء جديد فافتح شكوى جديدة.", "This complaint is closed. If something new happens, open a new complaint."), systemImage: "lock")
                            .font(.footnote)
                            .foregroundColor(.secondary)
                    } else {
                        composer
                    }
                } else if let message = store.actionError {
                    LoadFailure(message: message) { Task { await store.open(complaintId: complaintId) } }
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الشكوى", "Complaint"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.open(complaintId: complaintId) }
        .confirmationDialog(lang.t("هل انتهت المشكلة وتريد إغلاق الشكوى؟", "Is the problem over, and do you want to close the complaint?"), isPresented: $confirmClose, titleVisibility: .visible) {
            Button(lang.t("إغلاق الشكوى", "Close the complaint"), role: .destructive) { Task { await store.closeComplaint(id: complaintId) } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        } message: {
            Text(lang.t("لن تستطيع إضافة رسائل بعد الإغلاق.", "You cannot add messages after it is closed."))
        }
    }

    private func header(_ complaint: Complaint) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(ComplaintKinds.label(complaint.kind, lang)).font(.headline)
                Spacer()
                Pill(text: ComplaintKinds.status(complaint.status, lang), tone: ComplaintKinds.tone(complaint.status))
            }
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

    private func bubble(_ message: ComplaintMessage) -> some View {
        let mine = message.by == "parent"
        let who: String = mine ? lang.t("أنت", "You") : (message.name.isEmpty ? lang.t("المدرسة", "The school") : message.name)
        return VStack(alignment: .leading, spacing: 4) {
            Text(who + " • " + DateText.stamp(fromISO: message.at, lang.language)).font(.caption).foregroundColor(.secondary)
            Text(message.text).font(.subheadline)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(mine ? Tone.slate.soft : Tone.blue.soft)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("اكتب ردًّا أو معلومة إضافية", "Write a reply or more information")).font(.subheadline.weight(.semibold))
            TextEditor(text: $reply)
                .frame(minHeight: 90)
                .padding(6)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            Text("\(reply.trimmed.count) / \(maxReply)").font(.caption).foregroundColor(.secondary)
            HStack(spacing: 10) {
                Button(lang.t("إرسال", "Send")) { send() }
                    .buttonStyle(PrimaryButtonStyle(tone: .blue))
                    .disabled(!canSend)
                Button(lang.t("تم حل المشكلة — إغلاق", "Solved — close it")) { confirmClose = true }
                    .buttonStyle(SoftButtonStyle(tone: .slate))
                    .disabled(store.sending)
            }
        }
    }

    private var canSend: Bool {
        let length = reply.trimmed.count
        return length >= minReply && length <= maxReply && !store.sending
    }

    private func send() {
        Task {
            let sent = await store.reply(complaintId: complaintId, text: reply.trimmed)
            if sent { reply = "" }
        }
    }
}
