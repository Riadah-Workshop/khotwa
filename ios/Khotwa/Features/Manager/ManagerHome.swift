import SwiftUI

/// The school manager's app: the same figures as the website's dashboard, sized for a phone and read-only like the website's. «المدرسة» (the plain
/// figures), «عمل الوكيل» (what Student Affairs did, task by task), «الاتجاه» (each month against the month before), «المقصف» (the school's
/// cafeterias), and «المزيد» (notifications, the report to share or save as CSV, the account).
struct ManagerHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = ManagerStore()
    @StateObject private var inbox = InboxStore()

    var body: some View {
        TabView {
            OverviewScreen(store: store, account: account)
                .tabItem { Label(lang.t("المدرسة", "School"), systemImage: "chart.bar.xaxis") }
            AgentWorkScreen(store: store)
                .tabItem { Label(lang.t("عمل الوكيل", "Agent work"), systemImage: "checklist") }
            TrendsScreen(store: store)
                .tabItem { Label(lang.t("الاتجاه", "Trends"), systemImage: "chart.line.uptrend.xyaxis") }
            CafeteriaSummaryScreen(store: store)
                .tabItem { Label(lang.t("المقصف", "Cafeteria"), systemImage: "cart.fill") }
            ManagerMoreScreen(store: store, inbox: inbox, account: account)
                .tabItem { Label(lang.t("المزيد", "More"), systemImage: "ellipsis.circle") }
                .badge(inbox.unread)
        }
        // One place reloads when the period changes, so the pickers on the tabs never load it twice.
        .onChange(of: store.range) { _ in Task { await store.load() } }
        .task {
            store.attach(session: session, lang: lang)
            inbox.attach(session: session, lang: lang)
            await store.load()
            await inbox.refreshCount()
        }
    }
}

/// The period the figures are about (the website's «الفترة الزمنية»).
struct ManagerPeriodPicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore

    var body: some View {
        Picker(lang.t("الفترة", "Period"), selection: $store.range) {
            Text(lang.t("٧ أيام", "7 days")).tag(ManagerRange.week)
            Text(lang.t("٣٠ يومًا", "30 days")).tag(ManagerRange.month)
            Text(lang.t("٩٠ يومًا", "90 days")).tag(ManagerRange.quarter)
        }
        .pickerStyle(.segmented)
    }
}

struct OverviewScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore
    let account: Account

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ManagerPeriodPicker(store: store)

                    if let message = store.loadError, store.overview == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let overview = store.overview {
                        content(overview)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(store.overview?.schoolName ?? lang.t("المدرسة", "School"))
            .navigationBarTitleDisplayMode(.large)
            .refreshable { await store.load() }
        }
    }

    @ViewBuilder
    private func content(_ overview: ManagerOverview) -> some View {
        Text(DateText.medium(overview.from, lang.language) + " – " + DateText.medium(overview.to, lang.language))
            .font(.footnote)
            .foregroundColor(.secondary)

        let percent = ManagerFigures.attendancePercent(overview.attendance)
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            StatTile(value: percent.map { "\($0)%" } ?? "—", label: lang.t("نسبة الحضور", "Attendance"), tone: .green, icon: "checkmark.seal.fill")
            StatTile(value: "\(ManagerFigures.count(overview.attendance, "absent"))", label: lang.t("حالات الغياب", "Absences"), tone: .red, icon: "person.fill.xmark")
            StatTile(value: "\(overview.students)", label: lang.t("الطلاب", "Students"), tone: .teal, icon: "person.3.fill")
            StatTile(value: "\(overview.openFollowups)", label: lang.t("متابعات مفتوحة", "Open follow-ups"), tone: .amber, icon: "flag.fill")
        }

        if !overview.attendance.isEmpty {
            let total = max(1, overview.attendance.reduce(0) { $0 + $1.value })
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("الحضور في الفترة", "Attendance in the period")).font(.headline)
                ForEach(overview.attendance, id: \.name) { item in
                    ShareBar(label: AttendanceStyle.label(item.name, lang), value: item.value, total: total, tone: AttendanceStyle.tone(item.name))
                }
            }
            .card()
        }

        if !overview.categories.isEmpty {
            let total = max(1, overview.categories.map { $0.value }.max() ?? 1)
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("الحالات حسب النوع", "Cases by type")).font(.headline)
                ForEach(overview.categories.prefix(10), id: \.name) { item in
                    ShareBar(label: item.name, value: item.value, total: total, tone: .violet)
                }
            }
            .card()
        }
    }
}

// MARK: Student Affairs work

