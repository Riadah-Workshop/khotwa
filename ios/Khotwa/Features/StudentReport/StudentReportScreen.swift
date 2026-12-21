import SwiftUI

/// The part every student report screen shares: the period bar, the report (or why there is none), and the PDF to print or share.
/// `load` asks the server for the chosen period; the screen asks again whenever the period or the student changes.
struct StudentReportBody: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StudentReportStore
    @Binding var pick: PeriodPick
    let load: () async -> Void
    @State private var pdf: URL?
    @State private var making = false
    @State private var madeCount = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            StudentReportPeriodBar(pick: $pick, today: store.today, calendar: store.calendar)
                .card()
            if let note = calendarNote {
                Text(note).font(.footnote).foregroundColor(.secondary)
            }
            if let message = store.loadError, !store.loading {
                LoadFailure(message: message) { Task { await load() } }
            } else if store.cards.isEmpty {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
            } else {
                exportRow
                if store.cards.count == 1, let card = store.card {
                    StudentReportView(card: card)
                        .opacity(store.loading ? 0.5 : 1)
                } else {
                    classList
                }
            }
        }
        .onChange(of: store.cards) { _ in pdf = nil }
    }

    /// The school year and the terms come from the school's own calendar when it saved one; until then they are the website's approximate dates.
    private var calendarNote: String? {
        guard store.calendar != nil, !store.custom, pick.kind == .year || pick.kind == .term else { return nil }
        return lang.t("تواريخ العام والفصول تقريبية حتى تحفظ المدرسة تقويمها من تقارير الحضور.", "The year and terms use approximate dates until the school saves its own calendar in the attendance reports.")
    }

    private var exportRow: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let url = pdf {
                ShareLink(item: url) {
                    Label(lang.t("طباعة / حفظ PDF", "Print / Save PDF"), systemImage: "printer.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                Button(lang.t("تحديث الملف", "Prepare again")) { Task { await prepare() } }
                    .buttonStyle(SoftButtonStyle(tone: .slate))
                    .disabled(making)
            } else if making {
                HStack(spacing: 10) {
                    ProgressView()
                    if store.cards.count > 1 {
                        Text(String(madeCount) + " / " + String(store.cards.count)).monospacedDigit().font(.subheadline)
                    }
                }
                .frame(maxWidth: .infinity)
            } else {
                Button { Task { await prepare() } } label: {
                    Label(store.cards.count > 1 ? lang.t("تجهيز تقارير الفصل للطباعة", "Prepare the class reports for printing") : lang.t("تجهيز التقرير للطباعة", "Prepare the report for printing"), systemImage: "doc.richtext")
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(store.loading)
            }
        }
    }

    private func prepare() async {
        let cards: [StudentReportCard] = store.cards
        making = true
        madeCount = 0
        pdf = await StudentReportPDF.make(cards, lang) { done in madeCount = done }
        making = false
    }

    /// The reports of a class: the first line of each, to open one (the PDF holds them all).
    private var classList: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("طلاب الفصل", "Students of the class"), detail: String(store.cards.count))
            ForEach(Array(store.cards.enumerated()), id: \.offset) { _, card in
                NavigationLink {
                    ScrollView {
                        StudentReportView(card: card).padding(18)
                    }
                    .background(Brand.page.ignoresSafeArea())
                    .navigationTitle(card.student.name)
                    .navigationBarTitleDisplayMode(.inline)
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(card.student.name).font(.subheadline.weight(.semibold)).foregroundColor(.primary)
                            Text(StudentReportWords.text(card.summary.text, lang)).font(.caption).foregroundColor(.secondary).lineLimit(2)
                        }
                        Spacer()
                        Pill(text: StudentReportWords.percent(card.indicators.attendancePct), tone: StudentReportWords.levelTone(card.summary.level))
                        Image(systemName: "chevron.forward").font(.caption).foregroundColor(.secondary)
                    }
                    .card()
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// «التقرير» in the parent's «المتابعة»: the report of the chosen child, for the school year or another period.
struct ChildReportSection: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let child: Child
    @StateObject private var store = StudentReportStore()
    @State private var pick: PeriodPick = StudentReportQuery.fresh

    /// What the screen shows is asked again whenever either of these changes.
    private struct Ask: Equatable {
        let child: String
        let pick: PeriodPick
    }

    var body: some View {
        StudentReportBody(store: store, pick: $pick, load: { await load() })
            .task(id: Ask(child: child.listID, pick: pick)) { await load() }
    }

    private func load() async {
        store.attach(session: session, lang: lang)
        guard StudentReportQuery.ready(pick) else { return }
        await store.loadParent(child: child, pick: pick)
    }
}

/// «تقرير الطالب» for the Student Affairs Agent: from a student's page, the report of that student for the school year or another period.
struct StaffStudentReportScreen: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let studentID: String
    let studentName: String
    @StateObject private var store = StudentReportStore()
    @State private var pick: PeriodPick = StudentReportQuery.fresh

    private struct Ask: Equatable {
        let student: String
        let pick: PeriodPick
    }

    var body: some View {
        ScrollView {
            StudentReportBody(store: store, pick: $pick, load: { await load() })
                .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("تقرير الطالب", "Student report"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task(id: Ask(student: studentID, pick: pick)) { await load() }
    }

    private func load() async {
        store.attach(session: session, lang: lang)
        guard StudentReportQuery.ready(pick) else { return }
        await store.loadStudent(id: studentID, pick: pick)
    }
}

/// The reports of one class, for printing them together (the website's «تقارير الفصل»): at most 80 students.
struct StaffClassReportScreen: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let grade: String
    let classroom: String
    @StateObject private var store = StudentReportStore()
    @State private var pick: PeriodPick = StudentReportQuery.fresh

    private struct Ask: Equatable {
        let place: String
        let pick: PeriodPick
    }

    var body: some View {
        ScrollView {
            StudentReportBody(store: store, pick: $pick, load: { await load() })
                .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(grade + " • " + classroom)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task(id: Ask(place: grade + "/" + classroom, pick: pick)) { await load() }
    }

    private func load() async {
        store.attach(session: session, lang: lang)
        guard StudentReportQuery.ready(pick) else { return }
        await store.loadClass(grade: grade, classroom: classroom, pick: pick)
    }
}
