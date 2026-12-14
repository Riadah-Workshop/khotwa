import SwiftUI

/// «طلبات استئذان أولياء الأمور»: what parents sent from their app, waiting ones first; approve or decline with a note, and the parent is told.
struct LeaveReviewScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: LeaveReviewStore

    @State private var notes: [String: String] = [:]
    @State private var asking: Ask?

    /// A decision waiting for the person's yes.
    private struct Ask: Identifiable {
        let id: String
        let decision: String
        let name: String
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var selection: Binding<String> {
        Binding(get: { store.filter }, set: { value in Task { await store.select(value) } })
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: selection)
            content
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("طلبات استئذان أولياء الأمور", "Leave requests from parents"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.load() }
        .confirmationDialog(askTitle, isPresented: askShown, titleVisibility: .visible, presenting: asking) { ask in
            Button(ask.decision == "approved" ? lang.t("موافقة", "Approve") : lang.t("رفض", "Decline"), role: buttonRole(ask)) { answer(ask) }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
    }

    private var askShown: Binding<Bool> {
        Binding(get: { asking != nil }, set: { if !$0 { asking = nil } })
    }

    private var askTitle: String {
        guard let ask = asking else { return "" }
        return question(ask)
    }

    private func buttonRole(_ ask: Ask) -> ButtonRole? {
        if ask.decision == "approved" { return nil }
        return .destructive
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private func label(_ status: String) -> String {
        switch status {
        case "pending": return lang.t("بانتظار الرد", "Waiting for a reply")
        case "approved": return lang.t("تمت الموافقة", "Approved")
        case "declined": return lang.t("لم تتم الموافقة", "Declined")
        case "cancelled": return lang.t("ألغاه ولي الأمر", "Cancelled by the parent")
        default: return lang.t("الكل", "All")
        }
    }

    private func tone(_ status: String) -> Tone {
        switch status {
        case "pending": return .amber
        case "approved": return .green
        case "declined": return .red
        default: return .slate
        }
    }

    private var chips: [ChipItem<String>] {
        LeaveReviewStore.statuses.map { status in
            ChipItem(id: status, label: label(status), badge: status == "pending" ? store.pending : 0)
        }
    }

    private func question(_ ask: Ask) -> String {
        let head: String = ask.decision == "approved" ? lang.t("الموافقة على استئذان ", "Approve the leave request of ") : lang.t("رفض استئذان ", "Decline the leave request of ")
        let tail: String = lang.t("؟ سيصل ولي الأمر إشعار بقرارك.", "? The parent will be notified of your answer.")
        return head + ask.name + tail
    }

    // MARK: List

    @ViewBuilder
    private var content: some View {
        if let message = store.loadError, store.list == nil {
            LoadFailure(message: message) { Task { await store.load() } }
        } else if let list = store.list {
            requests(list)
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func requests(_ list: StaffLeaveList) -> some View {
        let empty: String = store.filter == "pending" ? lang.t("لا توجد طلبات بانتظار الرد", "No requests are waiting for an answer") : lang.t("لا توجد طلبات في هذا القسم", "No requests here")
        let hint: String = lang.t("يرسل ولي الأمر الطلب من بوابته مع التاريخ والسبب؛ وافق أو اعتذر وسيصله إشعار بقرارك.", "A parent sends the request from the portal with the date and the reason; approve or decline and the parent is notified.")
        return List {
            Section {
                if let notice = store.notice {
                    Label(notice, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundColor(Tone.green.ink)
                }
                if list.requests.isEmpty {
                    EmptyState(icon: "door.left.hand.open", title: empty)
                }
                ForEach(list.requests) { request in
                    card(request)
                }
            } footer: {
                Text(hint)
            }
        }
        .listStyle(.insetGrouped)
        .refreshable {
            await store.load()
        }
    }

    private func card(_ request: StaffLeave) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            cardHeader(request)
            cardFacts(request)
            Text(request.reason).font(.subheadline)
            if request.status == "pending" {
                answerBox(request)
            } else if let note = request.note, !note.isEmpty {
                Text(note).font(.footnote).foregroundColor(.secondary)
            }
        }
        .padding(.vertical, 4)
    }

    private func cardHeader(_ request: StaffLeave) -> some View {
        let place: String = request.grade + " / " + request.classroom
        return HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text(request.studentName).font(.subheadline.weight(.semibold))
                Text(place).font(.footnote).foregroundColor(.secondary)
                phoneLine(request.phone)
            }
            Spacer()
            Pill(text: label(request.status), tone: tone(request.status))
        }
    }

    @ViewBuilder
    private func phoneLine(_ phone: String?) -> some View {
        let dial: String = StaffFigures.dialable(phone)
        if let phone = phone, !dial.isEmpty, let url = URL(string: "tel:" + dial) {
            Link(phone, destination: url)
                .font(.footnote)
                .environment(\.layoutDirection, .leftToRight)
        }
    }

    private func cardFacts(_ request: StaffLeave) -> some View {
        let day: String = DateText.medium(request.date, lang.language) + (request.time.map { $0.isEmpty ? "" : " · " + $0 } ?? "")
        let sent: String = DateText.stamp(fromISO: request.createdAt ?? "", lang.language)
        let answered: String = answeredLine(request)
        return VStack(alignment: .leading, spacing: 2) {
            Label(day, systemImage: "calendar").font(.footnote.weight(.semibold))
            if !sent.isEmpty { Text(lang.t("أُرسل ", "Sent ") + sent).font(.caption).foregroundColor(.secondary) }
            if !answered.isEmpty { Text(answered).font(.caption).foregroundColor(.secondary) }
        }
    }

    private func answeredLine(_ request: StaffLeave) -> String {
        guard let at = request.decidedAt, !at.isEmpty else { return "" }
        let when: String = DateText.stamp(fromISO: at, lang.language)
        let by: String = request.decidedBy ?? ""
        return by.isEmpty ? when : by + " • " + when
    }

    private func answerBox(_ request: StaffLeave) -> some View {
        let working: Bool = store.busy != nil
        return VStack(alignment: .leading, spacing: 8) {
            TextField(lang.t("ملاحظة لولي الأمر (اختيارية)", "Note to the parent (optional)"), text: noteBinding(request.id), axis: .vertical)
                .font(.subheadline)
                .padding(10)
                .background(Brand.page)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            HStack(spacing: 8) {
                Button(lang.t("موافقة", "Approve")) { asking = Ask(id: request.id, decision: "approved", name: request.studentName) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(working)
                Button(lang.t("رفض", "Decline")) { asking = Ask(id: request.id, decision: "declined", name: request.studentName) }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(working)
            }
            if store.busy == request.id { ProgressView() }
        }
    }

    private func noteBinding(_ id: String) -> Binding<String> {
        Binding(
            get: { notes[id] ?? "" },
            set: { value in notes[id] = String(value.prefix(LeaveReviewStore.noteLimit)) }
        )
    }

    private func answer(_ ask: Ask) {
        let note: String = notes[ask.id] ?? ""
        Task {
            let done = await store.decide(ask.id, decision: ask.decision, note: note)
            if done { notes[ask.id] = nil }
        }
    }
}
