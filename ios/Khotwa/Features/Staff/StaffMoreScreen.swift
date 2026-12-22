import SwiftUI

/// «المزيد»: the Student Affairs agent's other work (leave requests, reports, admissions, group registration, trip consents, notices to parents, his inbox, and the rest as it arrives) and the account.
struct StaffMoreScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    let note: String
    @ObservedObject var staff: StaffStore
    @ObservedObject var leave: LeaveReviewStore
    @ObservedObject var notices: NoticeStore
    @ObservedObject var inbox: InboxStore
    @ObservedObject var movements: MovementsStore
    @ObservedObject var reports: ReportStore
    @ObservedObject var trips: TripStore
    @ObservedObject var comms: CommunicationStore
    @ObservedObject var accounts: AccountsStore
    @ObservedObject var papers: PapersStore
    @ObservedObject var work: WorkStore
    @ObservedObject var cards: CardsStore
    @ObservedObject var parentMessages: ParentMessagesStore
    @ObservedObject var visitors: VisitorsStore
    @ObservedObject var desk: DeskStore

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        LeaveReviewScreen(store: leave)
                    } label: {
                        row(lang.t("طلبات الاستئذان", "Leave requests"), icon: "door.left.hand.open", tone: .amber, badge: leave.pending)
                    }
                    NavigationLink {
                        AttendanceReportScreen(store: reports, school: account.school)
                    } label: {
                        row(lang.t("تقارير الحضور والغياب", "Attendance and absence reports"), icon: "chart.bar.xaxis", tone: .blue, badge: 0)
                    }
                    NavigationLink {
                        MovementsScreen(store: movements, staff: staff, school: account.school, responsible: staff.deputyName.isEmpty ? account.name : staff.deputyName)
                    } label: {
                        row(lang.t("القبول والنقل", "Admissions and transfers"), icon: "person.crop.circle.badge.plus", tone: .green, badge: 0)
                    }
                    NavigationLink {
                        BatchCasesScreen(staff: staff)
                    } label: {
                        row(lang.t("التسجيل الجماعي", "Group case entry"), icon: "person.3.fill", tone: .amber, badge: 0)
                    }
                    NavigationLink {
                        TripsScreen(store: trips, staff: staff)
                    } label: {
                        row(lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"), icon: "bus.fill", tone: .teal, badge: 0)
                    }
                    NavigationLink {
                        StaffBusScreen()
                    } label: {
                        row(lang.t("النقل المدرسي", "School bus"), icon: "bus", tone: .amber, badge: 0)
                    }
                    NavigationLink {
                        PapersScreen(store: papers, staff: staff)
                    } label: {
                        row(lang.t("أوراق عدم التفاعل", "Non-interaction papers"), icon: "doc.text.fill", tone: .amber, badge: 0)
                    }
                    NavigationLink {
                        TasksScreen(store: work, staff: staff)
                    } label: {
                        row(lang.t("مواعيد المتابعة", "Follow-up appointments"), icon: "calendar.badge.clock", tone: .blue, badge: 0)
                    }
                    NavigationLink {
                        EvidenceScreen(store: work, staff: staff)
                    } label: {
                        row(lang.t("ملف الشواهد", "Evidence file"), icon: "tray.full.fill", tone: .teal, badge: 0)
                    }
                    NavigationLink {
                        ParentMessagesScreen(store: parentMessages, staff: staff)
                    } label: {
                        row(lang.t("رسائل أولياء الأمور", "Parents' messages"), icon: "envelope.fill", tone: .green, badge: parentMessages.waiting)
                    }
                    NavigationLink {
                        DeskScreen(staff: staff, desk: desk, parentMessages: parentMessages, recorder: account.name)
                    } label: {
                        row(lang.t("وش عندي اليوم؟", "What is on my desk?"), icon: "sparkles", tone: .green, badge: 0)
                    }
                    NavigationLink {
                        HarvestScreen(staff: staff, desk: desk, recorder: account.name)
                    } label: {
                        row(lang.t("حصاد اليوم والأسبوع", "Today's and this week's harvest"), icon: "rosette", tone: .amber, badge: 0)
                    }
                    NavigationLink {
                        VisitorsScreen(store: visitors, staff: staff)
                    } label: {
                        row(lang.t("زوار المدرسة", "School visitors"), icon: "person.2.fill", tone: .amber, badge: visitors.waiting)
                    }
                    NavigationLink {
                        CaseRankingScreen(staff: staff)
                    } label: {
                        row(lang.t("ترتيب الطلاب حسب الحالة", "Students by kind of case"), icon: "list.number", tone: .violet, badge: 0)
                    }
                    NavigationLink {
                        FileCardsScreen(store: cards, staff: staff)
                    } label: {
                        row(lang.t("ملصقات ملفات الطلاب", "Student file stickers"), icon: "rectangle.grid.2x2.fill", tone: .violet, badge: 0)
                    }
                    NavigationLink {
                        BarcodeCardsScreen(staff: staff)
                    } label: {
                        row(lang.t("بطاقات باركود الطلاب", "Student barcode cards"), icon: "barcode", tone: .slate, badge: 0)
                    }
                    NavigationLink {
                        StaffComplaintsScreen(store: comms)
                    } label: {
                        row(lang.t("الشكاوى", "Complaints"), icon: "exclamationmark.bubble.fill", tone: .red, badge: comms.waitingComplaints)
                    }
                    NavigationLink {
                        StaffAbsenceNoticesScreen(store: comms)
                    } label: {
                        row(lang.t("إبلاغات الغياب", "Absence notices"), icon: "calendar.badge.exclamationmark", tone: .blue, badge: comms.unseenNotices)
                    }
                    NavigationLink {
                        StaffFamilyNotesScreen(store: comms)
                    } label: {
                        row(lang.t("ملاحظات الأسر", "Family notes"), icon: "heart.text.square.fill", tone: .violet, badge: comms.unseenNotes)
                    }
                    NavigationLink {
                        NoticesScreen(staff: staff, store: notices)
                    } label: {
                        row(lang.t("إشعار لأولياء الأمور", "Notify parents"), icon: "bell.badge.fill", tone: .teal, badge: 0)
                    }
                    NavigationLink {
                        GroupMessageScreen(staff: staff)
                    } label: {
                        row(lang.t("رسالة جماعية", "Group message"), icon: "text.bubble.fill", tone: .violet, badge: 0)
                    }
                    NavigationLink {
                        InboxScreen(store: inbox, embedded: true)
                    } label: {
                        row(lang.t("الرسائل", "Messages"), icon: "tray.fill", tone: .blue, badge: inbox.unread)
                    }
                } header: {
                    Text(lang.t("الخدمات", "Services"))
                }
                Section {
                    NavigationLink {
                        ParentAccountsScreen(store: accounts, staff: staff)
                    } label: {
                        row(lang.t("حسابات أولياء الأمور", "Parents' accounts"), icon: "person.badge.key.fill", tone: .green, badge: 0)
                    }
                    NavigationLink {
                        AbsenceOfficersScreen(store: accounts)
                    } label: {
                        row(lang.t("مسؤولو الغياب", "Absence officers"), icon: "checklist", tone: .red, badge: 0)
                    }
                } header: {
                    Text(lang.t("الحسابات", "Accounts"))
                }
                Section {
                    NavigationLink {
                        AccountView(account: account, note: note, embedded: true)
                    } label: {
                        row(lang.t("حسابي", "My account"), icon: "person.crop.circle", tone: .slate, badge: 0)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(lang.t("المزيد", "More"))
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in
                StudentDetailView(store: staff, studentID: id, recorder: account.name)
            }
        }
    }

    private func row(_ title: String, icon: String, tone: Tone, badge: Int) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.body.weight(.semibold))
                .foregroundColor(tone.ink)
                .frame(width: 34, height: 34)
                .background(tone.soft)
                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
            Text(title)
            Spacer()
            if badge > 0 {
                Text(String(badge))
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2)
                    .background(Tone.red.ink)
                    .clipShape(Capsule())
            }
        }
    }
}
