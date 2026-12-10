import SwiftUI

/// The parent's app: «أبنائي» (every child across the city's schools), «الاستئذان» (leave requests) and the account.
struct ParentHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = ParentStore()

    var body: some View {
        TabView {
            ChildrenScreen(store: store)
                .tabItem { Label(lang.t("أبنائي", "My children"), systemImage: "person.2.fill") }
            LeaveScreen(store: store)
                .tabItem { Label(lang.t("الاستئذان", "Leave"), systemImage: "calendar.badge.clock") }
                .badge(pendingCount)
            AccountView(account: account)
                .tabItem { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
        }
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
        }
    }

    private var pendingCount: Int {
        store.leaves?.requests.filter { $0.status == "pending" }.count ?? 0
    }
}

// MARK: Children

struct ChildrenScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentStore

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(DateText.long(DateText.today(), lang.language)).font(.subheadline).foregroundColor(.secondary)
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
                        ForEach(store.children, id: \.listID) { child in
                            NavigationLink {
                                ChildDetailView(child: child, store: store)
                            } label: {
                                ChildCard(child: child, showSchool: (store.status?.schoolCount ?? 1) > 1)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("أبنائي", "My children"))
            .refreshable { await store.load() }
        }
    }
}

struct ChildCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let child: Child
    var showSchool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Text(String(child.name.trimmed.prefix(1)))
                    .font(.title3.weight(.bold))
                    .foregroundColor(Tone.teal.ink)
                    .frame(width: 48, height: 48)
                    .background(Tone.teal.soft)
                    .clipShape(Circle())
                VStack(alignment: .leading, spacing: 3) {
                    Text(child.name).font(.headline)
                    Text(child.grade + " • " + child.classroom).font(.subheadline).foregroundColor(.secondary)
                    if showSchool, let school = child.schoolName, !school.isEmpty {
                        Label(school, systemImage: "building.2").font(.caption).foregroundColor(.secondary)
                    }
                }
                Spacer()
                Image(systemName: lang.language.isArabic ? "chevron.left" : "chevron.right").foregroundColor(.secondary)
            }
            todayRow
            HStack(spacing: 8) {
                counter("present", lang.t("حضور", "Present"))
                counter("late", lang.t("تأخر", "Late"))
                counter("absent", lang.t("غياب", "Absent"))
            }
        }
        .card()
    }

    private var todayRow: some View {
        let today = child.status(on: DateText.today())
        return HStack {
            Text(lang.t("اليوم", "Today")).font(.subheadline).foregroundColor(.secondary)
            Spacer()
            if let status = today {
                Pill(text: AttendanceStyle.label(status, lang), tone: AttendanceStyle.tone(status), icon: AttendanceStyle.icon(status))
            } else {
                Pill(text: lang.t("لم يُسجَّل بعد", "Not recorded yet"), tone: .slate, icon: "circle.dashed")
            }
        }
    }

    private func counter(_ key: String, _ title: String) -> some View {
        VStack(spacing: 2) {
            Text("\(child.attendanceCounts[key] ?? 0)").font(.title3.weight(.bold)).foregroundColor(AttendanceStyle.tone(key).ink).monospacedDigit()
            Text(title).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(AttendanceStyle.tone(key).soft)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

struct ChildDetailView: View {
    @EnvironmentObject private var lang: LanguageStore
    let child: Child
    @ObservedObject var store: ParentStore
    @State private var showLeaveForm = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                ChildCard(child: child, showSchool: true)

                Button {
                    showLeaveForm = true
                } label: {
                    Label(lang.t("طلب استئذان لهذا الابن", "Request leave for this child"), systemImage: "calendar.badge.plus")
                }
                .buttonStyle(PrimaryButtonStyle())

                SectionHeader(
                    title: lang.t("آخر أيام الحضور", "Recent attendance"),
                    detail: lang.t("آخر ", "Last ") + "\(min(child.attendance.count, 20))"
                )
                if child.attendance.isEmpty {
                    EmptyState(icon: "calendar", title: lang.t("لا توجد سجلات حضور بعد", "No attendance records yet"))
                } else {
                    VStack(spacing: 0) {
                        ForEach(Array(child.attendance.prefix(20).enumerated()), id: \.offset) { index, row in
                            HStack {
                                Text(DateText.long(row.date, lang.language)).font(.subheadline)
                                Spacer()
                                Pill(text: AttendanceStyle.label(row.status, lang), tone: AttendanceStyle.tone(row.status))
                            }
                            .padding(.vertical, 10)
                            if index < min(child.attendance.count, 20) - 1 { Divider() }
                        }
                    }
                    .card()
                }

                SectionHeader(title: lang.t("الملاحظات والحالات", "Notes and cases"))
                if child.cases.isEmpty {
                    EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد حالات مسجلة", "No cases recorded"))
                } else {
                    VStack(spacing: 0) {
                        ForEach(Array(child.cases.prefix(30).enumerated()), id: \.offset) { index, row in
                            caseRow(row)
                            if index < min(child.cases.count, 30) - 1 { Divider() }
                        }
                    }
                    .card()
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(child.name)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showLeaveForm) {
            LeaveFormView(store: store, preselected: child)
        }
    }

    private func caseRow(_ row: CaseRow) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(row.type).font(.subheadline.weight(.semibold))
                Spacer()
                if let pill = FollowStyle.pill(row.followStatus, lang) { Pill(text: pill.0, tone: pill.1) }
            }
            HStack(spacing: 10) {
                if let date = row.date, !date.isEmpty { Text(DateText.medium(date, lang.language)).font(.footnote).foregroundColor(.secondary) }
                if let time = row.arrivalTime, !time.isEmpty { Label(time, systemImage: "clock").font(.footnote).foregroundColor(.secondary) }
                if let time = row.exitTime, !time.isEmpty { Label(time, systemImage: "figure.walk.departure").font(.footnote).foregroundColor(.secondary) }
            }
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
