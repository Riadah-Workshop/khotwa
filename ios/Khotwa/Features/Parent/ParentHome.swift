import SwiftUI

/// The tabs of the parent's app.
enum ParentTab: Hashable {
    case home, follow, cafeteria, messages, account
}

/// The parent's app: «الرئيسية» (today at a glance), «المتابعة» (attendance, cases, leave), «المقصف» (the cafeteria wallet),
/// «الرسائل» (notifications) and «حسابي».
struct ParentHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    let account: Account
    @StateObject private var store = ParentStore()
    @StateObject private var inbox = InboxStore()
    @StateObject private var cafe = CafeStore()
    @State private var tab: ParentTab = .home
    @State private var followSection: FollowSection = .attendance
    @State private var cafeSection: CafeSection = .topUp

    var body: some View {
        TabView(selection: $tab) {
            HomeScreen(account: account, store: store, inbox: inbox, cafe: cafe, tab: $tab, followSection: $followSection, cafeSection: $cafeSection)
                .tabItem { Label(lang.t("الرئيسية", "Home"), systemImage: "house.fill") }
                .tag(ParentTab.home)
            FollowScreen(store: store, section: $followSection)
                .tabItem { Label(lang.t("المتابعة", "Follow-up"), systemImage: "calendar") }
                .badge(pendingCount)
                .tag(ParentTab.follow)
            CafeteriaScreen(store: store, cafe: cafe, section: $cafeSection)
                .tabItem { Label(lang.t("المقصف", "Cafeteria"), systemImage: "cup.and.saucer.fill") }
                .tag(ParentTab.cafeteria)
            InboxScreen(store: inbox)
                .tabItem { Label(lang.t("الرسائل", "Messages"), systemImage: "envelope.fill") }
                .badge(inbox.unread)
                .tag(ParentTab.messages)
            ParentAccountView(account: account, store: store)
                .tabItem { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
                .tag(ParentTab.account)
        }
        .task {
            store.attach(session: session, lang: lang)
            inbox.attach(session: session, lang: lang)
            cafe.attach(session: session, lang: lang)
            async let children: Void = store.load()
            async let messages: Void = inbox.load()
            async let wallets: Void = cafe.loadRecords()
            _ = await (children, messages, wallets)
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active, inbox.list != nil { Task { await inbox.refreshCount() } }
        }
    }

    private var pendingCount: Int {
        store.leaves?.requests.filter { $0.status == "pending" }.count ?? 0
    }
}

// MARK: Home

