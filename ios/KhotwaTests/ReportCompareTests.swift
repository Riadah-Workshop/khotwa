import XCTest
@testable import Khotwa

/// The expected values here were produced by running the website's own lib/attendance-stats.ts on the same input.
@MainActor
final class ReportCompareTests: XCTestCase {
    private func counts(_ present: Int, _ late: Int, _ absent: Int) -> ReportCounts {
        ReportCounts(present: present, late: late, absent: absent)
    }

    private func place(_ grade: String, _ classroom: String, _ students: Int, _ present: Int, _ late: Int, _ absent: Int) -> ReportClass {
        ReportClass(grade: grade, classroom: classroom, students: students, present: present, late: late, absent: absent)
    }

    private func iso(_ text: String) -> String { "\u{2066}" + text + "\u{2069}" }

    // MARK: One against another

    func testAWorseAndABetterPeriod() {
        let worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        XCTAssertEqual(worse.attendancePoints, -4)
        XCTAssertEqual(worse.absencePoints, 4)
        XCTAssertEqual(worse.latePoints, 1)
        XCTAssertEqual(worse.absentDays, 8)
        XCTAssertEqual(worse.direction, .worse)
        XCTAssertEqual([worse.before.attendanceRate, worse.before.absenceRate, worse.before.lateRate], [95, 5, 5])
        XCTAssertEqual([worse.after.attendanceRate, worse.after.absenceRate, worse.after.lateRate], [91, 9, 6])
        XCTAssertEqual(worse.before.recorded, 200)

        let better = ReportLogic.compare(counts(170, 12, 18), counts(180, 10, 10))
        XCTAssertEqual([better.attendancePoints, better.absencePoints, better.latePoints], [4, -4, -1])
        XCTAssertEqual(better.absentDays, -8)
        XCTAssertEqual(better.direction, .better)
    }

    func testAChangeOfExactlyATenthCounts() {
        let up = ReportLogic.compare(counts(900, 50, 50), counts(890, 59, 51))
        XCTAssertEqual([up.attendancePoints, up.absencePoints, up.latePoints], [-0.1, 0.1, 0.9])
        XCTAssertEqual(up.direction, .worse, "a tenth of a point is already worse")
        XCTAssertEqual(up.after.attendanceRate, 94.9)
        XCTAssertEqual(up.after.lateRate, 5.9)

        let down = ReportLogic.compare(counts(890, 59, 51), counts(900, 50, 50))
        XCTAssertEqual([down.attendancePoints, down.absencePoints, down.latePoints], [0.1, -0.1, -0.9])
        XCTAssertEqual(down.direction, .better)
    }

    func testNoChangeAndLessThanATenthIsSteady() {
        let same = ReportLogic.compare(counts(900, 50, 50), counts(900, 50, 50))
        XCTAssertEqual([same.attendancePoints, same.absencePoints, same.latePoints], [0, 0, 0])
        XCTAssertEqual(same.absentDays, 0)
        XCTAssertEqual(same.direction, .same)

        let near = ReportLogic.compare(counts(9000, 500, 500), counts(8990, 509, 501))
        XCTAssertEqual([near.attendancePoints, near.absencePoints, near.latePoints], [0, 0, 0.1])
        XCTAssertEqual(near.absentDays, 1)
        XCTAssertEqual(near.direction, .same)
    }

    func testNothingRecordedInOnePeriodIsNothingToCompare() {
        let first = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        XCTAssertNil(first.attendancePoints)
        XCTAssertNil(first.absencePoints)
        XCTAssertNil(first.latePoints)
        XCTAssertEqual(first.absentDays, 0)
        XCTAssertEqual(first.direction, .unknown)
        XCTAssertNil(first.before.attendanceRate)
        XCTAssertEqual(first.after.attendanceRate, 100)

        let second = ReportLogic.compare(counts(10, 0, 0), counts(0, 0, 0))
        XCTAssertEqual(second.direction, .unknown)
        XCTAssertNil(second.after.absenceRate)
    }

    func testPointsBelowZeroAreRoundedLikeTheWebsite() {
        let better = ReportLogic.compare(counts(80, 13, 7), counts(88, 7, 5))
        XCTAssertEqual([better.attendancePoints, better.absencePoints, better.latePoints], [2, -2, -6])
        XCTAssertEqual(better.absentDays, -2)
        XCTAssertEqual(better.before.lateRate, 13)

        let half = ReportLogic.compare(counts(950, 0, 50), counts(955, 0, 45))
        XCTAssertEqual([half.attendancePoints, half.absencePoints, half.latePoints], [0.5, -0.5, 0])
        XCTAssertEqual(half.direction, .better)
    }

