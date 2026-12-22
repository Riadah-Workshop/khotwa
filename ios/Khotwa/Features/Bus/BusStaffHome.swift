import SwiftUI

/// The school bus staff's app (docs/SCHOOL-BUS.md): the driver and the escort run their trips; the transport operator watches the day and handles the alerts.
/// The same account and the same sign-in as on the website. Setting up the buses, routes, cards, stickers, readers and the team stays on the website.
struct BusStaffHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    let account: Account
    @StateObject private var store = BusStore()
    @State private var showAccount = false

    var body: some View {
        Group {
            if let me = store.me {
                if me.isOperator {
                    operatorTabs
                } else {
                    BusCrewHome(store: store, showAccount: { showAccount = true })
                }
            } else if let message = store.loadError {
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
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
            await store.flushQueue()
            // A minute at a time while the app is open: the operator's alerts and the trips of the day.
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 60_000_000_000)
                if scenePhase == .active { await store.refresh() }
            }
        }
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            Task {
                await store.refresh()
                await store.flushQueue()
            }
        }
        .sheet(isPresented: $showAccount) {
            AccountView(account: account, note: accountNote).environmentObject(lang).environmentObject(session)
        }
    }

    private var accountNote: String {
        lang.t("إعداد الحافلات والمسارات والبطاقات والفريق يتولاه مشغّل النقل من موقع خطوة.", "Setting up the buses, routes, cards and the team is done by the transport operator on the Khotwa website.")
    }

    private var operatorTabs: some View {
        TabView {
            BusTodayScreen(store: store, showAccount: { showAccount = true })
                .tabItem { Label(lang.t("اليوم", "Today"), systemImage: "bus.fill") }
            BusLiveScreen(showAccount: { showAccount = true })
                .tabItem { Label(lang.t("الخريطة", "Live map"), systemImage: "map.fill") }
            BusAlertsScreen(store: store, showAccount: { showAccount = true })
                .tabItem { Label(lang.t("التنبيهات", "Alerts"), systemImage: "exclamationmark.triangle.fill") }
                .badge(store.home?.alerts.count ?? 0)
        }
    }
}