/// Today at a glance: the chosen child's status, what needs attention, shortcuts, the wallet and the latest messages.
struct HomeScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @ObservedObject var store: ParentStore
    @ObservedObject var inbox: InboxStore
    @ObservedObject var cafe: CafeStore
    @Binding var tab: ParentTab
    @Binding var followSection: FollowSection
    @Binding var cafeSection: CafeSection

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    greeting
                    if let message = store.loadError, store.status == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if store.status == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    } else if store.children.isEmpty {
                        EmptyState(
                            icon: "person.crop.circle.badge.questionmark",
                            title: lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"),
                            message: lang.t("تواصل مع شؤون الطلاب في المدرسة لربط أبنائك برقم جوالك.", "Contact the school's Student Affairs office to link your children to your mobile number.")
                        )
                    } else {
                        ChildSwitcher(store: store)
                        if let child = store.selected {
                            ChildHero(child: child, showSchool: true)
                            alerts(for: child)
                            shortcuts
                            walletCard(for: child)
                            latestMessages
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الرئيسية", "Home"))
            .navigationBarTitleDisplayMode(.inline)
            .refreshable {
                async let children: Void = store.load()
                async let messages: Void = inbox.load()
                async let wallets: Void = cafe.loadRecords()
                _ = await (children, messages, wallets)
            }
        }
    }

    private var greeting: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(lang.t("مرحبًا", "Welcome") + (firstName.isEmpty ? "" : "، " + firstName)).font(.title2.weight(.bold))
            Text(DateText.long(DateText.today(), lang.language)).font(.subheadline).foregroundColor(.secondary)
        }
    }

    private var firstName: String {
        account.name.trimmed.split(separator: " ").first.map(String.init) ?? ""
    }

    // What needs the parent's attention, most useful first.
    @ViewBuilder private func alerts(for child: Child) -> some View {
        let openCases = child.cases.filter { $0.followStatus == "open" }.count
        let pending = store.leaves?.requests.filter { $0.status == "pending" }.count ?? 0
        let records = cafe.records(for: child)
        VStack(spacing: 8) {
            if inbox.unread > 0 {
                AlertStrip(
                    text: lang.t("لديك \(inbox.unread) رسالة غير مقروءة", "You have \(inbox.unread) unread message(s)"),
                    icon: "envelope.badge.fill", tone: .blue
                ) { tab = .messages }
            }
            if openCases > 0 {
                AlertStrip(
                    text: lang.t("\(openCases) حالة قيد المتابعة لـ ", "\(openCases) case(s) being followed up for ") + firstWord(child.name),
                    icon: "exclamationmark.triangle.fill", tone: .amber
                ) { followSection = .cases; tab = .follow }
            }
            if pending > 0 {
                AlertStrip(
                    text: lang.t("\(pending) طلب استئذان بانتظار رد المدرسة", "\(pending) leave request(s) waiting for the school"),
                    icon: "hourglass", tone: .amber
                ) { followSection = .leave; tab = .follow }
            }
            ForEach(records.prefix(1)) { record in
                if record.cafeteria.isActive, record.balanceMinor <= 0 {
                    AlertStrip(text: lang.t("رصيد المقصف انتهى. اشحن الرصيد ليتمكن من الشراء.", "The cafeteria balance is empty. Add credit so purchases work."), icon: "creditcard.trianglebadge.exclamationmark", tone: .red) { cafeSection = .topUp; tab = .cafeteria }
                } else if record.cafeteria.isActive, record.dailyLimitMinor > 0, record.balanceMinor < record.dailyLimitMinor {
                    AlertStrip(text: lang.t("الرصيد أقل من الحد اليومي.", "The balance is lower than the daily limit."), icon: "creditcard", tone: .amber) { cafeSection = .topUp; tab = .cafeteria }
                }
            }
        }
    }

    private var shortcuts: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            QuickTile(title: lang.t("طلب استئذان", "Request leave"), icon: "calendar.badge.plus", tone: .amber) { followSection = .leave; tab = .follow }
            QuickTile(title: lang.t("سجل الحضور", "Attendance"), icon: "calendar", tone: .teal) { followSection = .attendance; tab = .follow }
            QuickTile(title: lang.t("شحن رصيد المقصف", "Add cafeteria credit"), icon: "creditcard.fill", tone: .green) { cafeSection = .topUp; tab = .cafeteria }
            QuickTile(title: lang.t("الرسائل", "Messages"), icon: "envelope.fill", tone: .blue, badge: inbox.unread) { tab = .messages }
        }
    }

    @ViewBuilder private func walletCard(for child: Child) -> some View {
        if let record = cafe.records(for: child).first {
            Button {
                tab = .cafeteria
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label(lang.t("مقصف فسحتي", "Fushati cafeteria"), systemImage: "cup.and.saucer.fill").font(.subheadline.weight(.semibold)).foregroundColor(Tone.amber.ink)
                        Spacer()
                        Image(systemName: "chevron.forward").font(.footnote.weight(.semibold)).foregroundColor(.secondary)
                    }
                    HStack(alignment: .firstTextBaseline) {
                        Text(Money.amount(record.balanceMinor)).font(.system(size: 34, weight: .bold, design: .rounded)).monospacedDigit()
                        Text(lang.t("ر.س", "SAR")).font(.subheadline.weight(.semibold)).foregroundColor(.secondary)
                        Spacer()
                        Text(lang.t("الرصيد الحالي", "Current balance")).font(.footnote).foregroundColor(.secondary)
                    }
                    SpendBar(spent: record.todaySpentMinor, limit: record.dailyLimitMinor)
                    Text(spentLine(record)).font(.footnote).foregroundColor(.secondary)
                }
                .foregroundColor(.primary)
                .card()
            }
            .buttonStyle(.plain)
        }
    }

    private func spentLine(_ record: CafeRecord) -> String {
        let spent: String = Money.text(record.todaySpentMinor, lang)
        let limit: String = Money.text(record.dailyLimitMinor, lang)
        return lang.t("صُرف اليوم ", "Spent today ") + spent + lang.t(" من ", " of ") + limit
    }

    @ViewBuilder private var latestMessages: some View {
        let recent = Array(inbox.items.prefix(2))
        if !recent.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text(lang.t("آخر الرسائل", "Latest messages")).font(.headline)
                    Spacer()
                    Button(lang.t("عرض الكل", "See all")) { tab = .messages }.font(.subheadline.weight(.semibold))
                }
                ForEach(recent) { item in
                    Button {
                        Task { await inbox.open(item) }
                        tab = .messages
                    } label: {
                        InboxRow(item: item)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func firstWord(_ name: String) -> String {
        name.trimmed.split(separator: " ").first.map(String.init) ?? name
    }
}

/// «Spent today of the daily limit»: a thin bar that turns amber near the limit and red at it.
struct SpendBar: View {
    let spent: Int
    let limit: Int

    var body: some View {
        let share = limit > 0 ? min(1.0, Double(spent) / Double(limit)) : (spent > 0 ? 1.0 : 0.0)
        let tone: Tone = share >= 1 ? .red : (share >= 0.8 ? .amber : .green)
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(tone.soft)
                Capsule().fill(tone.ink).frame(width: max(share > 0 ? 8 : 0, proxy.size.width * CGFloat(share)))
            }
        }
        .frame(height: 8)
    }
}

