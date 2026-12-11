import SwiftUI

/// The writing half of «إشعار لأولياء الأمور»: pick the students, the kind, write, send.
struct NoticeComposeView: View {
    @EnvironmentObject private var lang: LanguageStore
    let students: [StaffStudent]
    @Binding var draft: NoticeDraft
    @ObservedObject var store: NoticeStore

    @State private var confirming = false

    private var arabic: Bool { lang.language.isArabic }

    private var shown: [StaffStudent] {
        NoticeKinds.shown(students, grade: draft.grade, classroom: draft.classroom, query: draft.query)
    }

    private var reachable: Int {
        NoticeKinds.reachable(students, picked: draft.picked)
    }

    var body: some View {
        List {
            studentsSection
            kindSection
            textSection
            sendSection
            if let result = store.result { resultSection(result) }
        }
        .listStyle(.insetGrouped)
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: draft.picked) { _ in store.clearResult() }
        .confirmationDialog(confirmTitle, isPresented: $confirming, titleVisibility: .visible) {
            Button(lang.t("نعم، أرسل", "Yes, send")) { Task { await send() } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        }
    }

    private var confirmTitle: String {
        let count: String = String(reachable)
        return lang.t("إرسال إلى " + count + " ولي أمر؟", "Send to " + count + " parent(s)?")
    }

    // MARK: Students

    private var studentsSection: some View {
        Section {
            let list: [StaffStudent] = shown
            TextField(lang.t("بحث بالاسم", "Search by name"), text: $draft.query)
            filters
            pickButtons(list)
            studentRows(list)
            warnings
        } header: {
            Text(studentsTitle)
        }
    }

    private var studentsTitle: String {
        let count: String = String(draft.picked.count)
        return lang.t("الطلاب", "Students") + " (" + count + ")"
    }

    private var filters: some View {
        let grades: [String] = NoticeKinds.grades(students)
        let classes: [String] = NoticeKinds.classrooms(students, grade: draft.grade)
        let gradeBinding = Binding(get: { draft.grade }, set: { draft.choose(grade: $0) })
        return HStack {
            Picker(lang.t("الصف", "Grade"), selection: gradeBinding) {
                Text(lang.t("الكل", "All")).tag("")
                ForEach(grades, id: \.self) { Text($0).tag($0) }
            }
            Spacer()
            Picker(lang.t("الفصل", "Class"), selection: $draft.classroom) {
                Text(lang.t("الكل", "All")).tag("")
                ForEach(classes, id: \.self) { Text($0).tag($0) }
            }
        }
        .pickerStyle(.menu)
    }

    private func pickButtons(_ list: [StaffStudent]) -> some View {
        let count: Int = list.count
        let label: String = lang.t("تحديد الظاهر (" + String(count) + ")", "Select shown (" + String(count) + ")")
        return HStack(spacing: 8) {
            Button(label) { draft.pick(list) }
                .buttonStyle(SoftButtonStyle(tone: .teal))
                .disabled(list.isEmpty)
            Button(lang.t("إلغاء التحديد", "Clear")) { draft.clearPicked() }
                .buttonStyle(SoftButtonStyle(tone: .slate))
                .disabled(draft.picked.isEmpty)
        }
    }

    @ViewBuilder
    private func studentRows(_ list: [StaffStudent]) -> some View {
        if list.isEmpty {
            EmptyState(icon: "person.2", title: lang.t("لا يوجد طلاب مطابقون", "No matching students"))
        } else {
            ForEach(list.prefix(NoticeKinds.shownMax)) { student in
                studentRow(student)
            }
            if list.count > NoticeKinds.shownMax {
                Text(lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
        }
    }

    private func studentRow(_ student: StaffStudent) -> some View {
        let on: Bool = draft.picked.contains(student.id)
        let place: String = student.grade + " / " + student.classroom
        let reachableNumber: Bool = !NoticeKinds.parentPhone(student.phone).isEmpty
        return Button {
            draft.toggle(student.id)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundColor(on ? Tone.teal.ink : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(student.name).font(.subheadline)
                    Text(place).font(.caption).foregroundColor(.secondary)
                    if !reachableNumber {
                        Text(lang.t("بلا رقم صالح", "no valid number")).font(.caption.weight(.bold)).foregroundColor(Tone.red.ink)
                    }
                }
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder
    private var warnings: some View {
        if draft.tooMany {
            let text: String = lang.t("الحد الأقصى " + String(NoticeKinds.studentsMax) + " طالباً في المرة الواحدة", "At most " + String(NoticeKinds.studentsMax) + " students at a time")
            Label(text, systemImage: "xmark.octagon.fill").font(.footnote).foregroundColor(Tone.red.ink)
        } else if draft.picked.count > reachable {
            let missing: String = String(draft.picked.count - reachable)
            let text: String = lang.t(missing + " من الطلاب المحددين ليس لهم رقم جوال صالح لولي الأمر، ولن يصلهم الإشعار.", missing + " selected student(s) have no valid parent mobile number and will not get the notice.")
            Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink)
        }
    }

    // MARK: Kind

    private var kindSection: some View {
        Section {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 8)], spacing: 8) {
                ForEach(NoticeKinds.categories, id: \.self) { category in
                    kindButton(category)
                }
            }
            .padding(.vertical, 4)
        } header: {
            Text(lang.t("نوع الإشعار", "Kind of notice"))
        }
    }

