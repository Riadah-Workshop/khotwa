import SwiftUI

/// «الاستئذان»: the requests sent to the school and their answers; a new request from the plus button.
struct LeaveScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentStore
    @State private var showForm = false
    @State private var toCancel: LeaveRequest?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.loadError, store.leaves == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if store.leaves == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    } else if (store.leaves?.requests ?? []).isEmpty {
                        EmptyState(
                            icon: "calendar.badge.clock",
                            title: lang.t("لا توجد طلبات استئذان", "No leave requests"),
                            message: lang.t("اطلب استئذانًا لابنك قبل يوم الغياب، وسيصلك رد المدرسة هنا.", "Ask the school for leave before the day; its answer appears here.")
                        )
                    } else {
                        ForEach(store.leaves?.requests ?? []) { request in
                            row(request)
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الاستئذان", "Leave"))
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showForm = true
                    } label: {
                        Image(systemName: "plus.circle.fill")
                    }
                    .disabled(store.children.isEmpty)
                    .accessibilityLabel(lang.t("طلب استئذان جديد", "New leave request"))
                }
            }
            .refreshable { await store.reloadLeaves() }
            .sheet(isPresented: $showForm) { LeaveFormView(store: store, preselected: nil) }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showForm }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .confirmationDialog(lang.t("إلغاء طلب الاستئذان؟", "Cancel this leave request?"), isPresented: Binding(get: { toCancel != nil }, set: { if !$0 { toCancel = nil } }), titleVisibility: .visible) {
                Button(lang.t("إلغاء الطلب", "Cancel the request"), role: .destructive) {
                    if let request = toCancel { Task { await store.cancel(request) } }
                    toCancel = nil
                }
                Button(lang.t("رجوع", "Back"), role: .cancel) { toCancel = nil }
            }
        }
    }

    private func row(_ request: LeaveRequest) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(request.studentName).font(.headline)
                Spacer()
                Pill(text: LeaveStyle.label(request.status, lang), tone: LeaveStyle.tone(request.status), icon: LeaveStyle.icon(request.status))
            }
            Label(DateText.long(request.date, lang.language), systemImage: "calendar").font(.subheadline)
            if let school = request.schoolName, !school.isEmpty, (store.status?.schoolCount ?? 1) > 1 {
                Label(school, systemImage: "building.2").font(.footnote).foregroundColor(.secondary)
            }
            Text(request.reason).font(.subheadline).foregroundColor(.secondary)
            if let note = request.note, !note.isEmpty {
                Label(note, systemImage: "text.bubble").font(.footnote).foregroundColor(Tone.blue.ink)
            }
            if request.status == "pending" {
                Button(lang.t("إلغاء الطلب", "Cancel request")) { toCancel = request }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(store.sending)
            }
        }
        .card()
    }
}

/// The new request form: which child, which day, why.
struct LeaveFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ParentStore
    let preselected: Child?

    @State private var childKey = ""
    @State private var date = Date()
    @State private var reason = ""

    private let minReason = 3
    private let maxReason = 500

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الابن", "Child")) {
                    Picker(lang.t("الابن", "Child"), selection: $childKey) {
                        ForEach(store.children, id: \.listID) { child in
                            Text(child.name).tag(child.listID)
                        }
                    }
                }
                Section(lang.t("تاريخ الاستئذان", "Day of leave")) {
                    DatePicker(
                        lang.t("التاريخ", "Date"),
                        selection: $date,
                        in: Date()...DateText.addingDays(store.leaves?.daysAhead ?? 30),
                        displayedComponents: .date
                    )
                }
                Section(
                    header: Text(lang.t("السبب", "Reason")),
                    footer: Text("\(reason.trimmed.count) / \(maxReason)")
                ) {
                    TextEditor(text: $reason).frame(minHeight: 110)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("طلب استئذان", "Leave request"))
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
            .onAppear {
                store.actionError = nil
                if childKey.isEmpty { childKey = preselected?.listID ?? store.children.first?.listID ?? "" }
            }
        }
    }

    private var selected: Child? { store.children.first(where: { $0.listID == childKey }) }

    private var canSend: Bool {
        let length = reason.trimmed.count
        return selected != nil && length >= minReason && length <= maxReason && !store.sending
    }

    private func send() {
        guard let child = selected else { return }
        Task {
            let sent = await store.requestLeave(child: child, day: DateText.day(date), reason: reason.trimmed)
            if sent { dismiss() }
        }
    }
}
