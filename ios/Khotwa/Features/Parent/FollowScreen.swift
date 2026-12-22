import SwiftUI

enum FollowSection: Hashable {
    case attendance, cases, leave, absence, activities, family, complaints, report, bus
}

/// «المتابعة»: for the chosen child, the attendance calendar, the school's cases, the leave requests, absence notices, trips and activities to
/// approve, emergency contacts and notes, complaints, and the student report (Madrasati's layout: docs/STUDENT-REPORT.md).
struct FollowScreen: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentStore
    @Binding var section: FollowSection
    @StateObject private var family = FamilyStore()
    @State private var showForm = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let message = store.loadError, store.status == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if store.status == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    } else if store.children.isEmpty {
                        EmptyState(icon: "person.crop.circle.badge.questionmark", title: lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"))
                    } else if let child = store.selected {
                        ChildSwitcher(store: store)
                        childLine(child)
                        ChipBar(items: chips(for: child), selection: $section)
                            .padding(.horizontal, -16)
                        switch section {
                        case .attendance: AttendanceSection(child: child)
                        case .cases: CasesSection(child: child)
                        case .leave: LeaveSection(store: store, child: child, showForm: $showForm)
                        case .absence: AbsenceSection(store: family, child: child, children: store.children)
                        case .activities: ActivitiesSection(store: family, child: child)
                        case .family: FamilyInfoSection(store: family, child: child)
                        case .complaints: ComplaintsSection(store: family, child: child)
                        case .report: ChildReportSection(child: child)
                        case .bus: ChildBusSection(child: child)
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("المتابعة", "Follow-up"))
            .navigationBarTitleDisplayMode(.inline)
            .refreshable {
                await store.load()
                await family.load()
            }
            .sheet(isPresented: $showForm) { LeaveFormView(store: store, preselected: store.selected) }
            .task {
                family.attach(session: session, lang: lang)
                await family.load()
            }
        }
    }

    /// The sections, with a count on the ones that wait for the parent: open cases, trips to answer, replies of the school to read.
    private func chips(for child: Child) -> [ChipItem<FollowSection>] {
        [
            ChipItem(id: .attendance, label: lang.t("الحضور", "Attendance")),
            ChipItem(id: .cases, label: lang.t("الحالات", "Cases"), badge: openCases(child)),
            ChipItem(id: .leave, label: lang.t("الاستئذان", "Leave")),
            ChipItem(id: .absence, label: lang.t("إبلاغ غياب", "Absence")),
            ChipItem(id: .activities, label: lang.t("الأنشطة", "Activities"), badge: family.waitingActivities),
            ChipItem(id: .family, label: lang.t("الطوارئ والملاحظات", "Emergency & notes")),
            ChipItem(id: .complaints, label: lang.t("الشكاوى", "Complaints"), badge: family.unreadComplaints),
            ChipItem(id: .report, label: lang.t("تقرير الطالب", "Student report")),
            ChipItem(id: .bus, label: lang.t("الحافلة", "School bus")),
        ]
    }

    private func openCases(_ child: Child) -> Int { child.cases.filter { $0.followStatus == "open" }.count }

    private func childLine(_ child: Child) -> some View {
        let place: String = child.grade + " • " + child.classroom
        let school: String = (store.status?.schoolCount ?? 1) > 1 ? " • " + (child.schoolName ?? "") : ""
        return HStack(spacing: 12) {
            Avatar(name: child.name, size: 40)
            VStack(alignment: .leading, spacing: 1) {
                Text(child.name).font(.headline)
                Text(place + school).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
        }
    }
}

// MARK: Attendance