    private func kindButton(_ category: String) -> some View {
        let on: Bool = draft.category == category
        let tone: Tone = NoticeKinds.tone(category)
        return Button {
            draft.choose(category: category, arabic: arabic)
        } label: {
            Text(NoticeKinds.label(category, arabic: arabic))
                .font(.footnote.weight(on ? .bold : .regular))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .foregroundColor(on ? Color.white : tone.ink)
                .background(on ? tone.ink : tone.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    // MARK: Text

    private var textSection: some View {
        let titleBinding = Binding(get: { draft.title }, set: { draft.write(title: $0) })
        let bodyBinding = Binding(get: { draft.body }, set: { draft.write(body: $0) })
        let titleCount: String = String(draft.title.count) + " / " + String(NoticeKinds.titleMax)
        let bodyCount: String = String(draft.body.count) + " / " + String(NoticeKinds.bodyMax)
        return Section {
            VStack(alignment: .leading, spacing: 4) {
                TextField(lang.t("العنوان", "Title"), text: titleBinding)
                Text(titleCount).font(.caption2).foregroundColor(.secondary)
            }
            VStack(alignment: .leading, spacing: 4) {
                TextEditor(text: bodyBinding)
                    .frame(minHeight: 140)
                Text(bodyCount).font(.caption2).foregroundColor(.secondary)
            }
            Toggle(isOn: $draft.important) {
                Label(lang.t("إشعار مهم (يظهر بعلامة مميزة)", "Mark as important (shown with a flag)"), systemImage: "star.fill")
            }
        } header: {
            Text(lang.t("نص الإشعار", "Message"))
        } footer: {
            Text(lang.t("يصل لولي الأمر داخل التطبيق والموقع، ويفتحه ليرى التفاصيل كاملة.", "The parent gets it inside the app and the website and opens it to read everything."))
        }
    }

    // MARK: Send

    private var sendSection: some View {
        Section {
            Button(sendLabel) { sendTapped() }
                .buttonStyle(PrimaryButtonStyle(tone: .teal))
                .disabled(!draft.ready || store.sending)
            if store.sending { ProgressView() }
        }
    }

    private var sendLabel: String {
        store.sending ? lang.t("جارٍ الإرسال…", "Sending…") : lang.t("إرسال الإشعار", "Send notice")
    }

    private func sendTapped() {
        if draft.picked.count > 1 {
            confirming = true
        } else {
            Task { await send() }
        }
    }

    private func send() async {
        let done = await store.send(studentIDs: draft.ids, category: draft.category, priority: draft.priority, title: draft.title, body: draft.body)
        if done { draft.sentSomething() }
    }

    // MARK: Result

    private func resultSection(_ result: StaffNoticeSent) -> some View {
        Section {
            resultHead(result)
            if result.withoutAccount > 0 {
                Text(withoutAccountText(result.withoutAccount)).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(result.skipped.prefix(20)) { entry in
                skippedRow(entry)
            }
        }
    }

    private func resultHead(_ result: StaffNoticeSent) -> some View {
        let sent: Bool = result.sent > 0
        let text: String = sent
            ? lang.t("تم إرسال الإشعار إلى " + String(result.sent) + " من أولياء الأمور", "Sent to " + String(result.sent) + " parent(s)")
            : lang.t("لم يُرسل أي إشعار", "Nothing was sent")
        return Label(text, systemImage: sent ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
            .font(.subheadline.weight(.semibold))
            .foregroundColor(sent ? Tone.green.ink : Tone.amber.ink)
    }

    private func withoutAccountText(_ count: Int) -> String {
        let n: String = String(count)
        var text: String = lang.t(n + " منهم ليس لديهم حساب في التطبيق بعد؛ سيرون الإشعار حين ينشئون حسابهم.", n + " of them have no app account yet; they will see it once they create one.")
        text += lang.t(" يمكنك إبلاغهم بالرسالة الجماعية.", " You can also tell them with a group message.")
        return text
    }

    private func skippedRow(_ entry: StaffNoticeSkipped) -> some View {
        let name: String = (entry.name ?? "").isEmpty ? entry.studentId : (entry.name ?? "")
        let reason: String = NoticeKinds.skippedReason(entry.reason, arabic: arabic)
        return Text(name + ": " + reason).font(.footnote).foregroundColor(Tone.amber.ink)
    }
}
