import SwiftUI

/// The tabs of the cafeteria staff app. Which ones appear depends on what the server lets this person do in the chosen cafeteria.
enum StaffTab: Hashable {
    case sell, transfers, menu, sales, admin, messages
}

/// The cafeteria staff app (administrator or agent): «البيع» (the till), «الحوالات», «القائمة والمخزون», «المبيعات», «الرسائل».
/// The cafeteria's administrator also gets «الإدارة» (staff, presence, the stock desk, the subscription to read).
/// The account, the language and the cafeteria switcher sit in the menu at the top of every screen.
/// Creating cafeterias, their bank account, the administrators and subscription payments stay on the website.
struct CafeStaffHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    let account: Account
    @StateObject private var store = CafeStaffStore()
    @StateObject private var admin = CafeAdminStore()
    @StateObject private var inbox = InboxStore()
    @State private var tab: StaffTab = .sell
    @State private var showAccount = false

    private var tabs: [StaffTab] {
        var list: [StaffTab] = []
        if store.can("pos") { list.append(.sell) }
        if store.can("transfers_review") { list.append(.transfers) }
        if store.can("menu_manage") || store.can("menu_propose") || store.can("inventory_view") || store.can("inventory_manage") { list.append(.menu) }
        if store.can("sales_view") || store.can("balances_view") || store.can("reports") { list.append(.sales) }
        if store.administers { list.append(.admin) }
        list.append(.messages)
        return list
    }

    var body: some View {
        Group {
            if store.data == nil {
                loadingOrFailed
            } else if store.mustChangePassword {
                ForcedPasswordView(account: account, change: changeFromStore)
            } else if store.cafes.isEmpty {
                emptyHome
            } else {
                tabsView
            }
        }
        .task {
            store.attach(session: session, lang: lang)
            admin.attach(session: session, lang: lang)
            inbox.attach(session: session, lang: lang)
            async let main: Void = store.load()
            async let messages: Void = inbox.load()
            _ = await (main, messages)
        }
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            Task {
                await store.load()
                if inbox.list != nil { await inbox.refreshCount() }
            }
        }
        .onChange(of: store.data) { _ in
            if !tabs.contains(tab), let first = tabs.first { tab = first }
        }
        .sheet(isPresented: $showAccount) {
            AccountView(account: account, note: accountNote, changePassword: changeFromStore).environmentObject(lang).environmentObject(session)
        }
    }

    private var accountNote: String {
        store.administers
            ? lang.t("إنشاء المقاصف وحسابها البنكي والمديرين وإرسال دفعة الاشتراك تبقى في موقع خطوة.", "Creating cafeterias, their bank account, the administrators and sending a subscription payment stay on the Khotwa website.")
            : lang.t("الأقسام الإدارية (المقاصف والموظفون والاشتراك والحضور) يتولاها مدير المقصف.", "Administration (cafeterias, staff, subscription, presence) is done by the cafeteria's administrator.")
    }

    /// The password change, as the shared screen wants it: the error text, or nil when it worked.
    private func changeFromStore(_ old: String, _ new: String) async -> String? {
        if await store.changePassword(old: old, new: new) { return nil }
        let text: String = store.actionError ?? lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")
        store.actionError = nil
        return text
    }

    @ViewBuilder private var loadingOrFailed: some View {
        if let message = store.loadError {
            VStack {
                LoadFailure(message: message) { Task { await store.load() } }
                Button(lang.t("تسجيل الخروج", "Sign out")) { Task { await session.signOut() } }.buttonStyle(SoftButtonStyle(tone: .slate))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Brand.page.ignoresSafeArea())
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Brand.page.ignoresSafeArea())
        }
    }

    private var emptyHome: some View {
        NavigationStack {
            EmptyState(
                icon: "cup.and.saucer",
                title: lang.t("لا يوجد مقصف مرتبط بحسابك", "No cafeteria is linked to your account"),
                message: lang.t("اطلب من مدير المقصف ربط حسابك بمقصف.", "Ask the cafeteria manager to link your account to a cafeteria.")
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Brand.page.ignoresSafeArea())
            .toolbar { ToolbarItem(placement: .navigationBarLeading) { accountButton } }
        }
    }

    private var accountButton: some View {
        Button { showAccount = true } label: { Image(systemName: "person.crop.circle") }
            .accessibilityLabel(lang.t("حسابي", "Account"))
    }

    private var tabsView: some View {
        TabView(selection: $tab) {
            ForEach(tabs, id: \.self) { item in
                page(item)
                    .tabItem { Label(title(item), systemImage: icon(item)) }
                    .badge(badge(item))
                    .tag(item)
            }
        }
    }

    private func title(_ item: StaffTab) -> String {
        switch item {
        case .sell: return lang.t("البيع", "Sell")
        case .transfers: return lang.t("الحوالات", "Transfers")
        case .menu: return lang.t("القائمة", "Menu")
        case .sales: return lang.t("المبيعات", "Sales")
        case .admin: return lang.t("الإدارة", "Manage")
        case .messages: return lang.t("الرسائل", "Messages")
        }
    }

    private func icon(_ item: StaffTab) -> String {
        switch item {
        case .sell: return "qrcode.viewfinder"
        case .transfers: return "banknote.fill"
        case .menu: return "fork.knife"
        case .sales: return "chart.bar.fill"
        case .admin: return "gearshape.fill"
        case .messages: return "envelope.fill"
        }
    }

    private func badge(_ item: StaffTab) -> Int {
        switch item {
        case .transfers: return store.pendingTransfers.count
        case .messages: return inbox.unread
        default: return 0
        }
    }

    @ViewBuilder private func page(_ item: StaffTab) -> some View {
        if item == .messages {
            InboxScreen(store: inbox, leading: AnyView(topMenu))
        } else {
            NavigationStack {
                content(item)
                    .navigationTitle(title(item))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .navigationBarLeading) { topMenu } }
                    .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
                    } message: { Text(store.actionError ?? "") }
            }
        }
    }

    @ViewBuilder private func content(_ item: StaffTab) -> some View {
        switch item {
        case .sell: SellScreen(store: store)
        case .transfers: StaffTransfersScreen(store: store)
        case .menu: StaffMenuScreen(store: store, admin: admin)
        case .sales: StaffSalesScreen(store: store)
        case .admin: CafeAdminScreen(store: store, admin: admin)
        case .messages: EmptyView()
        }
    }

    /// The cafeteria (when there are several) and the account, on every screen.
    private var topMenu: some View {
        Menu {
            if store.cafes.count > 1 {
                Picker(lang.t("المقصف", "Cafeteria"), selection: Binding(get: { store.cafe?.id ?? "" }, set: { store.selectedCafeId = $0; store.newSale() })) {
                    ForEach(store.cafes) { cafe in Text(cafe.name).tag(cafe.id) }
                }
            }
            Button { showAccount = true } label: { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "person.crop.circle")
                if let name = store.cafe?.name, store.cafes.count > 1 { Text(name).font(.footnote).lineLimit(1) }
            }
        }
    }
}

/// «غيّر كلمة المرور المؤقتة»: the server refuses everything else until the temporary password the administrator gave is replaced.
/// «اختر كلمة مرور جديدة»: shown instead of the home while the password is a temporary one (cafeteria staff, and parents: ParentPasswordFirst).
struct ForcedPasswordView: View {
    @EnvironmentObject private var lang: LanguageStore
    @EnvironmentObject private var session: SessionStore
    let account: Account
    /// What the strip at the top says; cafeteria staff see the default.
    var note: String? = nil
    let change: (String, String) async -> String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                AlertStrip(text: note ?? lang.t("كلمة المرور الحالية مؤقتة. اختر كلمة مرور جديدة لتبدأ العمل.", "Your current password is temporary. Choose a new one to start working."), icon: "key.fill", tone: .amber)
                    .padding(18)
                PasswordChangeView(change: change)
            }
            .background(Brand.page.ignoresSafeArea())
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("تسجيل الخروج", "Sign out")) { Task { await session.signOut() } } }
            }
        }
    }
}
