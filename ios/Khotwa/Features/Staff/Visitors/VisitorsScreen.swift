import SwiftUI

/// «زوار المدرسة»: who is at the gate and who has asked to come in through the school's QR link. Student Affairs confirms entry, marks the meeting and
/// the leaving, or cancels a request, and writes what was done. The list refreshes itself while it is open.
struct VisitorsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: VisitorsStore
    @ObservedObject var staff: StaffStore
    @State private var status = ""
    @State private var registering = false
    @State private var showingPortal = false
    @State private var csv: URL?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var chips: [ChipItem<String>] {
        let rows = store.visits
        var items = [ChipItem(id: "", label: lang.t("الكل", "All") + " (\(rows.count))")]
        for state in VisitRules.statuses {
            items.append(ChipItem(id: state, label: VisitRules.statusName(state, lang) + " (\(VisitRules.count(rows, status: state)))", badge: state == "waiting" ? VisitRules.count(rows, status: state) : 0))
        }
        return items
    }

    private var shown: [Visit] { VisitRules.filter(store.visits, status: status) }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: $status)
            if let message = store.loadError, store.list == nil {
                ScrollView { LoadFailure(message: message) { Task { await store.load() } }.padding(18) }
            } else if store.list == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                Spacer()
            } else {
                list
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("زوار المدرسة", "School visitors"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button { registering = true } label: { Label(lang.t("تسجيل زائر", "Register a visitor"), systemImage: "person.badge.plus") }
                    Button { showingPortal = true } label: { Label(lang.t("رمز QR للزوار", "Visitors' QR code"), systemImage: "qrcode") }
                    if let url = csv { ShareLink(item: url) { Label(lang.t("مشاركة الكشف CSV", "Share the list as CSV"), systemImage: "square.and.arrow.up") } }
                } label: { Image(systemName: "ellipsis.circle") }
            }
        }
        .task {
            if staff.data == nil { await staff.load() }
            await store.load()
            await store.refreshCount()
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: VisitRules.refreshSeconds * 1_000_000_000)
                if Task.isCancelled { break }
                await store.reload()
                await store.refreshCount()
            }
        }
        .onChange(of: store.visits) { rows in csv = writeCSV(rows) }
        .sheet(isPresented: $registering) { VisitorSheet(store: store) }
        .sheet(isPresented: $showingPortal) { VisitPortalSheet(store: store) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var list: some View {
        List {
            Section {
                DatePicker(lang.t("من", "From"), selection: periodBinding(isFrom: true), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                DatePicker(lang.t("إلى", "To"), selection: periodBinding(isFrom: false), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
            } footer: {
                if store.list?.truncated == true {
                    Text(lang.t("الكشف يعرض أول 1000 زيارة؛ ضيّق الفترة.", "The list shows the first 1000 visits; narrow the period."))
                }
            }
            if shown.isEmpty {
                EmptyState(icon: "person.2.slash", title: lang.t("لا توجد زيارات في هذه الفترة", "No visits in this period"), message: lang.t("سجّل زائرًا عند البوابة، أو اطبع رمز QR ليسجّل الزوار أنفسهم.", "Register a visitor at the gate, or show the QR code so visitors can register themselves."))
                    .listRowBackground(Color.clear)
            }
            ForEach(shown) { visit in
                NavigationLink {
                    VisitDetail(store: store, staff: staff, visitId: visit.id)
                } label: {
                    row(visit)
                }
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.load() }
    }

    private func periodBinding(isFrom: Bool) -> Binding<Date> {
        Binding(
            get: { DateText.date(fromDay: isFrom ? store.from : store.to) ?? Date() },
            set: { value in
                let day = DateText.day(value)
                let first = isFrom ? day : store.from
                let second = isFrom ? store.to : day
                Task { await store.setPeriod(from: min(first, second), to: max(first, second)) }
            }
        )
    }

    private func row(_ visit: Visit) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline) {
                Text(visit.name).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: VisitRules.statusName(visit.status, lang), tone: VisitRules.tone(visit.status))
            }
            Text(VisitRules.reasonName(visit.reason, lang)).font(.footnote).foregroundColor(.secondary)
            if visit.hasChildFlag, let child = visit.childName, !child.isEmpty {
                Label(child + ((visit.childClass ?? "").isEmpty ? "" : " • " + (visit.childClass ?? "")), systemImage: "graduationcap.fill").font(.caption).foregroundColor(.secondary)
            }
            HStack(spacing: 8) {
                Text(DateText.stamp(fromISO: visit.createdAt, lang.language)).font(.caption).foregroundColor(.secondary)
                if visit.source == "portal" { Pill(text: lang.t("رمز QR", "QR link"), tone: .teal) }
            }
            if let step = VisitRules.stepName(visit.status, lang), let target = VisitRules.stepTarget(visit.status) {
                HStack(spacing: 10) {
                    Button(step) { Task { _ = await store.update(VisitUpdate(id: visit.id, revision: visit.revision, status: target)) } }
                        .buttonStyle(PrimaryButtonStyle(tone: VisitRules.tone(target)))
                    if visit.status == "waiting" {
                        Button(VisitRules.actionName(to: "cancelled", lang)) { Task { _ = await store.update(VisitUpdate(id: visit.id, revision: visit.revision, status: "cancelled")) } }
                            .buttonStyle(SoftButtonStyle(tone: .red))
                    }
                }
                .disabled(store.saving)
            }
        }
        .padding(.vertical, 3)
    }

    private func writeCSV(_ rows: [Visit]) -> URL? {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("visitors-" + DateText.today() + ".csv")
        do {
            try VisitRules.csv(rows, lang).write(to: url, atomically: true, encoding: .utf8)
            return url
        } catch {
            return nil
        }
    }
}

