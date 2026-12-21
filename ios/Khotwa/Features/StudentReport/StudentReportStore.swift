import Foundation

/// What a student report is asked with. The period is written in the words lib/student-report-query.ts reads (the same as app/student-report-period.ts
/// writes for the website): `kind`, then `term`, `offset`, or `from` and `to`. The period itself is the one the attendance reports use (`PeriodPick`).
enum StudentReportQuery {
    /// How far back the arrows go: two years of months, two years of weeks.
    static let monthsBack = 24
    static let weeksBack = 104

    /// The kinds, in the order the website's screen offers them.
    static let kinds: [PeriodKind] = [.year, .term, .month, .week, .custom]

    static var fresh: PeriodPick {
        var pick = PeriodPick()
        pick.kind = .year
        return pick
    }

    static func period(_ pick: PeriodPick) -> [URLQueryItem] {
        var items = [URLQueryItem(name: "kind", value: pick.kind.rawValue)]
        switch pick.kind {
        case .term:
            if pick.term > 0 { items.append(URLQueryItem(name: "term", value: String(pick.term))) }
        case .month, .week:
            if pick.offset < 0 { items.append(URLQueryItem(name: "offset", value: String(pick.offset))) }
        case .custom:
            items.append(URLQueryItem(name: "from", value: pick.from))
            items.append(URLQueryItem(name: "to", value: pick.to))
        case .year:
            break
        }
        return items
    }

    /// What can be asked now: a custom range needs both days, in order.
    static func ready(_ pick: PeriodPick) -> Bool {
        if pick.kind != .custom { return true }
        return ReportLogic.isIsoDay(pick.from) && ReportLogic.isIsoDay(pick.to) && pick.from <= pick.to
    }

    /// One step back (-1) or forward (+1) for a week or a month; never past the present one.
    static func step(_ pick: PeriodPick, by change: Int) -> PeriodPick {
        guard pick.kind == .month || pick.kind == .week else { return pick }
        let limit = pick.kind == .month ? monthsBack : weeksBack
        var next = pick
        next.offset = max(-limit, min(0, pick.offset + change))
        return next
    }

    /// The request of a parent for one of her own children.
    static func parent(schoolId: String, studentId: String, _ pick: PeriodPick) -> [URLQueryItem] {
        [URLQueryItem(name: "schoolId", value: schoolId), URLQueryItem(name: "studentId", value: studentId)] + period(pick)
    }

    /// The request of the Student Affairs Agent for one student.
    static func student(_ studentId: String, _ pick: PeriodPick) -> [URLQueryItem] {
        [URLQueryItem(name: "studentId", value: studentId)] + period(pick)
    }

    /// The request of the Student Affairs Agent for every active student of one class.
    static func classroom(grade: String, classroom: String, _ pick: PeriodPick) -> [URLQueryItem] {
        [URLQueryItem(name: "grade", value: grade), URLQueryItem(name: "classroom", value: classroom)] + period(pick)
    }
}

/// The report on a screen: one child's (a parent's, or one student's for the Agent) or a class's. A newer ask replaces an older one that is still on its
/// way (the person moved on to another month), and what is on show is never another child's.
@MainActor
final class StudentReportStore: RemoteStore {
    @Published var cards: [StudentReportCard] = []
    @Published var today = DateText.today()
    @Published var calendar: ReportCalendar?
    /// The school's own calendar (the report uses it); false while the website's approximate one is in use.
    @Published var custom = false

    private var ticket = 0
    private var shownFor = ""

    var card: StudentReportCard? { cards.first }

    func loadParent(child: Child, pick: PeriodPick) async {
        guard let schoolId = child.schoolId, !schoolId.isEmpty else {
            loadError = lang.t("تعذر تحديد مدرسة الابن.", "The child's school could not be identified.")
            return
        }
        let query = StudentReportQuery.parent(schoolId: schoolId, studentId: child.id, pick)
        await fetch(for: "parent:" + child.listID) {
            let answer = try await self.api.get(StudentReportAnswer.self, "/api/parent/report", query: query)
            return StudentReportCards(cards: [answer.card], today: answer.today, custom: answer.custom, calendar: answer.calendar)
        }
    }

    func loadStudent(id: String, pick: PeriodPick) async {
        let query = StudentReportQuery.student(id, pick)
        await fetch(for: "student:" + id) {
            try await self.api.get(StudentReportCards.self, "/api/student-report", query: query)
        }
    }

    func loadClass(grade: String, classroom: String, pick: PeriodPick) async {
        let query = StudentReportQuery.classroom(grade: grade, classroom: classroom, pick)
        await fetch(for: "class:" + grade + "/" + classroom) {
            try await self.api.get(StudentReportCards.self, "/api/student-report", query: query)
        }
    }

    private func fetch(for key: String, _ work: () async throws -> StudentReportCards) async {
        ticket += 1
        let mine = ticket
        if shownFor != key {
            cards = []
            shownFor = key
        }
        loading = true
        loadError = nil
        let answer = await run(work)
        guard mine == ticket else {
            // A newer ask is on its way: whatever this one ended in (a cancelled call reads as a lost connection) is not the person's to see.
            if loading { loadError = nil }
            return
        }
        loading = false
        if let value = answer {
            cards = value.cards
            today = value.today
            custom = value.custom
            calendar = value.calendar
        }
    }
}
