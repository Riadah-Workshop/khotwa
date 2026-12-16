import SwiftUI

/// «رسائل أولياء الأمور»: what parents wrote through the school's contact form. New ones first; the agent records the action taken, moves the message
/// on (in progress, done) and answers the parent by WhatsApp, with each step written in the message's history.
struct ParentMessagesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentMessagesStore
    @ObservedObject var staff: StaffStore
    @State private var query = ""
    @State private var copied = false

    private var statusBinding: Binding<String> {
        Binding(get: { store.status }, set: { value in Task { await store.select(status: value) } })
    }

    private var kindBinding: Binding<String> {
        Binding(get: { store.kind }, set: { value in Task { await store.select(kind: value) } })
    }

    private var chips: [ChipItem<String>] {
        let counts = store.list?.counts ?? [:]
        let total = counts.values.reduce(0, +)
        return [
            ChipItem(id: "new", label: MessageRules.statusName("new", lang), badge: counts["new"] ?? 0),
            ChipItem(id: "processing", label: MessageRules.statusName("processing", lang) + (counts["processing"].map { " (\($0))" } ?? "")),
            ChipItem(id: "done", label: MessageRules.statusName("done", lang) + (counts["done"].map { " (\($0))" } ?? "")),
            ChipItem(id: "", label: lang.t("الكل", "All") + " (\(total))"),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: statusBinding)
            if let message = store.loadError, store.list == nil {
                ScrollView { LoadFailure(message: message) { Task { await store.load() } }.padding(18) }
            } else if let list = store.list {
                content(list)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                Spacer()
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("رسائل أولياء الأمور", "Parents' messages"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await store.load()
            await store.loadTemplates()
        }
    }

    private func content(_ list: ParentMessageList) -> some View {
        let rows = MessageRules.filter(list.messages, query: query)
        return List {
            Section {
                Picker(lang.t("نوع الرسالة", "Kind"), selection: kindBinding) {
                    Text(lang.t("جميع أنواع الرسائل", "All kinds")).tag("")
                    Text(lang.t("🌱 اترك أثرًا — كلمات التقدير", "🌱 Leave a trace — words of appreciation")).tag(MessageRules.traceKind)
                    Text(lang.t("🌷 رسائل الشكر للمعلّمين", "🌷 Thanks to teachers")).tag(MessageRules.thanksKind)
                    Text(lang.t("الشكاوى والاستفسارات والموضوعات الأخرى", "Complaints, questions and other topics")).tag(MessageRules.otherFilter)
                }
                if let url = list.formUrl, !url.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(lang.t("رابط التواصل لولي الأمر", "The parents' contact link")).font(.footnote.weight(.semibold))
                        Text(url).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight).textSelection(.enabled)
                        HStack {
                            if let link = URL(string: url) { ShareLink(item: link) { Label(lang.t("مشاركة", "Share"), systemImage: "square.and.arrow.up") } }
                            Button {
                                UIPasteboard.general.string = url
                                copied = true
                            } label: {
                                Label(copied ? lang.t("تم النسخ", "Copied") : lang.t("نسخ الرابط", "Copy the link"), systemImage: copied ? "checkmark" : "doc.on.doc")
                            }
                            .buttonStyle(.borderless)
                        }
                        .font(.footnote)
                    }
                }
            } footer: {
                if list.truncated == true {
                    Text(lang.t("تظهر أحدث 1000 رسالة في هذا التصنيف.", "The newest 1000 messages of this filter are shown."))
                }
            }
            if rows.isEmpty {
                EmptyState(icon: "envelope.open", title: lang.t("لا توجد رسائل", "No messages"), message: lang.t("ستظهر هنا رسائل أولياء الأمور الواردة من النموذج.", "Messages from the contact form will appear here."))
                    .listRowBackground(Color.clear)
            }
            ForEach(rows) { message in
                NavigationLink {
                    ParentMessageDetail(store: store, messageId: message.id, school: staff.schoolName, deputy: staff.deputyName)
                } label: {
                    row(message)
                }
            }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("اسم الطالب أو الموضوع", "Student or topic"))
        .refreshable { await store.load() }
    }

    private func row(_ message: ParentMessage) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(message.studentName).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: MessageRules.statusName(message.status, lang), tone: MessageRules.tone(message.status))
            }
            Text(message.grade + " • " + message.kind).font(.caption).foregroundColor(.secondary)
            Text(message.details).font(.footnote).foregroundColor(.secondary).lineLimit(2)
            HStack(spacing: 8) {
                Text(DateText.stamp(fromISO: message.createdAt, lang.language)).font(.caption).foregroundColor(.secondary)
                if message.hasAttachment { Image(systemName: "paperclip").font(.caption).foregroundColor(.secondary) }
                if (message.replyCount ?? 0) > 0 { Label(String(message.replyCount ?? 0), systemImage: "arrowshape.turn.up.left.fill").font(.caption).foregroundColor(Tone.green.ink) }
            }
        }
    }
}

