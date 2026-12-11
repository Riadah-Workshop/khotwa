import SwiftUI

/// The «sent» half of «إشعار لأولياء الأمور»: what the school sent most recently, who read it, open the text, take one back.
struct SentNoticesView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: NoticeStore

    @State private var withdrawing: StaffSentNotice?

    private var askShown: Binding<Bool> {
        Binding(get: { withdrawing != nil }, set: { if !$0 { withdrawing = nil } })
    }

    var body: some View {
        content
            .confirmationDialog(lang.t("سحب الإشعار من صندوق ولي الأمر؟", "Remove it from the parent's inbox?"), isPresented: askShown, titleVisibility: .visible, presenting: withdrawing) { entry in
                Button(lang.t("نعم، اسحب", "Yes, withdraw"), role: .destructive) { Task { _ = await store.withdraw(entry.id) } }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            }
    }

    @ViewBuilder
    private var content: some View {
        if let items = store.sent {
            list(items)
        } else if let message = store.sentError {
            LoadFailure(message: message) { Task { await store.loadSent() } }
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func list(_ items: [StaffSentNotice]) -> some View {
        List {
            Section {
                if items.isEmpty {
                    EmptyState(icon: "bell", title: lang.t("لم يُرسل أي إشعار بعد", "Nothing has been sent yet"))
                }
                ForEach(items) { entry in
                    row(entry)
                }
            } footer: {
                Text(lang.t("آخر ما أرسلته المدرسة، ومن قرأه.", "What the school sent most recently, and who has read it."))
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.loadSent() }
    }

    private func row(_ entry: StaffSentNotice) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            rowHead(entry)
            rowFacts(entry)
            if store.openedID == entry.id {
                Text(store.openedBody).font(.subheadline).textSelection(.enabled)
            }
            rowButtons(entry)
        }
        .padding(.vertical, 4)
    }

    private func rowHead(_ entry: StaffSentNotice) -> some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                Text(entry.title).font(.subheadline.weight(.semibold))
                Pill(text: NoticeKinds.label(entry.category, arabic: lang.language.isArabic), tone: NoticeKinds.tone(entry.category))
            }
            Spacer()
            status(entry)
        }
    }

    @ViewBuilder
    private func status(_ entry: StaffSentNotice) -> some View {
        if entry.withdrawn {
            Pill(text: lang.t("مسحوب", "Withdrawn"), tone: .slate)
        } else if entry.read {
            Pill(text: lang.t("قُرئ", "Read"), tone: .green, icon: "checkmark")
        } else if entry.parentHasAccount {
            Pill(text: lang.t("لم يُقرأ", "Unread"), tone: .amber, icon: "eye.slash")
        } else {
            Pill(text: lang.t("بلا حساب في التطبيق", "No app account"), tone: .red)
        }
    }

    private func rowFacts(_ entry: StaffSentNotice) -> some View {
        let when: String = DateText.stamp(fromISO: entry.createdAt, lang.language)
        return VStack(alignment: .leading, spacing: 2) {
            Label(entry.studentName, systemImage: "person").font(.footnote)
            if !when.isEmpty { Text(when).font(.caption).foregroundColor(.secondary) }
        }
    }

    private func rowButtons(_ entry: StaffSentNotice) -> some View {
        let opened: Bool = store.openedID == entry.id
        return HStack(spacing: 8) {
            Button(opened ? lang.t("إخفاء", "Hide") : lang.t("عرض", "View")) { Task { await store.toggle(entry.id) } }
                .buttonStyle(SoftButtonStyle(tone: .slate))
            if !entry.withdrawn {
                Button(lang.t("سحب", "Withdraw")) { withdrawing = entry }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(store.withdrawing != nil)
            }
        }
    }
}