/// What Student Affairs did in the period, task by task: done out of total with its percentage, and how the volume moved from the period before.
struct AgentWorkScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ManagerPeriodPicker(store: store)
                    if let message = store.loadError, store.overview == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let overview = store.overview {
                        content(overview)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("عمل وكيل الشؤون", "Student Affairs work"))
            .navigationBarTitleDisplayMode(.large)
            .refreshable { await store.load() }
        }
    }

    @ViewBuilder
    private func content(_ overview: ManagerOverview) -> some View {
        if let work = overview.studentAffairs, !work.tasks.isEmpty {
            let sum = ManagerInsights.overall(work.tasks)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                StatTile(value: sum.percent.map { "\($0)%" } ?? "—", label: lang.t("نسبة الإنجاز الإجمالية", "Overall completion"), tone: .teal, icon: "checkmark.circle.fill")
                StatTile(value: "\(sum.done) / \(sum.total)", label: lang.t("بنود منجزة", "Items done"), tone: .green, icon: "list.bullet.clipboard")
            }
            Text(lang.t("مقارنة مع الفترة السابقة بالطول نفسه: ", "Compared with the period before, of the same length: ") + DateText.medium(work.previous.from, lang.language) + " – " + DateText.medium(work.previous.to, lang.language))
                .font(.footnote)
                .foregroundColor(.secondary)
            VStack(alignment: .leading, spacing: 18) {
                Text(lang.t("المنجز من الإجمالي لكل مهمة", "Done out of total, task by task")).font(.headline)
                ForEach(work.tasks) { task in row(task) }
            }
            .card()
        } else {
            EmptyState(icon: "checklist", title: lang.t("لا توجد بيانات لمهام الوكيل في هذه الفترة", "There is no Student Affairs data for this period"))
        }
    }

    private func row(_ task: ManagerTask) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(ManagerInsights.taskLabel(task.key, lang)).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: ManagerInsights.changeText(task.change), tone: .slate)
            }
            HStack(alignment: .firstTextBaseline) {
                Text(counts(task)).font(.footnote).foregroundColor(.secondary)
                Spacer()
                if let rate = task.rate {
                    Text("\(rate)%").font(.subheadline.weight(.bold)).monospacedDigit()
                }
            }
            RateBar(rate: task.rate, tone: .teal)
        }
    }

    private func counts(_ task: ManagerTask) -> String {
        guard let done = task.done else { return String(task.total) }
        let word = ManagerInsights.doneLabel(task.key, lang)
        return "\(done) / \(task.total)" + (word.isEmpty ? "" : " · " + word)
    }
}

/// A thin bar for a percentage (nothing drawn but the track when there is no rate).
struct RateBar: View {
    let rate: Int?
    var tone: Tone = .teal

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(tone.soft)
                Capsule().fill(tone.ink).frame(width: proxy.size.width * CGFloat(Double(min(max(rate ?? 0, 0), 100)) / 100))
            }
        }
        .frame(height: 8)
        .opacity(rate == nil ? 0.4 : 1)
        .accessibilityHidden(true)
    }
}

// MARK: Months and students

/// Each month against the month before it, and the students by grade. The monthly counts are not running totals: what matters is the change.
struct TrendsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let message = store.loadError, store.overview == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let overview = store.overview {
                        content(overview)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الطلاب والاتجاه", "Students and trend"))
            .navigationBarTitleDisplayMode(.large)
            .refreshable { await store.load() }
        }
    }

    @ViewBuilder
    private func content(_ overview: ManagerOverview) -> some View {
        if let months = overview.monthly, !months.isEmpty {
            MonthlyCompareCard(months: months)
        } else if overview.trend.count > 1 {
            // An older server sends only the counts per month.
            let top = max(1, overview.trend.map { $0.value }.max() ?? 1)
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("الحالات شهريًا", "Cases by month")).font(.headline)
                ForEach(overview.trend, id: \.month) { item in
                    ShareBar(label: DateText.month(item.month, lang.language), value: item.value, total: top, tone: .violet)
                }
            }
            .card()
        }

        if !overview.grades.isEmpty {
            let top = max(1, overview.grades.map { $0.value }.max() ?? 1)
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("الطلاب حسب الصف", "Students by grade")).font(.headline)
                ForEach(overview.grades, id: \.name) { item in
                    ShareBar(label: item.name, value: item.value, total: top, tone: .blue)
                }
            }
            .card()
        }
    }
}

