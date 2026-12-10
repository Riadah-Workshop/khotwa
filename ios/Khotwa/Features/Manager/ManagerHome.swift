import SwiftUI

/// The school manager's app: one overview of the school, read-only (the same figures as the website's dashboard, sized for a phone).
struct ManagerHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = ManagerStore()

    var body: some View {
        TabView {
            OverviewScreen(store: store, account: account)
                .tabItem { Label(lang.t("المدرسة", "School"), systemImage: "chart.bar.xaxis") }
            AccountView(account: account)
                .tabItem { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
        }
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
        }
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
                    Picker(lang.t("الفترة", "Period"), selection: $store.range) {
                        Text(lang.t("٧ أيام", "7 days")).tag(ManagerRange.week)
                        Text(lang.t("٣٠ يومًا", "30 days")).tag(ManagerRange.month)
                        Text(lang.t("٩٠ يومًا", "90 days")).tag(ManagerRange.quarter)
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: store.range) { _ in Task { await store.load() } }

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

        if !overview.grades.isEmpty {
            let total = max(1, overview.grades.map { $0.value }.max() ?? 1)
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("الطلاب حسب الصف", "Students by grade")).font(.headline)
                ForEach(overview.grades, id: \.name) { item in
                    ShareBar(label: item.name, value: item.value, total: total, tone: .blue)
                }
            }
            .card()
        }

        if overview.trend.count > 1 {
            let top = max(1, overview.trend.map { $0.value }.max() ?? 1)
            VStack(alignment: .leading, spacing: 12) {
                Text(lang.t("الحالات شهريًا", "Cases by month")).font(.headline)
                HStack(alignment: .bottom, spacing: 8) {
                    ForEach(overview.trend, id: \.month) { item in
                        VStack(spacing: 4) {
                            Text("\(item.value)").font(.caption2).monospacedDigit()
                            RoundedRectangle(cornerRadius: 4, style: .continuous)
                                .fill(Tone.violet.ink)
                                .frame(height: max(4, 90 * CGFloat(item.value) / CGFloat(top)))
                            Text(String(item.month.suffix(2))).font(.caption2).foregroundColor(.secondary)
                        }
                        .frame(maxWidth: 28)
                    }
                    Spacer(minLength: 0)
                }
                .frame(height: 130, alignment: .bottom)
            }
            .card()
        }
    }
}
