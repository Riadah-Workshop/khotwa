import SwiftUI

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
