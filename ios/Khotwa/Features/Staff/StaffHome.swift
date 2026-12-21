import SwiftUI

/// The Student Affairs Agent's app: «اليوم» (today's attendance), «الحالات» (cases), «الطلاب» (find a student), the account.
struct StaffHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = StaffStore()
    @StateObject private var leave = LeaveReviewStore()
    @StateObject private var notices = NoticeStore()
    @StateObject private var inbox = InboxStore()
    @StateObject private var movements = MovementsStore()
    @StateObject private var reports = ReportStore()
    @StateObject private var trips = TripStore()
    @StateObject private var comms = CommunicationStore()
    @StateObject private var accounts = AccountsStore()
    @StateObject private var papers = PapersStore()
    @StateObject private var work = WorkStore()
    @StateObject private var cards = CardsStore()
    @StateObject private var parentMessages = ParentMessagesStore()
    @StateObject private var visitors = VisitorsStore()
    @StateObject private var desk = DeskStore()

    private var accountNote: String {
        lang.t(
            "تسجيل الحالات والحصر ومتابعة الغياب المتكرر والاستئذان وإشعار أولياء الأمور من التطبيق. القبول والنقل وتقارير الحضور والغياب والتسجيل الجماعي وموافقات الرحلات ضمن «المزيد». ورسائل أولياء الأمور والزوار ومواعيد المتابعة وملف الشواهد والأوراق والملصقات وبطاقات الباركود ضمن «المزيد» أيضًا.",
            "Record cases and attendance, follow up repeated absence, answer leave requests and notify parents from the app, and find admissions and transfers, the attendance reports, group case entry and trip consents under More. Parents' messages, visitors, follow-up appointments, the evidence file, papers, stickers and barcode cards are under More too."
        )
    }

    var body: some View {
        TabView {
            TodayScreen(store: store, account: account)
                .tabItem { Label(lang.t("اليوم", "Today"), systemImage: "sun.max.fill") }
            AttendanceHome(store: store, recorder: account.name)
                .tabItem { Label(lang.t("الحصر", "Attendance"), systemImage: "checklist") }
            CasesScreen(store: store, account: account)
                .tabItem { Label(lang.t("الحالات", "Cases"), systemImage: "doc.text.fill") }
            StudentsScreen(store: store, recorder: account.name)
                .tabItem { Label(lang.t("الطلاب", "Students"), systemImage: "magnifyingglass") }
            StaffMoreScreen(account: account, note: accountNote, staff: store, leave: leave, notices: notices, inbox: inbox, movements: movements, reports: reports, trips: trips, comms: comms, accounts: accounts, papers: papers, work: work, cards: cards, parentMessages: parentMessages, visitors: visitors, desk: desk)
                .tabItem { Label(lang.t("المزيد", "More"), systemImage: "ellipsis.circle") }
                .badge(leave.pending + inbox.unread + comms.waiting + parentMessages.waiting + visitors.waiting)
        }
        .task {
            store.attach(session: session, lang: lang)
            leave.attach(session: session, lang: lang)
            notices.attach(session: session, lang: lang)
            inbox.attach(session: session, lang: lang)
            movements.attach(session: session, lang: lang)
            reports.attach(session: session, lang: lang)
            trips.attach(session: session, lang: lang)
            comms.attach(session: session, lang: lang)
            accounts.attach(session: session, lang: lang)
            papers.attach(session: session, lang: lang)
            work.attach(session: session, lang: lang)
            cards.attach(session: session, lang: lang)
            parentMessages.attach(session: session, lang: lang)
            visitors.attach(session: session, lang: lang)
            desk.attach(session: session, lang: lang)
            await store.load()
            await leave.loadCount()
            await inbox.refreshCount()
            await comms.refreshCounts()
            await parentMessages.refreshCount()
            await visitors.refreshCount()
        }
    }
}