    // MARK: Classes in two periods

    func testClassesRecordedInBothPeriodsWorstFirst() {
        let before: [ReportClass] = [
            place("الصف الأول", "أ", 30, 100, 5, 5), place("الصف الأول", "ب", 28, 90, 5, 5), place("الصف الثاني", "ب", 30, 80, 10, 10),
            place("الصف الثالث", "أ", 5, 0, 0, 0), place("الصف الثاني", "أ", 30, 50, 0, 50), place("الصف الثالث", "ب", 20, 100, 0, 0),
            place("الصف الرابع", "أ", 20, 0, 0, 0),
        ]
        let after: [ReportClass] = [
            place("الصف الثاني", "ب", 30, 85, 10, 5), place("الصف الأول", "أ", 30, 90, 5, 15), place("الصف الأول", "ب", 28, 90, 5, 5),
            place("الصف الثالث", "أ", 5, 10, 0, 0), place("الصف الأول", "ج", 20, 10, 0, 0), place("الصف الثاني", "أ", 30, 50, 0, 50),
            place("الصف الثالث", "ب", 20, 95, 0, 5), place("الصف الرابع", "أ", 20, 0, 0, 0),
        ]
        let rows = ReportLogic.compareClasses(before: before, after: after)
        let names: [String] = rows.map { $0.grade + " " + $0.classroom }
        XCTAssertEqual(names, ["الصف الأول أ", "الصف الثالث ب", "الصف الأول ب", "الصف الثاني أ", "الصف الثاني ب", "الصف الثالث أ", "الصف الرابع أ"])
        XCTAssertEqual(rows.map { $0.delta.absencePoints }, [9.1, 5, 0, 0, -5, nil, nil])
        XCTAssertEqual(rows.map { $0.delta.direction }, [.worse, .worse, .same, .same, .better, .unknown, .unknown])
        XCTAssertEqual(rows[0].delta.before.absenceRate, 4.5)
        XCTAssertEqual(rows[0].delta.after.absenceRate, 13.6)
        XCTAssertNil(rows[5].delta.before.absenceRate)
        XCTAssertEqual(rows[5].delta.after.absenceRate, 0)
        XCTAssertNil(rows[6].delta.after.absenceRate)
        XCTAssertFalse(names.contains("الصف الأول ج"), "a class recorded in only one period is left out")
    }

    // MARK: The period to compare with

    func testThePeriodBefore() {
        XCTAssertEqual(ReportLogic.previousOptions(PeriodPick(kind: .week, offset: -2))?.offset, -3)
        XCTAssertEqual(ReportLogic.previousOptions(PeriodPick(kind: .month))?.offset, -1)
        XCTAssertEqual(ReportLogic.previousOptions(PeriodPick(kind: .term, term: 3))?.term, 2)
        XCTAssertNil(ReportLogic.previousOptions(PeriodPick(kind: .term, term: 1)))
        XCTAssertNil(ReportLogic.previousOptions(PeriodPick(kind: .year)))
        XCTAssertNil(ReportLogic.previousOptions(PeriodPick(kind: .custom, from: "2026-12-01", to: "2026-12-05")))
    }

    func testTheDefaultPeriodToCompareWith() {
        let month = ReportLogic.defaultOtherPick(PeriodPick(kind: .month), today: "2026-12-11")
        XCTAssertEqual(month.kind, .month)
        XCTAssertEqual(month.offset, -1)

        let year = ReportLogic.defaultOtherPick(PeriodPick(kind: .year), today: "2026-12-11")
        XCTAssertEqual(year.kind, .custom, "a school year has nothing before it: two dates instead")
        XCTAssertEqual([year.from, year.to], ["2026-12-01", "2026-12-11"])

        let kept = ReportLogic.defaultOtherPick(PeriodPick(kind: .term, term: 1, from: "2026-10-01", to: "2026-10-31"), today: "2026-12-11")
        XCTAssertEqual(kept.kind, .custom)
        XCTAssertEqual([kept.from, kept.to], ["2026-10-01", "2026-10-31"], "dates already chosen are kept")
    }

    // MARK: What the person reads