struct AttendanceSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let child: Child
    @State private var month: Date = DateText.calendar.date(from: DateText.calendar.dateComponents([.year, .month], from: Date())) ?? Date()

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                tile("present", lang.t("حضور", "Present"))
                tile("late", lang.t("تأخر", "Late"))
                tile("absent", lang.t("غياب", "Absent"))
            }
            AttendanceCalendar(rows: child.attendance, month: $month)
                .card()
            let rows = monthRows
            SectionHeader(title: lang.t("سجلات الشهر", "This month's records"), detail: "\(rows.count)")
            if rows.isEmpty {
                EmptyState(icon: "calendar", title: lang.t("لا توجد سجلات في هذا الشهر", "No records this month"))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                        HStack {
                            Text(DateText.long(row.date, lang.language)).font(.subheadline)
                            Spacer()
                            Pill(text: AttendanceStyle.label(row.status, lang), tone: AttendanceStyle.tone(row.status), icon: AttendanceStyle.icon(row.status))
                        }
                        .padding(.vertical, 10)
                        if index < rows.count - 1 { Divider() }
                    }
                }
                .card()
            }
        }
    }

    private var monthRows: [AttendanceRow] {
        let prefix = String(DateText.day(month).prefix(7))
        return child.attendance.filter { $0.date.hasPrefix(prefix) }.sorted { $0.date > $1.date }
    }

    private func tile(_ key: String, _ title: String) -> some View {
        StatTile(value: "\(child.attendanceCounts[key] ?? 0)", label: title, tone: AttendanceStyle.tone(key), icon: AttendanceStyle.icon(key))
    }
}

/// A month as a grid of days, each marked with the day's status. Weeks start on Sunday, as in Saudi schools.
struct AttendanceCalendar: View {
    @EnvironmentObject private var lang: LanguageStore
    let rows: [AttendanceRow]
    @Binding var month: Date

    private var calendar: Calendar {
        var calendar = DateText.calendar
        calendar.locale = lang.language.locale
        calendar.firstWeekday = 1
        return calendar
    }

    private var statusByDay: [String: String] {
        var map: [String: String] = [:]
        for row in rows { map[String(row.date.prefix(10))] = row.status }
        return map
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Button { step(-1) } label: { Image(systemName: "chevron.backward").frame(width: 36, height: 36) }
                    .disabled(!canStep(-1))
                Spacer()
                Text(title).font(.headline)
                Spacer()
                Button { step(1) } label: { Image(systemName: "chevron.forward").frame(width: 36, height: 36) }
                    .disabled(!canStep(1))
            }
            let symbols = calendar.veryShortStandaloneWeekdaySymbols
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 6) {
                ForEach(0..<7, id: \.self) { index in
                    Text(symbols[index]).font(.caption2.weight(.semibold)).foregroundColor(.secondary)
                }
                ForEach(Array(cells.enumerated()), id: \.offset) { _, cell in
                    if let day = cell { dayCell(day) } else { Color.clear.frame(height: 38) }
                }
            }
            HStack(spacing: 14) {
                legend("present", lang.t("حاضر", "Present"))
                legend("late", lang.t("متأخر", "Late"))
                legend("absent", lang.t("غائب", "Absent"))
            }
            .font(.caption)
        }
    }

    private var title: String {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = DateText.riyadh
        formatter.locale = lang.language.locale
        formatter.dateFormat = "LLLL yyyy"
        return formatter.string(from: month)
    }

    /// Leading blanks for the weekday of the 1st, then one entry per day: «2026-12-10».
    private var cells: [String?] {
        guard let days = calendar.range(of: .day, in: .month, for: month) else { return [] }
        let blanks = calendar.component(.weekday, from: month) - calendar.firstWeekday
        let prefix = String(DateText.day(month).prefix(8))
        var result: [String?] = Array(repeating: nil, count: max(0, blanks))
        for day in days { result.append(prefix + (day < 10 ? "0" : "") + String(day)) }
        return result
    }

    private func dayCell(_ day: String) -> some View {
        let status = statusByDay[day]
        let isToday = day == DateText.today()
        let tone = status.map { AttendanceStyle.tone($0) }
        return Text(String(Int(day.suffix(2)) ?? 0))
            .font(.subheadline.weight(status == nil ? .regular : .bold))
            .monospacedDigit()
            .foregroundColor(tone?.ink ?? .primary)
            .frame(maxWidth: .infinity, minHeight: 38)
            .background(tone?.soft ?? Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(isToday ? Brand.solid : Color.clear, lineWidth: 2))
            .accessibilityLabel(DateText.long(day, lang.language) + (status.map { ", " + AttendanceStyle.label($0, lang) } ?? ""))
    }

    private func legend(_ key: String, _ title: String) -> some View {
        HStack(spacing: 5) {
            Circle().fill(AttendanceStyle.tone(key).ink).frame(width: 9, height: 9)
            Text(title).foregroundColor(.secondary)
        }
    }

    // The calendar may go back to the first month that has a record, and forward to this month.
    private var earliest: Date {
        let first = rows.map { String($0.date.prefix(10)) }.min() ?? DateText.today()
        let date = DateText.date(fromDay: first) ?? Date()
        return calendar.date(from: calendar.dateComponents([.year, .month], from: date)) ?? date
    }

    private var latest: Date {
        calendar.date(from: calendar.dateComponents([.year, .month], from: Date())) ?? Date()
    }

    private func canStep(_ by: Int) -> Bool {
        guard let target = calendar.date(byAdding: .month, value: by, to: month) else { return false }
        return by < 0 ? target >= earliest : target <= latest
    }

    private func step(_ by: Int) {
        if canStep(by), let target = calendar.date(byAdding: .month, value: by, to: month) { month = target }
    }
}