struct TodayScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let account: Account

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let message = store.loadError, store.data == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if store.data == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    } else {
                        content
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("اليوم", "Today"))
            .refreshable { await store.load() }
            .navigationDestination(for: String.self) { id in
                StudentDetailView(store: store, studentID: id, recorder: account.name)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        let marks = store.todayMarks()
        let absent = marks.filter { $0.status == "absent" }
        let late = marks.filter { $0.status == "late" }
        let casesToday = store.allCases.filter { DateText.riyadhDay(fromISO: $0.occurredAt ?? "") == DateText.today() }.count

        Text(DateText.long(DateText.today(), lang.language) + (account.school.isEmpty ? "" : " • " + account.school))
            .font(.subheadline)
            .foregroundColor(.secondary)

        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            StatTile(value: "\(absent.count)", label: lang.t("غائبون اليوم", "Absent today"), tone: .red, icon: "xmark.circle.fill")
            StatTile(value: "\(late.count)", label: lang.t("متأخرون اليوم", "Late today"), tone: .amber, icon: "clock.fill")
            StatTile(value: "\(StaffFigures.count(marks, "present"))", label: lang.t("حاضرون", "Present"), tone: .green, icon: "checkmark.circle.fill")
            StatTile(value: "\(casesToday)", label: lang.t("حالات اليوم", "Cases today"), tone: .blue, icon: "doc.plaintext.fill")
            StatTile(value: "\(store.followUpCount)", label: lang.t("حالات تحتاج متابعة", "Cases to follow up"), tone: .violet, icon: "doc.text.fill")
            StatTile(value: "\(store.activeStudents.count)", label: lang.t("طلاب المدرسة", "Students"), tone: .teal, icon: "person.3.fill")
        }

        if marks.isEmpty {
            EmptyState(
                icon: "tray",
                title: lang.t("لم يبدأ الحصر اليوم", "No roll has been recorded today"),
                message: lang.t("ستظهر الأسماء هنا بعد تسجيل الحضور.", "Names appear here once attendance is recorded.")
            )
        } else {
            list(title: lang.t("الغائبون", "Absent"), rows: absent, tone: .red)
            list(title: lang.t("المتأخرون", "Late"), rows: late, tone: .amber)
        }
    }

    @ViewBuilder
    private func list(title: String, rows: [StaffAttendance], tone: Tone) -> some View {
        if !rows.isEmpty {
            SectionHeader(title: title, detail: "\(rows.count)")
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { index, mark in
                    if let student = store.student(mark.studentId) {
                        NavigationLink(value: student.id) {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(student.name).font(.subheadline.weight(.semibold))
                                    Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
                                }
                                Spacer()
                                Image(systemName: lang.language.isArabic ? "chevron.left" : "chevron.right").foregroundColor(.secondary)
                            }
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if index < rows.count - 1 { Divider() }
                    }
                }
            }
            .card()
        }
    }
}