    func testTheChipBesideAComparison() {
        let worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        XCTAssertEqual(ReportLogic.deltaChip(worse, arabic: true), "▲ تراجع " + iso("+4"))
        XCTAssertEqual(ReportLogic.deltaChip(worse, arabic: false), "▲ Worse " + iso("+4"))
        let better = ReportLogic.compare(counts(170, 12, 18), counts(180, 10, 10))
        XCTAssertEqual(ReportLogic.deltaChip(better, arabic: true), "▼ تحسّن " + iso("-4"))
        XCTAssertEqual(ReportLogic.deltaChip(better, arabic: false), "▼ Better " + iso("-4"))
        let same = ReportLogic.compare(counts(900, 50, 50), counts(900, 50, 50))
        XCTAssertEqual(ReportLogic.deltaChip(same, arabic: true), "＝ مستقر " + iso("0"))
        XCTAssertEqual(ReportLogic.deltaChip(same, arabic: false), "＝ Steady " + iso("0"))
        let nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        XCTAssertEqual(ReportLogic.deltaChip(nothing, arabic: true), "— لا توجد بيانات للمقارنة")
        XCTAssertEqual(ReportLogic.deltaChip(nothing, arabic: false), "— Nothing to compare")
    }

    func testTheSentenceUnderAPeriodComparison() {
        let worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        XCTAssertEqual(ReportLogic.periodsSentence(worse, arabic: true), "نسبة الغياب من " + iso("5%") + " إلى " + iso("9%") + "، وأيام الغياب من 10 إلى 18.")
        XCTAssertEqual(ReportLogic.periodsSentence(worse, arabic: false), "Absence went from 5% to 9%, and days of absence from 10 to 18.")
        let nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        XCTAssertEqual(ReportLogic.periodsSentence(nothing, arabic: true), "لا توجد بيانات كافية في إحدى الفترتين.")
        XCTAssertEqual(ReportLogic.periodsSentence(nothing, arabic: false), "One of the two periods has no records.")
    }

    func testTheSentenceUnderAStudentAgainstHimself() {
        let delta = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        XCTAssertEqual(ReportLogic.studentSentence(delta, arabic: true), "أيام الغياب: 10 ثم 18. أيام التأخر: 10 ثم 12.")
        XCTAssertEqual(ReportLogic.studentSentence(delta, arabic: false), "Days absent: 10, then 18. Days late: 10, then 12.")
        let nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        XCTAssertEqual(ReportLogic.studentSentence(nothing, arabic: true), "لا يوجد رصد لهذا الطالب في إحدى الفترتين.")
        XCTAssertEqual(ReportLogic.studentSentence(nothing, arabic: false), "This student has no records in one of the two periods.")
    }

    func testTheThreeMeasuresOfAChart() {
        let delta = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        let groups = ReportLogic.measureGroups([delta.before, delta.after])
        XCTAssertEqual(groups.map { $0.label.en }, ["Attendance", "Absence", "Late"])
        XCTAssertEqual(groups.map { $0.label.ar }, ["الحضور", "الغياب", "التأخر"])
        XCTAssertEqual(groups[0].values, [95, 91])
        XCTAssertEqual(groups[1].values, [5, 9])
        XCTAssertEqual(groups[2].values, [5, 6])
        let none = ReportLogic.measureGroups([ReportLogic.totals(counts(0, 0, 0))])
        XCTAssertEqual(none[1].values, [nil], "nothing recorded is a gap, never a zero")
    }

    func testTheNamesOfTwoPeriods() {
        let before = ReportPeriod(kind: .month, from: "2026-11-01", to: "2026-11-30", label: ReportText(ar: "نوفمبر 2026", en: "November 2026"))
        let now = ReportPeriod(kind: .month, from: "2026-12-01", to: "2026-12-11", label: ReportText(ar: "ديسمبر 2026", en: "December 2026"))
        XCTAssertEqual(ReportLogic.periodSeriesNames(before: before, now: now, arabic: true), ["السابقة: نوفمبر 2026", "الحالية: ديسمبر 2026"])
        XCTAssertEqual(ReportLogic.periodSeriesNames(before: before, now: now, arabic: false), ["Before: November 2026", "Now: December 2026"])
        XCTAssertEqual(ReportLogic.periodSeriesNames(before: before, now: nil, arabic: false), ["Before: November 2026", "Now: "])
    }