/// The green panel of a child: name, school, and today's status with the three counters.
struct ChildHero: View {
    @EnvironmentObject private var lang: LanguageStore
    let child: Child
    var showSchool = false

    var body: some View {
        HeroPanel {
            HStack(spacing: 12) {
                Avatar(name: child.name, size: 52, onDark: true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(child.name).font(.title3.weight(.bold)).lineLimit(2)
                    Text(child.grade + " • " + child.classroom).font(.subheadline).opacity(0.9)
                    if showSchool, let school = child.schoolName, !school.isEmpty {
                        Label(school, systemImage: "building.2").font(.caption).opacity(0.85)
                    }
                }
                Spacer(minLength: 0)
            }
            let today = child.status(on: DateText.today())
            HStack(spacing: 10) {
                Image(systemName: today.map { AttendanceStyle.icon($0) } ?? "circle.dashed").font(.title2)
                VStack(alignment: .leading, spacing: 1) {
                    Text(lang.t("اليوم", "Today")).font(.caption).opacity(0.85)
                    Text(today.map { AttendanceStyle.label($0, lang) } ?? lang.t("لم يُسجَّل بعد", "Not recorded yet")).font(.headline)
                }
                Spacer()
            }
            .padding(12)
            .background(Color.white.opacity(0.16))
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            HStack(spacing: 8) {
                heroCount("present", lang.t("حضور", "Present"))
                heroCount("late", lang.t("تأخر", "Late"))
                heroCount("absent", lang.t("غياب", "Absent"))
            }
        }
    }

    private func heroCount(_ key: String, _ title: String) -> some View {
        VStack(spacing: 2) {
            Text("\(child.attendanceCounts[key] ?? 0)").font(.title3.weight(.bold)).monospacedDigit()
            Text(title).font(.caption).opacity(0.9)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(Color.white.opacity(0.12))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