struct StudentsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let recorder: String
    @State private var query = ""
    @State private var showArchived = false
    @State private var adding: StudentDraft?

    private let limit = 100

    var body: some View {
        NavigationStack {
            Group {
                if let message = store.loadError, store.data == nil {
                    LoadFailure(message: message) { Task { await store.load() } }
                } else if store.data == nil {
                    ProgressView()
                } else {
                    results
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الطلاب", "Students"))
            .searchable(text: $query, prompt: lang.t("اسم الطالب أو الصف أو الفصل", "Student name, grade or class"))
            .navigationDestination(for: String.self) { id in
                StudentDetailView(store: store, studentID: id, recorder: recorder)
            }
            .toolbar { toolbarItems }
            .sheet(item: $adding) { draft in
                StudentFormSheet(store: store, start: draft)
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbarItems: some ToolbarContent {
        ToolbarItem(placement: .navigationBarLeading) {
            Menu {
                Toggle(lang.t("إظهار المؤرشفين", "Show archived students"), isOn: $showArchived)
            } label: {
                Image(systemName: showArchived ? "archivebox.fill" : "archivebox")
            }
            .accessibilityLabel(lang.t("إظهار المؤرشفين", "Show archived students"))
        }
        ToolbarItem(placement: .primaryAction) {
            Button {
                adding = StudentDraft.blank
            } label: {
                Image(systemName: "person.crop.circle.badge.plus")
            }
            .accessibilityLabel(lang.t("إضافة طالب", "Add student"))
        }
    }

    private func studentRow(_ student: StaffStudent) -> some View {
        let archived: Bool = (student.active ?? 1) == 0
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(student.name).font(.body)
                Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
            if archived { Pill(text: lang.t("مؤرشف", "Archived"), tone: .slate, icon: "archivebox") }
        }
    }

    private var results: some View {
        let found = store.search(query, includeArchived: showArchived)
        return List {
            Section {
                ForEach(found.prefix(limit)) { student in
                    NavigationLink(value: student.id) {
                        studentRow(student)
                    }
                }
            } footer: {
                if found.count > limit {
                    Text(lang.t("يظهر أول \(limit) طالب. اكتب أكثر لتضييق البحث.", "Showing the first \(limit). Type more to narrow down."))
                }
            }
        }
        .listStyle(.insetGrouped)
        .overlay {
            if found.isEmpty {
                EmptyState(icon: "magnifyingglass", title: lang.t("لا توجد نتائج", "No results"))
            }
        }
    }
}

struct StudentDetailView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let studentID: String
    let recorder: String

    @State private var form: CaseFormRequest?
    @State private var notice: CaseRef?
    @State private var editing: StudentDraft?
    @State private var asking = false

    private var archived: Bool { (store.student(studentID)?.active ?? 1) == 0 }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let student = store.student(studentID) {
                    header(student)
                    attendance(student)
                    cases(student)
                    NavigationLink {
                        StaffFamilyFileView(studentId: studentID, studentName: student.name)
                    } label: {
                        HStack {
                            Label(lang.t("الأسرة وجهات الطوارئ", "Family and emergency contacts"), systemImage: "heart.text.square")
                            Spacer()
                            Image(systemName: "chevron.forward").font(.caption).foregroundColor(.secondary)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color(.secondarySystemGroupedBackground))
                        .clipShape(RoundedRectangle(cornerRadius: Brand.radius, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    reportLink(lang.t("تقرير الطالب", "Student report"), icon: "doc.text.magnifyingglass") {
                        StaffStudentReportScreen(studentID: studentID, studentName: student.name)
                    }
                    if !archived {
                        reportLink(classReportTitle(student), icon: "printer") {
                            StaffClassReportScreen(grade: student.grade, classroom: student.classroom)
                        }
                    }
                } else {
                    EmptyState(icon: "person.crop.circle.badge.questionmark", title: lang.t("الطالب غير موجود", "Student not found"))
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(store.student(studentID)?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .caseSheets(store: store, recorder: recorder, form: $form, notice: $notice)
        .toolbar { directoryMenu }
        .sheet(item: $editing) { draft in
            StudentFormSheet(store: store, start: draft)
        }
        .confirmationDialog(archiveQuestion, isPresented: $asking, titleVisibility: .visible) {
            Button(archived ? lang.t("استعادة", "Restore") : lang.t("أرشفة", "Archive"), role: archived ? nil : .destructive) { Task { await changeArchive() } }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
    }

    private func classReportTitle(_ student: StaffStudent) -> String {
        let place: String = student.grade + " • " + student.classroom
        return lang.t("تقارير الفصل: ", "Class reports: ") + place
    }

    /// A row that opens one of the student report screens.
    private func reportLink<Destination: View>(_ title: String, icon: String, @ViewBuilder destination: () -> Destination) -> some View {
        NavigationLink {
            destination()
        } label: {
            HStack {
                Label(title, systemImage: icon)
                Spacer()
                Image(systemName: "chevron.forward").font(.caption).foregroundColor(.secondary)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground))
            .clipShape(RoundedRectangle(cornerRadius: Brand.radius, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private var archiveQuestion: String {
        archived
            ? lang.t("استعادة الطالب إلى القائمة النشطة؟", "Restore this student to the active list?")
            : lang.t("أرشفة الطالب مع الاحتفاظ بكل سجلاته؟", "Archive this student and keep all their records?")
    }

    private func changeArchive() async {
        _ = await store.setArchived(studentID, archived: !archived)
    }

    @ToolbarContentBuilder
    private var directoryMenu: some ToolbarContent {
        ToolbarItem(placement: .primaryAction) {
            if let student = store.student(studentID) {
                Menu {
                    Button { editing = StudentDraft(student: student) } label: {
                        Label(lang.t("تعديل بيانات الطالب", "Edit student details"), systemImage: "pencil")
                    }
                    Button { asking = true } label: {
                        Label(archived ? lang.t("استعادة الطالب", "Restore student") : lang.t("أرشفة الطالب", "Archive student"), systemImage: archived ? "arrow.uturn.backward" : "archivebox")
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel(lang.t("إجراءات", "Actions"))
            }
        }
    }

    private func header(_ student: StaffStudent) -> some View {
        let today = store.attendanceByStudent[student.id]?.first(where: { $0.date.hasPrefix(DateText.today()) })?.status
        return VStack(alignment: .leading, spacing: 12) {
            Text(student.name).font(.title3.weight(.bold))
            Text(student.grade + " • " + student.classroom).foregroundColor(.secondary)
            if archived { Pill(text: lang.t("مؤرشف", "Archived"), tone: .slate, icon: "archivebox") }
            HStack {
                Text(lang.t("اليوم", "Today")).font(.subheadline).foregroundColor(.secondary)
                Spacer()
                if let status = today {
                    Pill(text: AttendanceStyle.label(status, lang), tone: AttendanceStyle.tone(status), icon: AttendanceStyle.icon(status))
                } else {
                    Pill(text: lang.t("لم يُسجَّل بعد", "Not recorded yet"), tone: .slate, icon: "circle.dashed")
                }
            }
            if let guardian = student.guardian, !guardian.isEmpty {
                Label(guardian, systemImage: "person.fill").font(.subheadline)
            }
            let dial = StaffFigures.dialable(student.phone)
            if !dial.isEmpty, let url = URL(string: "tel:" + dial) {
                Link(destination: url) {
                    Label(lang.t("اتصال بولي الأمر", "Call the guardian"), systemImage: "phone.fill")
                }
                .buttonStyle(SoftButtonStyle(tone: .green))
            }
            if (student.active ?? 1) != 0 {
                Button {
                    form = CaseFormRequest(draft: CaseDraft.new(studentID: student.id, schoolStart: store.schoolStart, guardian: student.guardian ?? ""))
                } label: {
                    Label(lang.t("تسجيل حالة", "Record a case"), systemImage: "plus.circle.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
            }
        }
        .card()
    }

    private func attendance(_ student: StaffStudent) -> some View {
        let rows = store.attendanceByStudent[student.id] ?? []
        return VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("الحضور", "Attendance"))
            HStack(spacing: 8) {
                tile("present", lang.t("حضور", "Present"), store.attendanceTotal(student.id, "present", rows: rows))
                tile("late", lang.t("تأخر", "Late"), store.attendanceTotal(student.id, "late", rows: rows))
                tile("absent", lang.t("غياب", "Absent"), store.attendanceTotal(student.id, "absent", rows: rows))
            }
            if !rows.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(rows.prefix(14).enumerated()), id: \.offset) { index, row in
                        HStack {
                            Text(DateText.long(row.date, lang.language)).font(.subheadline)
                            Spacer()
                            Pill(text: AttendanceStyle.label(row.status, lang), tone: AttendanceStyle.tone(row.status))
                        }
                        .padding(.vertical, 9)
                        if index < min(rows.count, 14) - 1 { Divider() }
                    }
                }
                .card()
            }
        }
    }

    private func tile(_ status: String, _ title: String, _ count: Int) -> some View {
        VStack(spacing: 2) {
            Text("\(count)").font(.title3.weight(.bold)).foregroundColor(AttendanceStyle.tone(status).ink).monospacedDigit()
            Text(title).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(AttendanceStyle.tone(status).soft)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func cases(_ student: StaffStudent) -> some View {
        let rows = store.casesByStudent[student.id] ?? []
        return VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("الحالات", "Cases"), detail: "\(rows.count)")
            if rows.isEmpty {
                EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد حالات", "No cases"))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(rows.prefix(20).enumerated()), id: \.offset) { index, row in
                        NavigationLink {
                            CaseDetailView(store: store, caseID: row.id, recorder: recorder)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(CaseKinds.typeName(row.type, lang)).font(.subheadline.weight(.semibold)).foregroundColor(.primary)
                                    Spacer()
                                    if let pill = FollowStyle.pill(row.followStatus, lang) { Pill(text: pill.0, tone: pill.1) }
                                }
                                if let date = row.occurredAt, !date.isEmpty {
                                    Text(DateText.stamp(fromISO: date, lang.language)).font(.footnote).foregroundColor(.secondary)
                                }
                                if let details = row.details, !details.isEmpty {
                                    Text(details).font(.footnote).foregroundColor(.secondary).lineLimit(3)
                                }
                            }
                            .padding(.vertical, 9)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if index < min(rows.count, 20) - 1 { Divider() }
                    }
                }
                .card()
            }
        }
    }
}