    func testAtMostFourClassesAreCompared() {
        XCTAssertEqual(ReportLogic.comparedClassesMax, 4)
        XCTAssertEqual(ReportSeriesPalette.colors.count, 4)
    }

    // MARK: The school calendar

    private let year = ReportTerm(from: "2026-08-01", to: "2027-07-31")
    private let goodTerms = [ReportTerm(from: "2026-08-01", to: "2026-11-15"), ReportTerm(from: "2026-11-16", to: "2027-03-01"), ReportTerm(from: "2027-03-02", to: "2027-07-31")]

    private func problem(_ year: ReportTerm, _ terms: [ReportTerm]) -> CalendarProblem? {
        ReportLogic.checkCalendar(ReportCalendar(year: year, terms: terms))
    }

    func testAGoodCalendarIsAccepted() {
        XCTAssertNil(problem(year, goodTerms))
        XCTAssertNil(problem(year, [ReportTerm(from: "2026-08-01", to: "2027-07-31")]), "one term is enough")
        XCTAssertNil(problem(year, [ReportTerm(from: "2026-08-01", to: "2026-11-15"), ReportTerm(from: "2026-11-16", to: "2027-03-01")]), "terms that follow each other day by day")
        XCTAssertNil(problem(ReportTerm(from: "2026-01-01", to: "2027-02-04"), [ReportTerm(from: "2026-02-01", to: "2026-03-01")]), "exactly 400 days")
    }

    func testTheNumberOfTermsAndTheShapeOfTheDays() {
        XCTAssertEqual(problem(year, []), .shape)
        let months = [8, 9, 10, 11, 12]
        let terms: [ReportTerm] = months.map { ReportTerm(from: String(format: "2026-%02d-01", $0), to: String(format: "2026-%02d-20", $0)) }
        XCTAssertNil(problem(year, Array(terms.prefix(4))), "four terms")
        XCTAssertEqual(problem(year, terms), .shape, "five terms")
        XCTAssertEqual(problem(ReportTerm(from: "2026-02-30", to: "2027-07-31"), goodTerms), .shape, "a day that does not exist")
        XCTAssertEqual(problem(ReportTerm(from: "2027-07-31", to: "2026-08-01"), []), .shape, "the shape is checked before the dates")
    }

    func testTheDatesTheLengthAndTheTermsInsideTheYear() {
        XCTAssertEqual(problem(ReportTerm(from: "2027-07-31", to: "2026-08-01"), goodTerms), .dates)
        XCTAssertEqual(problem(year, [ReportTerm(from: "2026-11-15", to: "2026-08-01")]), .dates)
        XCTAssertEqual(problem(ReportTerm(from: "2026-01-01", to: "2027-03-01"), [ReportTerm(from: "2026-02-01", to: "2026-03-01")]), .long)
        XCTAssertEqual(problem(year, [ReportTerm(from: "2026-07-31", to: "2026-11-15")]), .outside)
        XCTAssertEqual(problem(year, [ReportTerm(from: "2026-08-01", to: "2027-08-01")]), .outside)
    }

    func testTermsThatOverlapOrRunBackwards() {
        XCTAssertEqual(problem(year, [ReportTerm(from: "2026-08-01", to: "2026-11-15"), ReportTerm(from: "2026-11-15", to: "2027-03-01")]), .order, "the second begins the day the first ends")
        XCTAssertEqual(problem(year, [ReportTerm(from: "2026-11-16", to: "2027-03-01"), ReportTerm(from: "2026-08-01", to: "2026-11-15")]), .order)
    }

    func testEveryProblemHasAWordingInBothLanguages() {
        var seen = Set<String>()
        for item in [CalendarProblem.shape, .dates, .long, .outside, .order] {
            let arabic = ReportLogic.calendarProblemText(item, arabic: true)
            let english = ReportLogic.calendarProblemText(item, arabic: false)
            XCTAssertFalse(arabic.isEmpty)
            XCTAssertFalse(english.isEmpty)
            seen.insert(arabic)
        }
        XCTAssertEqual(seen.count, 5, "each reason reads differently")
        XCTAssertEqual(ReportLogic.calendarProblemText(.shape, arabic: true), "التقويم الدراسي غير صحيح", "the route's own words for a calendar that is not right")
        XCTAssertNotEqual(ReportLogic.approximateCalendarText(stale: true, arabic: true), ReportLogic.approximateCalendarText(stale: false, arabic: true))
        XCTAssertNotEqual(ReportLogic.approximateCalendarText(stale: true, arabic: false), ReportLogic.approximateCalendarText(stale: false, arabic: false))
    }