// MARK: Cases

struct CasesSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let child: Child

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            let rows = child.cases.sorted { ($0.date ?? "") > ($1.date ?? "") }
            if rows.isEmpty {
                EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد حالات مسجلة", "No cases recorded"), message: lang.t("ستظهر هنا الملاحظات والحالات التي تسجلها المدرسة على ابنك.", "Notes and cases the school records for your child appear here."))
            } else {
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    CaseCard(row: row)
                }
            }
        }
    }
}

struct CaseCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let row: CaseRow

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(row.type).font(.subheadline.weight(.semibold))
                Spacer()
                if let pill = FollowStyle.pill(row.followStatus, lang) { Pill(text: pill.0, tone: pill.1) }
            }
            HStack(spacing: 12) {
                if let date = row.date, !date.isEmpty { Label(DateText.medium(DateText.riyadhDay(fromISO: date), lang.language), systemImage: "calendar") }
                if let time = row.arrivalTime, !time.isEmpty { Label(lang.t("الوصول ", "Arrived ") + time, systemImage: "clock") }
                if let time = row.exitTime, !time.isEmpty { Label(lang.t("الخروج ", "Left ") + time, systemImage: "figure.walk.departure") }
            }
            .font(.footnote)
            .foregroundColor(.secondary)
        }
        .card()
    }
}

// MARK: Leave

/// The leave requests of the chosen child, and the button that opens the new-request form.
struct LeaveSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentStore
    let child: Child
    @Binding var showForm: Bool
    @State private var toCancel: LeaveRequest?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                showForm = true
            } label: {
                Label(lang.t("طلب استئذان جديد", "New leave request"), systemImage: "calendar.badge.plus")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .amber))
            let rows = (store.leaves?.requests ?? []).filter { $0.studentId == child.id && ($0.schoolId == nil || $0.schoolId == child.schoolId) }
            if store.leaves == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else if rows.isEmpty {
                EmptyState(
                    icon: "calendar.badge.clock",
                    title: lang.t("لا توجد طلبات استئذان", "No leave requests"),
                    message: lang.t("اطلب استئذانًا قبل يوم الغياب، وسيصلك رد المدرسة هنا.", "Ask for leave before the day; the school's answer appears here.")
                )
            } else {
                ForEach(rows) { request in row(request) }
            }
        }
        .confirmationDialog(lang.t("إلغاء طلب الاستئذان؟", "Cancel this leave request?"), isPresented: Binding(get: { toCancel != nil }, set: { if !$0 { toCancel = nil } }), titleVisibility: .visible) {
            Button(lang.t("إلغاء الطلب", "Cancel the request"), role: .destructive) {
                if let request = toCancel { Task { await store.cancel(request) } }
                toCancel = nil
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) { toCancel = nil }
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showForm }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func row(_ request: LeaveRequest) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(DateText.long(request.date, lang.language) + (request.time.map { $0.isEmpty ? "" : " · " + $0 } ?? ""), systemImage: "calendar").font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: LeaveStyle.label(request.status, lang), tone: LeaveStyle.tone(request.status), icon: LeaveStyle.icon(request.status))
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