struct MonthlyCompareCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let months: [ManagerMonth]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(lang.t("كل شهر مقابل الشهر السابق", "Each month against the month before")).font(.headline)
            Text(lang.t("نسبة التغير عن الشهر الذي قبله، لا الأرقام التراكمية. الشهر الجاري يُقارن بنفس عدد الأيام من الشهر السابق.", "The change from the month before, not running totals. The month in progress is held against the same days of the month before."))
                .font(.footnote)
                .foregroundColor(.secondary)
            ForEach(Array(months.reversed())) { month in
                VStack(alignment: .leading, spacing: 10) {
                    Divider()
                    HStack(alignment: .firstTextBaseline) {
                        Text(DateText.month(month.month, lang.language)).font(.subheadline.weight(.bold))
                        if month.inProgress, let days = month.daysIn {
                            Text(lang.t("\(days) يومًا حتى الآن", "\(days) days so far")).font(.caption).foregroundColor(.secondary)
                        }
                    }
                    HStack(alignment: .top, spacing: 10) {
                        metric(lang.t("الحالات", "Cases"), value: String(month.cases), change: month.casesChange, unit: "%", upIsGood: false)
                        metric(lang.t("نسبة الحضور", "Attendance"), value: month.attendanceRate.map { "\($0)%" } ?? "—", change: month.attendancePoints, unit: " " + lang.t("نقطة", "pts"), upIsGood: true)
                        metric(lang.t("نسبة الغياب", "Absence"), value: month.absenceRate.map { "\($0)%" } ?? "—", change: month.absencePoints, unit: " " + lang.t("نقطة", "pts"), upIsGood: false)
                    }
                }
            }
        }
        .card()
    }

    private func metric(_ title: String, value: String, change: Int?, unit: String, upIsGood: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundColor(.secondary)
            Text(value).font(.title3.weight(.bold)).monospacedDigit()
            Pill(text: ManagerInsights.changeText(change, unit: unit), tone: ManagerInsights.tone(change: change, upIsGood: upIsGood))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: The school's cafeterias

/// The website's «مقصف فسحتي» tab: each cafeteria linked to the school with its purchases and sales.
struct CafeteriaSummaryScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.cafeteriaError, store.cafeterias == nil {
                        LoadFailure(message: message) { Task { await store.loadCafeterias() } }
                    } else if let cafeterias = store.cafeterias {
                        if cafeterias.isEmpty {
                            EmptyState(icon: "cart", title: lang.t("لا يوجد مقصف مرتبط بهذه المدرسة حاليًا", "No cafeteria is linked to this school yet"))
                        } else {
                            ForEach(cafeterias) { cafeteria in
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(cafeteria.name).font(.headline)
                                    HStack(spacing: 12) {
                                        StatTile(value: cafeteria.sales + " " + lang.t("ر.س", "SAR"), label: lang.t("إجمالي المبيعات", "Total sales"), tone: .amber, icon: "banknote")
                                        StatTile(value: String(cafeteria.purchases), label: lang.t("عدد العمليات", "Purchases"), tone: .teal, icon: "cart.fill")
                                    }
                                }
                                .card()
                            }
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("مقصف فسحتي", "Fushati cafeteria"))
            .navigationBarTitleDisplayMode(.large)
            .refreshable { await store.loadCafeterias() }
            .task { if store.cafeterias == nil { await store.loadCafeterias() } }
        }
    }
}

// MARK: More

struct ManagerMoreScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ManagerStore
    @ObservedObject var inbox: InboxStore
    let account: Account

    private var note: String {
        lang.t("لوحة مدير المدرسة للاطلاع والتقارير فقط، ولا يمكن تعديل أي سجل منها.", "The school manager's dashboard is for viewing and reports only: no record can be changed from it.")
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        InboxScreen(store: inbox, embedded: true)
                    } label: {
                        HStack {
                            Label(lang.t("الإشعارات", "Notifications"), systemImage: "bell.fill")
                            Spacer()
                            if inbox.unread > 0 {
                                Text(String(inbox.unread))
                                    .font(.caption.weight(.bold))
                                    .foregroundColor(.white)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 2)
                                    .background(Tone.red.ink)
                                    .clipShape(Capsule())
                            }
                        }
                    }
                } header: {
                    Text(lang.t("الخدمات", "Services"))
                }
                Section {
                    if let file = store.exportFile {
                        ShareLink(item: file) {
                            Label(lang.t("تصدير التقرير CSV", "Export the report as CSV"), systemImage: "square.and.arrow.up")
                        }
                    }
                    if !store.summaryText.isEmpty {
                        ShareLink(item: store.summaryText) {
                            Label(lang.t("مشاركة ملخص التقرير", "Share a summary of the report"), systemImage: "text.alignleft")
                        }
                    }
                } header: {
                    Text(lang.t("التقرير", "The report"))
                } footer: {
                    Text(lang.t("التقرير يخص الفترة المختارة في تبويب «المدرسة».", "The report covers the period chosen on the School tab."))
                }
                Section {
                    NavigationLink {
                        AccountView(account: account, note: note, embedded: true)
                    } label: {
                        Label(lang.t("حسابي", "My account"), systemImage: "person.crop.circle")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(lang.t("المزيد", "More"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