/// A visitor who walks up to Student Affairs: the name, the number if there is one, the reason, who to meet, and the child if he came about one.
struct VisitorSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: VisitorsStore
    @State private var name = ""
    @State private var phone = ""
    @State private var reason = VisitRules.reasons[0]
    @State private var target = ""
    @State private var hasChild = false
    @State private var childName = ""
    @State private var childClass = ""
    /// One id for this form, so a second tap is the same visit (the server answers «duplicate»).
    @State private var id = UUID().uuidString.lowercased()

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var problem: String? {
        VisitRules.createProblem(name: name, phone: phone, reason: reason, hasChild: hasChild, childName: childName, arabic: lang.language == .ar)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("اسم الزائر", "Visitor's name"), text: $name)
                    TextField(lang.t("رقم الجوال (اختياري)", "Mobile number (optional)"), text: $phone)
                        .keyboardType(.phonePad)
                        .environment(\.layoutDirection, .leftToRight)
                    Picker(lang.t("سبب الزيارة", "Reason"), selection: $reason) {
                        ForEach(VisitRules.reasons, id: \.self) { Text(VisitRules.reasonName($0, lang)).tag($0) }
                    }
                    TextField(lang.t("المطلوب مقابلته", "Who to meet"), text: $target)
                }
                Section {
                    Toggle(lang.t("جاء بخصوص ابنه", "Came about his child"), isOn: $hasChild)
                    if hasChild {
                        TextField(lang.t("اسم الطالب", "Student's name"), text: $childName)
                        TextField(lang.t("الصف والفصل", "Grade and class"), text: $childClass)
                    }
                }
                if let text = problem, !name.trimmed.isEmpty {
                    Section { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                }
            }
            .navigationTitle(lang.t("تسجيل زائر", "Register a visitor"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        let draft = VisitCreate(id: id, name: name.trimmed, phone: phone.trimmed, reason: reason, target: target.trimmed, hasChild: hasChild,
                                                childName: hasChild ? childName.trimmed : "", childClass: hasChild ? childClass.trimmed : "")
                        Task { if await store.create(draft) { dismiss() } }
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

/// One visit: the facts, the history, the steps, the notes, and the student the visitor's child is matched to.
struct VisitDetail: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: VisitorsStore
    @ObservedObject var staff: StaffStore
    let visitId: String

    @State private var notes = ""
    @State private var studentId = ""
    @State private var loaded = false

    private var visit: Visit? { store.visits.first { $0.id == visitId } }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        Group {
            if let visit = visit { form(visit) } else { EmptyState(icon: "person.2", title: lang.t("الزيارة ليست في القائمة الحالية", "The visit is not in the current list")) }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("زيارة", "Visit"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await store.loadEvents(visitId)
            if !loaded, let visit = visit {
                notes = visit.notes ?? ""
                studentId = visit.studentId ?? ""
                loaded = true
            }
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func form(_ visit: Visit) -> some View {
        Form {
            Section {
                HStack(alignment: .firstTextBaseline) {
                    Text(visit.name).font(.headline)
                    Spacer()
                    Pill(text: VisitRules.statusName(visit.status, lang), tone: VisitRules.tone(visit.status))
                }
                if let phone = visit.phone, !phone.isEmpty {
                    Link(destination: URL(string: "tel:" + phone.filter { $0.isNumber || $0 == "+" }) ?? URL(fileURLWithPath: "/")) { Label(phone, systemImage: "phone.fill") }
                        .environment(\.layoutDirection, .leftToRight)
                }
                fact(lang.t("سبب الزيارة", "Reason"), VisitRules.reasonName(visit.reason, lang))
                if let target = visit.target, !target.isEmpty { fact(lang.t("المطلوب مقابلته", "Who to meet"), target) }
                if visit.hasChildFlag, let child = visit.childName, !child.isEmpty { fact(lang.t("الابن", "Child"), child + ((visit.childClass ?? "").isEmpty ? "" : " • " + (visit.childClass ?? ""))) }
                if let details = visit.details, !details.isEmpty { Text(details).font(.footnote).foregroundColor(.secondary) }
                fact(lang.t("الطلب", "Requested"), DateText.stamp(fromISO: visit.createdAt, lang.language))
                if let value = visit.enteredAt, !value.isEmpty { fact(lang.t("الدخول", "Entered"), DateText.stamp(fromISO: value, lang.language)) }
                if let value = visit.meetingAt, !value.isEmpty { fact(lang.t("المقابلة", "Met"), DateText.stamp(fromISO: value, lang.language)) }
                if let value = visit.leftAt, !value.isEmpty { fact(lang.t("الخروج", "Left"), DateText.stamp(fromISO: value, lang.language)) }
            }
            let moves = VisitRules.next(visit.status)
            if !moves.isEmpty {
                Section(lang.t("الخطوة التالية", "Next step")) {
                    ForEach(moves, id: \.self) { target in
                        Button(VisitRules.actionName(to: target, lang), role: target == "cancelled" ? .destructive : nil) {
                            Task { _ = await store.update(VisitUpdate(id: visit.id, revision: visit.revision, status: target)) }
                        }
                        .disabled(store.saving)
                    }
                }
            }
            if visit.hasChildFlag {
                Section {
                    NavigationLink {
                        StudentPicker(store: staff, selection: $studentId)
                    } label: {
                        Text(studentId.isEmpty ? lang.t("بلا مطابقة", "Not matched") : (staff.student(studentId)?.name ?? studentId)).foregroundColor(studentId.isEmpty ? .secondary : .primary)
                    }
                    if !studentId.isEmpty { Button(lang.t("إلغاء المطابقة", "Remove the match"), role: .destructive) { studentId = "" } }
                } header: {
                    Text(lang.t("مطابقة الابن بطالب", "Match the child to a student"))
                } footer: {
                    Text(lang.t("اختر طالبًا من دليل المدرسة، ثم احفظ.", "Choose a student from the school's directory, then save."))
                }
            }
            Section(lang.t("ملاحظات", "Notes")) {
                TextEditor(text: Binding(get: { notes }, set: { notes = String($0.prefix(VisitRules.notesMax)) })).frame(minHeight: 90)
                Button(lang.t("حفظ الملاحظات والمطابقة", "Save notes and match")) {
                    Task {
                        let change = VisitUpdate(id: visit.id, revision: visit.revision, status: nil, notes: notes, studentId: visit.hasChildFlag ? studentId : nil)
                        _ = await store.update(change)
                        await store.loadEvents(visit.id)
                    }
                }
                .buttonStyle(PrimaryButtonStyle(tone: .green))
                .disabled(store.saving)
            }
            if !store.events.isEmpty {
                Section(lang.t("سجل الزيارة", "History")) {
                    ForEach(store.events) { event in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(event.summary).font(.footnote)
                            Text(DateText.stamp(fromISO: event.at, lang.language) + " • " + event.actor).font(.caption).foregroundColor(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func fact(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.footnote).foregroundColor(.secondary)
            Spacer()
            Text(value).font(.subheadline).multilineTextAlignment(.trailing)
        }
    }
}

/// The school's visitor link: its state, the QR code to show at the gate, and turning it on, giving it a new code, or turning it off.
struct VisitPortalSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: VisitorsStore
    @State private var confirming: String?

    private var url: String { store.list?.portalUrl ?? "" }
    private var enabled: Bool { store.list?.portal?.enabled == true }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Label(enabled ? lang.t("بوابة الزوار تعمل", "The visitors' link is on") : lang.t("بوابة الزوار متوقفة", "The visitors' link is off"), systemImage: enabled ? "checkmark.circle.fill" : "pause.circle.fill")
                        .foregroundColor(enabled ? Tone.green.ink : .secondary)
                    if enabled, !url.isEmpty, let picture = QRCode.image(url) {
                        Image(uiImage: picture).interpolation(.none).resizable().scaledToFit().frame(maxWidth: .infinity).padding(12).background(Color.white).cornerRadius(10)
                        Text(url).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight).textSelection(.enabled)
                        if let link = URL(string: url) { ShareLink(item: link) { Label(lang.t("مشاركة الرابط", "Share the link"), systemImage: "square.and.arrow.up") } }
                        ShareLink(item: Image(uiImage: picture), preview: SharePreview(lang.t("رمز QR للزوار", "Visitors' QR code"), image: Image(uiImage: picture))) {
                            Label(lang.t("مشاركة أو طباعة الرمز", "Share or print the code"), systemImage: "printer.fill")
                        }
                    } else if enabled {
                        Text(lang.t("عنوان الموقع غير معروف للخادم، فلا يمكن رسم الرمز.", "The server does not know the site's address, so the code cannot be drawn.")).font(.footnote).foregroundColor(.secondary)
                    }
                } footer: {
                    Text(lang.t("يمسح الزائر الرمز ويكتب بياناته فتصل طلبًا إلى قائمة الزوار.", "A visitor scans the code and writes his details; the request reaches the visitors list."))
                }
                Section {
                    if !enabled {
                        Button(lang.t("تفعيل بوابة الزوار", "Turn the link on")) { Task { _ = await store.portal("portal-enable") } }
                    } else {
                        Button(lang.t("تغيير الرمز", "Give it a new code")) { confirming = "portal-rotate" }
                        Button(lang.t("إيقاف بوابة الزوار", "Turn the link off"), role: .destructive) { confirming = "portal-disable" }
                    }
                } footer: {
                    Text(lang.t("بعد تغيير الرمز يتوقف الرمز المطبوع القديم؛ اطبع الجديد وأزل القديم.", "After a new code the old printed one stops working; print the new one and remove the old."))
                }
                .disabled(store.saving)
            }
            .navigationTitle(lang.t("رمز QR للزوار", "Visitors' QR code"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(lang.t("تم", "Done")) { dismiss() } } }
            .alert(confirming == "portal-rotate" ? lang.t("تغيير الرمز؟", "Give the link a new code?") : lang.t("إيقاف بوابة الزوار؟", "Turn the visitors' link off?"), isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } })) {
                Button(lang.t("متابعة", "Continue"), role: confirming == "portal-disable" ? .destructive : nil) {
                    if let op = confirming { Task { _ = await store.portal(op) } }
                    confirming = nil
                }
                Button(lang.t("إلغاء", "Cancel"), role: .cancel) { confirming = nil }
            } message: {
                Text(confirming == "portal-rotate" ? lang.t("يتوقف الرمز المطبوع القديم عن العمل.", "The old printed code stops working.") : lang.t("لن يستطيع الزوار تسجيل أنفسهم حتى تعيد تفعيله.", "Visitors cannot register themselves until you turn it on again."))
            }
        }
    }
}