/// One message: what the parent wrote, the history, the reply by WhatsApp, and the action taken.
struct ParentMessageDetail: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: ParentMessagesStore
    let messageId: String
    let school: String
    let deputy: String

    @State private var status = "new"
    @State private var notes = ""
    @State private var loaded = false
    @State private var replyText = ""
    @State private var replyId = UUID().uuidString.lowercased()
    @State private var opened = false
    @State private var sent = false
    @State private var confirming = false
    @State private var viewing: ReceiptDoc?
    @State private var notice: String?

    private var message: ParentMessage? { store.list?.messages.first { $0.id == messageId } }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        Group {
            if let message = message {
                form(message)
            } else {
                EmptyState(icon: "envelope", title: lang.t("الرسالة غير ظاهرة في القائمة الحالية", "The message is not in the current list"))
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("رسالة ولي أمر", "Parent's message"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await store.loadEvents(messageId)
            if !loaded, let message = message {
                status = message.status
                notes = message.notes
                replyText = MessageRules.render(MessageRules.defaultPreset(for: message.kind).body, message: message, school: school, deputy: deputy)
                loaded = true
            }
        }
        .sheet(item: $viewing) { doc in ReceiptViewer(doc: doc, title: lang.t("صورة مرفقة", "Attached picture")) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
        .alert(lang.t("هل أرسلت هذا الرد بالفعل إلى ولي الأمر عبر واتساب؟", "Did you really send this reply to the parent on WhatsApp?"), isPresented: $confirming) {
            Button(lang.t("متابعة", "Continue")) { Task { await confirmSent() } }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
    }

    private func form(_ message: ParentMessage) -> some View {
        Form {
            Section {
                HStack(alignment: .firstTextBaseline) {
                    Text(message.studentName).font(.headline)
                    Spacer()
                    Pill(text: MessageRules.statusName(message.status, lang), tone: MessageRules.tone(message.status))
                }
                Text(message.grade + " • " + message.kind).font(.subheadline).foregroundColor(.secondary)
                if let teacher = message.teacherName, !teacher.isEmpty { Label(teacher, systemImage: "person.fill").font(.subheadline) }
                if let role = message.senderRole, !role.isEmpty { Label(role, systemImage: "person.crop.circle").font(.subheadline) }
                Text(DateText.stamp(fromISO: message.createdAt, lang.language)).font(.caption).foregroundColor(.secondary)
                Text(message.details).font(.body).textSelection(.enabled)
                if message.hasAttachment {
                    Button { Task { viewing = await store.attachment(of: message) } } label: { Label(lang.t("عرض الصورة المرفقة", "View the attached picture"), systemImage: "photo") }
                }
                if MessageRules.validPhone(message.phone), let phone = message.phone {
                    Link(destination: URL(string: "tel:" + phone) ?? URL(fileURLWithPath: "/")) { Label(phone, systemImage: "phone.fill") }
                        .environment(\.layoutDirection, .leftToRight)
                } else if let phone = message.phone, !phone.isEmpty {
                    Label(phone, systemImage: "phone").foregroundColor(.secondary)
                }
            }
            if MessageRules.validPhone(message.phone) { replySection(message) }
            historySection
            Section {
                Picker(lang.t("حالة الرسالة", "Status"), selection: $status) {
                    ForEach(MessageRules.statuses, id: \.self) { Text(MessageRules.statusName($0, lang)).tag($0) }
                }
                TextEditor(text: Binding(get: { notes }, set: { notes = String($0.prefix(MessageRules.notesMax)) })).frame(minHeight: 100)
                Button(lang.t("حفظ الإجراء والحالة", "Save the action and status")) {
                    Task {
                        if await store.update(message, status: status, notes: notes) { notice = lang.t("تم حفظ الإجراء وحالة الرسالة.", "The action and status were saved.") }
                    }
                }
                .buttonStyle(PrimaryButtonStyle(tone: .green))
                .disabled(store.saving)
                if let text = notice { Label(text, systemImage: "checkmark.circle.fill").font(.footnote).foregroundColor(Tone.green.ink) }
            } header: {
                Text(lang.t("الإجراء المتخذ", "Action taken"))
            } footer: {
                Text(lang.t("وثّق ما تم ثم أغلق الرسالة بعد المعالجة. تُحفظ الحالة على النسخة التي رأيتها، وتُرفض إن غيّرها زميل قبلك.", "Write what was done, then close the message. The save is refused if a colleague changed it meanwhile."))
            }
        }
    }

    private func replySection(_ message: ParentMessage) -> some View {
        Section {
            Menu {
                ForEach(MessageRules.presets + store.templates) { template in
                    Button(template.title) { replyText = MessageRules.render(template.body, message: message, school: school, deputy: deputy) }
                }
            } label: {
                Label(lang.t("استخدام رد جاهز", "Use a ready reply"), systemImage: "text.badge.plus")
            }
            .disabled(opened)
            TextEditor(text: Binding(get: { replyText }, set: { replyText = String($0.prefix(MessageRules.replyMax)) }))
                .frame(minHeight: 150)
                .disabled(opened || store.saving)
            if let problem = MessageRules.replyProblem(replyText, arabic: lang.language == .ar), !replyText.isEmpty { Text(problem).font(.footnote).foregroundColor(Tone.amber.ink) }
            if !opened {
                Button { Task { await open(message) } } label: { Label(lang.t("فتح واتساب بالرد", "Open WhatsApp with the reply"), systemImage: "paperplane.fill") }
                    .buttonStyle(PrimaryButtonStyle(tone: .teal))
                    .disabled(MessageRules.replyProblem(replyText, arabic: true) != nil || store.saving)
            } else if !sent {
                Button { confirming = true } label: { Label(lang.t("أكدت إرسال الرد", "I sent the reply"), systemImage: "checkmark.seal.fill") }
                    .buttonStyle(PrimaryButtonStyle(tone: .green))
                    .disabled(store.saving)
            } else {
                Label(lang.t("تم توثيق الرد الذي أكدت إرساله.", "The reply you confirmed is recorded."), systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink)
            }
        } header: {
            Text(lang.t("الرد على ولي الأمر", "Reply to the parent"))
        } footer: {
            Text(lang.t("يُفتح الرد في واتساب ولا يُرسل من التطبيق. يُسجَّل فتح الرد، ثم تأكيدك لإرساله.", "The reply opens in WhatsApp and is not sent from the app. Opening it is recorded, then your confirmation that it was sent."))
        }
    }

    @ViewBuilder
    private var historySection: some View {
        if !store.events.isEmpty {
            Section(lang.t("سجل الرسالة", "History")) {
                ForEach(store.events) { event in
                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text(event.kind == "reply" ? lang.t("رد على ولي الأمر", "Reply to the parent") : MessageRules.statusName(event.status, lang)).font(.footnote.weight(.semibold))
                            Spacer()
                            Text(DateText.stamp(fromISO: event.at, lang.language)).font(.caption).foregroundColor(.secondary)
                        }
                        if let text = event.replyText, !text.isEmpty { Text(text).font(.footnote).foregroundColor(.secondary) }
                        if !event.notes.isEmpty { Text(event.notes).font(.footnote).foregroundColor(.secondary) }
                        Text(event.actor).font(.caption).foregroundColor(.secondary)
                    }
                }
            }
        }
    }

    private func open(_ message: ParentMessage) async {
        guard let number = MessageRules.whatsappNumber(message.phone), let url = CaseMessage.whatsappURL(number: number, text: replyText.trimmed) else { return }
        openURL(url)
        if await store.record(message, replyId: replyId, stage: "opened", text: replyText) { opened = true }
    }

    private func confirmSent() async {
        guard let message = message, opened else { return }
        if await store.record(message, replyId: replyId, stage: "sent", text: replyText) { sent = true }
    }
}