    func testTheDraftOfACalendarKeepsEverythingUntilItIsEdited() {
        let calendar = ReportCalendar(year: year, terms: goodTerms)
        var draft = CalendarDraft(calendar)
        XCTAssertEqual(draft.calendar, calendar)
        draft.terms[1].from = "2026-11-20"
        XCTAssertNotEqual(draft.calendar, calendar)
        XCTAssertEqual(draft.calendar.terms[1], ReportTerm(from: "2026-11-20", to: "2027-03-01"))
        XCTAssertEqual(draft.calendar.terms.count, 3, "the number of terms stays")
        XCTAssertEqual(draft.calendar.year, year)
    }

    func testWhatTheRouteAnswersAfterASave() throws {
        let json = #"{"ok":true,"calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2027-07-31"}]},"custom":true,"stale":false}"#
        let saved = try JSONDecoder().decode(ReportCalendarSaved.self, from: Data(json.utf8))
        XCTAssertTrue(saved.ok)
        XCTAssertTrue(saved.custom)
        XCTAssertFalse(saved.stale)
        XCTAssertEqual(saved.calendar.terms.count, 1)
    }

    // MARK: The Excel files

    private func decode(_ json: String) throws -> ReportData {
        try JSONDecoder().decode(ReportData.self, from: Data(json.utf8))
    }

    func testTheClassesAndStudentsSheetsOfADetailedReport() throws {
        let report = try decode(Fixtures.reportDetail)
        let arabic = ReportExport.sheets(report, arabic: true)
        XCTAssertEqual(arabic.map { $0.name }, ["الفصول", "الطلاب"])
        XCTAssertEqual(arabic[0].rows, [
            ["الصف", "الفصل", "الطلاب", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"],
            ["الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"],
            ["الصف الأول", "أ", "30", "100", "5", "5", "95.5", "4.5"],
        ])
        XCTAssertEqual(arabic[1].rows, [
            ["الاسم", "الصف", "الفصل", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"],
            ["سارة أحمد", "الصف الأول", "أ", "8", "1", "3", "75", "25"],
            ["منى خالد", "الصف الأول", "ب", "10", "0", "0", "100", "0"],
        ])
        let english = ReportExport.sheets(report, arabic: false)
        XCTAssertEqual(english.map { $0.name }, ["Classes", "Students"])
        XCTAssertEqual(english[0].rows[0], ["Grade", "Class", "Students", "Present", "Late", "Absent", "Attendance %", "Absence %"])
        XCTAssertEqual(english[1].rows[0], ["Name", "Grade", "Class", "Present", "Late", "Absent", "Attendance %", "Absence %"])
        XCTAssertEqual(english[0].rows.dropFirst(), arabic[0].rows.dropFirst(), "only the headings change with the language")
    }

    func testABriefReportHasOnlyTheClassesSheet() throws {
        let report = try decode(Fixtures.reportBrief)
        let sheets = ReportExport.sheets(report, arabic: true)
        XCTAssertEqual(sheets.count, 1)
        XCTAssertEqual(sheets[0].rows[1], ["الصف الأول", "أ", "30", "90", "5", "5", "95", "5"])
    }

    func testAClassWithNothingRecordedHasEmptyRates() throws {
        let json = #"{"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"brief","days":[],"classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":0,"late":0,"absent":0}],"bands":[]}"#
        let sheets = ReportExport.sheets(try decode(json), arabic: false)
        XCTAssertEqual(sheets[0].rows[1], ["الصف الأول", "أ", "30", "0", "0", "0", "", ""])
    }

    func testTheNamesOfTheFiles() throws {
        let detail = try decode(Fixtures.reportDetail)
        XCTAssertEqual(ReportExport.fileName(detail.range, mode: detail.mode, students: false), "attendance-detail-2026-12-01_2026-12-11-classes.xlsx")
        XCTAssertEqual(ReportExport.fileName(detail.range, mode: detail.mode, students: true), "attendance-detail-2026-12-01_2026-12-11-students.xlsx")
        XCTAssertEqual(ReportExport.fileName(detail.range, mode: "brief", students: false), "attendance-summary-2026-12-01_2026-12-11-classes.xlsx")
    }
}
