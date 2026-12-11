import SwiftUI

/// «إشعار لأولياء الأمور»: write a notice to the parents of chosen students, and see what the school sent (read or not, withdraw).
struct NoticesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    @ObservedObject var store: NoticeStore

    @State private var part = "send"
    @State private var draft = NoticeDraft(arabic: true)
    @State private var started = false

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var chips: [ChipItem<String>] {
        [
            ChipItem(id: "send", label: lang.t("إرسال إشعار", "Send a notice"), badge: 0),
            ChipItem(id: "sent", label: lang.t("المرسلة", "Sent"), badge: 0),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: $part)
            content
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("إشعار لأولياء الأمور", "Notify parents"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await start() }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private func start() async {
        if !started {
            started = true
            draft = NoticeDraft(arabic: lang.language.isArabic)
        }
        if staff.data == nil { await staff.load() }
        await store.loadSent()
    }

    @ViewBuilder
    private var content: some View {
        if part == "sent" {
            SentNoticesView(store: store)
        } else if let students = staff.data?.students {
            NoticeComposeView(students: students, draft: $draft, store: store)
        } else if let message = staff.loadError {
            LoadFailure(message: message) { Task { await staff.load() } }
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
