import XCTest
@testable import Khotwa

/// The expected values here were produced by running the website's own lib/attendance-stats.ts on the same input.
@MainActor
final class ReportLogicTests: XCTestCase {
    private let today = "2026-12-11"

    private let calendar = ReportCalendar(
        year: ReportTerm(from: "2026-08-01", to: "2027-07-31"),
        terms: [ReportTerm(from: "2026-08-01", to: "2026-11-15"), ReportTerm(from: "2026-11-16", to: "2027-03-01"), ReportTerm(from: "2027-03-02", to: "2027-07-31")])

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    /// A number as the notes write it: kept together with its % sign.
    private func iso(_ text: String) -> String { "\u{2066}" + text + "\u{2069}" }

    private func day(_ date: String, _ present: Int, _ late: Int, _ absent: Int) -> ReportDay {
        ReportDay(date: date, present: present, late: late, absent: absent)
    }

    private func place(_ grade: String, _ classroom: String, _ students: Int, _ present: Int, _ late: Int, _ absent: Int) -> ReportClass {
        ReportClass(grade: grade, classroom: classroom, students: students, present: present, late: late, absent: absent)
    }

    private func bands(_ perStudent: [Int]) -> [ReportBand] {
        let table: [(String, ReportText, ClosedRange<Int>)] = [
            ("0", ReportText(ar: "بلا غياب", en: "None"), 0...0), ("1-2", ReportText(ar: "1–2 يوم", en: "1–2 days"), 1...2), ("3-5", ReportText(ar: "3–5 أيام", en: "3–5 days"), 3...5),
            ("6-9", ReportText(ar: "6–9 أيام", en: "6–9 days"), 6...9), ("10+", ReportText(ar: "10 أيام فأكثر", en: "10 days or more"), 10...100000),
        ]
        return table.map { entry in ReportBand(id: entry.0, label: entry.1, count: perStudent.filter { entry.2.contains($0) }.count) }
    }

    private func sample() -> ReportData {
        ReportData(
            range: ReportRange(from: "2026-12-01", to: "2026-12-14"), mode: "detail",
            days: [
                day("2026-12-06", 90, 5, 5), day("2026-12-07", 88, 6, 6), day("2026-12-08", 80, 10, 10), day("2026-12-09", 92, 3, 5),
                day("2026-12-10", 70, 10, 20), day("2026-12-11", 0, 0, 0), day("2026-12-13", 85, 5, 10), day("2026-12-14", 95, 2, 3),
            ],
            classes: [
                place("الصف الثاني", "ب", 30, 200, 10, 30), place("الصف الأول", "أ", 30, 260, 12, 8), place("الصف الأول", "ب", 28, 150, 20, 50),
                place("الصف الثالث", "أ", 5, 10, 0, 2), place("الصف العاشر", "أ", 20, 100, 5, 5),
            ],
            bands: bands([0, 0, 0, 1, 2, 3, 5, 6, 9, 10, 12, 0]), students: nil)
    }

    // MARK: Days

    func testDayHelpersAgreeWithTheWebsite() {
        XCTAssertEqual(["2026-02-29", "2024-02-29", "2026-13-01", "2026-1-01", "x"].map { ReportLogic.isIsoDay($0) }, [false, true, false, false, false])
        XCTAssertEqual([ReportLogic.addDays("2026-12-11", -5), ReportLogic.addDays("2026-12-31", 1), ReportLogic.addDays("2026-03-01", -1)], ["2026-12-06", "2027-01-01", "2026-02-28"])
        XCTAssertEqual(["2026-12-11", "2026-12-13", "2026-12-12"].map { ReportLogic.weekdayOf($0) }, [5, 0, 6], "Sunday is 0")
        XCTAssertEqual(ReportLogic.spanDays("2026-12-01", "2026-12-31"), 31)
        XCTAssertEqual(ReportLogic.spanDays("2026-12-01", "2026-12-01"), 1)
    }

    func testRangesAreWrittenLikeTheWebsite() {
        XCTAssertEqual(ReportLogic.formatRange("2026-12-07", "2026-12-13"), ReportText(ar: "7 ديسمبر – 13 ديسمبر 2026", en: "7 December – 13 December 2026"))
        XCTAssertEqual(ReportLogic.formatRange("2026-12-20", "2027-01-05"), ReportText(ar: "20 ديسمبر 2026 – 5 يناير 2027", en: "20 December 2026 – 5 January 2027"))
        XCTAssertEqual(ReportLogic.formatRange("2026-12-07", "2026-12-07"), ReportText(ar: "7 ديسمبر 2026", en: "7 December 2026"))
        XCTAssertEqual(ReportLogic.shortDay("2026-12-07"), ReportText(ar: "7 ديسمبر", en: "7 Dec"))
    }

    // MARK: Periods

    private func resolve(_ kind: PeriodKind, offset: Int = 0, term: Int = 1, from: String = "", to: String = "") -> ReportPeriod? {
        ReportLogic.resolve(PeriodPick(kind: kind, offset: offset, term: term, from: from, to: to), today: today, calendar: calendar)
    }

    func testAWeekStartsOnSundayAndNeverReachesPastToday() throws {
        let now = try XCTUnwrap(resolve(.week))
        XCTAssertEqual([now.from, now.to], ["2026-12-06", "2026-12-11"])
        XCTAssertEqual(now.label, ReportText(ar: "6 ديسمبر – 11 ديسمبر 2026", en: "6 December – 11 December 2026"))
        let before = try XCTUnwrap(resolve(.week, offset: -1))
        XCTAssertEqual([before.from, before.to], ["2026-11-29", "2026-12-05"])
    }

    func testAMonthIsTheCalendarMonthAndGoesBackAcrossTheYear() throws {
        let now = try XCTUnwrap(resolve(.month))
        XCTAssertEqual([now.from, now.to], ["2026-12-01", "2026-12-11"])
        XCTAssertEqual(now.label, ReportText(ar: "ديسمبر 2026", en: "December 2026"))
        let before = try XCTUnwrap(resolve(.month, offset: -1))
        XCTAssertEqual([before.from, before.to], ["2026-11-01", "2026-11-30"])
        let lastYear = try XCTUnwrap(resolve(.month, offset: -12))
        XCTAssertEqual([lastYear.from, lastYear.to, lastYear.label.ar], ["2025-12-01", "2025-12-31", "ديسمبر 2025"])
    }

    func testTermsAndTheYearComeFromTheCalendar() throws {
        let first = try XCTUnwrap(resolve(.term, term: 1))
        XCTAssertEqual([first.from, first.to, first.label.ar, first.label.en], ["2026-08-01", "2026-11-15", "الفصل الدراسي 1", "Term 1"])
        let second = try XCTUnwrap(resolve(.term, term: 2))
        XCTAssertEqual([second.from, second.to], ["2026-11-16", "2026-12-11"], "a term in progress ends today")
        XCTAssertNil(resolve(.term, term: 3), "a term that has not begun")
        XCTAssertNil(resolve(.term, term: 4), "a term the calendar does not have")
        XCTAssertNil(resolve(.term, term: 0))
        let year = try XCTUnwrap(resolve(.year))
        XCTAssertEqual([year.from, year.to, year.label.ar], ["2026-08-01", "2026-12-11", "العام الدراسي"])
    }

    func testCustomDatesAreCheckedAndCut() throws {
        let cut = try XCTUnwrap(resolve(.custom, from: "2026-12-01", to: "2026-12-20"))
        XCTAssertEqual([cut.from, cut.to], ["2026-12-01", "2026-12-11"])
        XCTAssertEqual(cut.label, ReportText(ar: "1 ديسمبر – 11 ديسمبر 2026", en: "1 December – 11 December 2026"))
        XCTAssertNil(resolve(.custom, from: "2026-12-20", to: "2026-12-25"), "not begun")
        XCTAssertNil(resolve(.custom, from: "2025-01-01", to: "2026-12-01"), "more than 400 days")
        XCTAssertNil(resolve(.custom, from: "2026-02-30", to: "2026-12-01"), "not a day")
        XCTAssertNil(resolve(.custom, from: "2026-12-05", to: "2026-12-01"), "backwards")
    }

    func testTheCurrentTermIsTheOneTodayIsIn() {
        XCTAssertEqual(ReportLogic.currentTerm(calendar, today: "2026-07-01"), 1, "before the first term")
        XCTAssertEqual(ReportLogic.currentTerm(calendar, today: "2026-12-11"), 2)
        XCTAssertEqual(ReportLogic.currentTerm(calendar, today: "2028-01-01"), 3, "after the last")
    }

    // MARK: Totals, trend, weekdays, classes

    func testTotalsAndRatesAreOfWhatWasRecorded() {
        let found = ReportLogic.totals(ReportLogic.sum(sample().days))
        XCTAssertEqual([found.present, found.late, found.absent, found.recorded], [600, 41, 59, 700])
        XCTAssertEqual(found.attendanceRate, 91.6)
        XCTAssertEqual(found.absenceRate, 8.4)
        XCTAssertEqual(found.lateRate, 5.9)
        let none = ReportLogic.totals(ReportCounts())
        XCTAssertNil(none.attendanceRate, "never 0 when nothing was recorded")
        XCTAssertNil(none.absenceRate)
    }

    func testTheSummaryIsTheWebsites() {
        let summary = ReportLogic.summarize(sample())
        XCTAssertEqual(summary.buckets.count, 7, "a day nobody was recorded on is not a school day")
        XCTAssertEqual(summary.schoolDays, 7)
        XCTAssertEqual(summary.studentsRecorded, 12)
        XCTAssertEqual(summary.studentsWithAbsence, 8)
        XCTAssertEqual(summary.buckets.first?.unit, .day)
        XCTAssertEqual(summary.buckets.map { $0.key }.last, "2026-12-14")
        XCTAssertEqual(summary.classes.map { $0.grade + "/" + $0.classroom }, ["الصف الأول/أ", "الصف الأول/ب", "الصف الثاني/ب", "الصف الثالث/أ", "الصف العاشر/أ"], "first grade before second, tenth after third")
        XCTAssertEqual(summary.grades.map { $0.grade }, ["الصف الأول", "الصف الثاني", "الصف الثالث", "الصف العاشر"])
        let first = summary.grades[0]
        XCTAssertEqual([first.classes, first.students, first.present, first.late, first.absent], [2, 58, 410, 32, 58])
    }

    func testWeekdaysAreSundayFirstWithTheirSchoolDays() {
        let rows = ReportLogic.weekdayProfile(sample().days)
        XCTAssertEqual(rows.map { $0.weekday }, [0, 1, 2, 3, 4])
        XCTAssertEqual(rows.map { $0.days }, [2, 2, 1, 1, 1])
        XCTAssertEqual([rows[0].present, rows[0].late, rows[0].absent], [175, 10, 15])
        XCTAssertEqual(rows[4].name, ReportText(ar: "الخميس", en: "Thursday"))
        XCTAssertEqual(ReportLogic.totals(rows[4]).absenceRate, 20)
    }

    func testClassesAreRankedFromTheWorst() {
        let classes = ReportLogic.summarize(sample()).classes
        func names(_ by: RankBy) -> [String] { ReportLogic.rank(classes, by: by).map { $0.row.grade + "/" + $0.row.classroom } }
        XCTAssertEqual(names(.absenceRate), ["الصف الأول/ب", "الصف الثالث/أ", "الصف الثاني/ب", "الصف العاشر/أ", "الصف الأول/أ"])
        XCTAssertEqual(names(.attendanceRate), ["الصف الأول/ب", "الصف الثالث/أ", "الصف الثاني/ب", "الصف العاشر/أ", "الصف الأول/أ"], "attendance: lowest first")
        XCTAssertEqual(names(.lateRate), ["الصف الأول/ب", "الصف العاشر/أ", "الصف الأول/أ", "الصف الثاني/ب", "الصف الثالث/أ"])
        XCTAssertEqual(ReportLogic.rank(classes, by: .absenceRate).first?.totals.absenceRate, 22.7)
    }

    func testAClassNobodyWasRecordedInComesLast() {
        let rows = [place("الصف الأول", "أ", 3, 0, 0, 0), place("الصف الأول", "ب", 3, 9, 0, 1)]
        XCTAssertEqual(ReportLogic.rank(rows, by: .absenceRate).map { $0.row.classroom }, ["ب", "أ"])
        XCTAssertEqual(ReportLogic.rank(rows, by: .attendanceRate).map { $0.row.classroom }, ["ب", "أ"])
    }

    func testBucketsFollowTheLengthOfThePeriod() {
        var days: [ReportDay] = []
        for index in 0..<60 {
            let date = ReportLogic.addDays("2026-10-01", index)
            if ReportLogic.weekdayOf(date) < 5 { days.append(day(date, 100 - index % 7, index % 4, index % 9)) }
        }
        let weeks = ReportLogic.bucketDays(days, from: "2026-10-01", to: "2026-11-29")
        XCTAssertEqual(weeks.map { $0.unit }.first, .week)
        XCTAssertEqual(weeks.count, 10)
        XCTAssertEqual(weeks[0].key, "2026-09-27")
        XCTAssertEqual(weeks[0].to, "2026-10-01")
        XCTAssertEqual(weeks[0].label, ReportText(ar: "27 سبتمبر", en: "27 Sep"))
        XCTAssertEqual([weeks[1].present, weeks[1].late, weeks[1].absent], [482, 9, 25])
        XCTAssertEqual(weeks[9].key, "2026-11-29")
        XCTAssertEqual(weeks[9].present, 97)
        var year: [ReportDay] = []
        for (index, month) in ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].enumerated() {
            for number in ["03", "10", "17"] { year.append(day(month + "-" + number, 90, 5, 5 + index)) }
        }
        let months = ReportLogic.bucketDays(year, from: "2026-08-01", to: "2027-01-31")
        XCTAssertEqual(months.map { $0.unit }.first, .month)
        XCTAssertEqual(months.map { $0.key }, ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"])
        XCTAssertEqual(months[0].label, ReportText(ar: "أغسطس", en: "Aug"))
        XCTAssertEqual(months.map { $0.absent }, [15, 18, 21, 24, 27])
    }

    // MARK: Notes

    func testTheNotesOfTheSampleAreTheWebsites() {
        let notes = ReportLogic.summarize(sample()).notes
        XCTAssertEqual(notes.map { $0.id }, ["rate", "class", "weekday", "heavy", "trend"])
        XCTAssertEqual(notes.map { $0.tone }, [.info, .warn, .info, .warn, .warn])
        XCTAssertEqual(notes[0].text, ReportText(ar: "نسبة الحضور " + iso("91.6%") + " في هذه الفترة.", en: "Attendance was " + iso("91.6%") + " in this period."))
        XCTAssertEqual(notes[1].text.ar, "أعلى نسبة غياب في الصف الأول / ب (" + iso("22.7%") + ")، وأقلها في الصف الأول / أ (" + iso("2.9%") + ").")
        XCTAssertEqual(notes[1].text.en, "Highest absence in الصف الأول / ب (" + iso("22.7%") + "), lowest in الصف الأول / أ (" + iso("2.9%") + ").")
        XCTAssertEqual(notes[2].text, ReportText(ar: "أكثر الأيام غياباً: الخميس (" + iso("20%") + ").", en: "The day with most absence: Thursday (" + iso("20%") + ")."))
        XCTAssertEqual(notes[3].text, ReportText(ar: "4 طلاب غابوا 6 أيام أو أكثر في هذه الفترة.", en: "4 students missed 6 days or more in this period."))
        XCTAssertEqual(notes[4].text, ReportText(ar: "الغياب في ازدياد: من " + iso("7%") + " في النصف الأول إلى " + iso("11%") + " في النصف الأخير.", en: "Absence is rising: " + iso("7%") + " in the first half, " + iso("11%") + " in the last."))
    }

    private func brief(_ days: [ReportDay], _ classes: [ReportClass], _ perStudent: [Int]) -> ReportData {
        ReportData(range: ReportRange(from: "2026-12-01", to: "2026-12-14"), mode: "brief", days: days, classes: classes, bands: bands(perStudent), students: nil)
    }

    func testNotesForAHighAndALowRate() {
        let good = ReportLogic.summarize(brief([day("2026-12-06", 97, 2, 1)], [], [0])).notes
        XCTAssertEqual(good.map { $0.id }, ["rate"])
        XCTAssertEqual(good[0].tone, .good)
        XCTAssertEqual(good[0].text, ReportText(ar: "نسبة الحضور " + iso("99%") + " في هذه الفترة، وهي مرتفعة.", en: "Attendance was " + iso("99%") + " in this period, which is high."))
        let bad = ReportLogic.summarize(brief(
            [day("2026-12-06", 50, 10, 40), day("2026-12-07", 60, 5, 35)],
            [place("أ", "1", 10, 50, 5, 40), place("أ", "2", 10, 60, 10, 35)], [0, 1, 6, 11, 12, 15])).notes
        XCTAssertEqual(bad.map { $0.id }, ["rate", "class", "weekday", "heavy"])
        XCTAssertEqual(bad[0].text.ar, "نسبة الحضور " + iso("62.5%") + " فقط في هذه الفترة، وتحتاج إلى متابعة.")
        XCTAssertEqual(bad[1].text.ar, "أعلى نسبة غياب في أ / 1 (" + iso("42.1%") + ")، وأقلها في أ / 2 (" + iso("33.3%") + ").")
        XCTAssertEqual(bad[3].text.ar, "4 طلاب غابوا 6 أيام أو أكثر في هذه الفترة.")
    }

    func testTheTrendNoteNeedsFourPeriodsAndAChangeOfAPoint() {
        var rising: [ReportDay] = []
        var falling: [ReportDay] = []
        for index in 0..<6 {
            rising.append(day(ReportLogic.addDays("2026-12-06", index), 100 - index * 3, 0, index * 3))
            falling.append(day(ReportLogic.addDays("2026-12-06", index), 80 + index * 3, 0, 20 - index * 3))
        }
        let up = ReportLogic.summarize(brief(rising, [], [])).notes
        XCTAssertEqual(up.map { $0.id }, ["rate", "weekday", "trend"])
        XCTAssertEqual(up[2].text.ar, "الغياب في ازدياد: من " + iso("3%") + " في النصف الأول إلى " + iso("12%") + " في النصف الأخير.")
        let down = ReportLogic.summarize(brief(falling, [], [])).notes
        XCTAssertEqual(down.map { $0.id }, ["rate", "weekday", "trend"])
        XCTAssertEqual(down[2].tone, .good)
        XCTAssertEqual(down[2].text.en, "Absence is improving: " + iso("17%") + " in the first half, " + iso("8%") + " in the last.")
        XCTAssertEqual(down[0].text.ar, "نسبة الحضور " + iso("87.5%") + " فقط في هذه الفترة، وتحتاج إلى متابعة.")
        XCTAssertTrue(ReportLogic.summarize(brief([], [], [])).notes.isEmpty, "nothing recorded, nothing to say")
    }

    // MARK: Students

    func testStudentsAreSortedTheWebsitesWays() {
        func student(_ id: String, _ name: String, _ grade: String, _ classroom: String, _ present: Int, _ late: Int, _ absent: Int) -> ReportStudent {
            ReportStudent(id: id, name: name, grade: grade, classroom: classroom, present: present, late: late, absent: absent)
        }
        let rows = [
            student("a", "خالد", "الصف الأول", "أ", 10, 1, 2), student("b", "أحمد", "الصف الأول", "أ", 8, 3, 2), student("c", "سارة", "الصف الثاني", "ب", 5, 0, 6),
            student("d", "منى", "الصف الأول", "ب", 0, 0, 0), student("e", "ليلى", "الصف الأول", "ب", 7, 5, 4),
        ]
        XCTAssertEqual(ReportLogic.sortStudents(rows, by: .absent).map { $0.id }, ["c", "e", "b", "a", "d"])
        XCTAssertEqual(ReportLogic.sortStudents(rows, by: .late).map { $0.id }, ["e", "b", "a", "c", "d"])
        XCTAssertEqual(ReportLogic.sortStudents(rows, by: .rate).map { $0.id }, ["c", "e", "b", "a", "d"])
        XCTAssertEqual(ReportLogic.sortStudents(rows, by: .name).map { $0.id }, ["b", "a", "e", "d", "c"])
    }

    // MARK: What is asked for

    private func loadedSetup() throws -> ReportSetup { try decode(ReportSetup.self, Fixtures.reportSetup) }

    private func items(_ scope: ReportScope, mode: String = "detail") throws -> [String] {
        let period = try XCTUnwrap(resolve(.month))
        return ReportLogic.reportQuery(period: period, mode: mode, scope: scope, setup: try loadedSetup()).map { $0.name + "=" + ($0.value ?? "") }
    }

    func testTheQueryNamesTheWholeSchoolByAskingForNoSelection() throws {
        XCTAssertEqual(try items(ReportScope()), ["from=2026-12-01", "to=2026-12-11", "mode=detail"])
        XCTAssertEqual(try items(ReportScope(), mode: "brief").last, "mode=brief")
    }

    func testGradesClassesAndStudentsAreAskedForInTheWebsitesOrder() throws {
        XCTAssertEqual(try items(ReportScope(grades: ["الصف الأول", "الصف الثاني"])).first, "grades=الصف الأول,الصف الثاني")
        let chosen = ReportScope(grades: ["الصف الأول", "الصف الثاني"], classes: ["الصف الأول|ب"])
        XCTAssertEqual(try items(chosen).first, "classes=الصف الأول|ب,الصف الثاني|ب", "a grade with no class chosen counts whole")
        let person = ReportPerson(id: "s1", name: "سارة أحمد", grade: "الصف الأول", classroom: "أ")
        let withPeople = ReportScope(grades: ["الصف الأول"], classes: [], people: [person])
        XCTAssertEqual(try items(withPeople).first, "students=s1", "chosen students come first")
        XCTAssertEqual(try items(withPeople, mode: "brief").first, "grades=الصف الأول", "a brief report never takes students")
    }

    func testTheSelectionIsWrittenForThePerson() {
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(), mode: "detail", arabic: true), "كل المدرسة")
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(), mode: "detail", arabic: false), "The whole school")
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(grades: ["أ", "ب"]), mode: "detail", arabic: true), "أ، ب")
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(grades: ["أ"], classes: ["أ|ب"]), mode: "detail", arabic: true), "أ / ب")
        let person = ReportPerson(id: "s1", name: "سارة", grade: "أ", classroom: "ب")
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(people: [person]), mode: "detail", arabic: true), "1 طالب محدد")
        XCTAssertEqual(ReportLogic.scopeText(ReportScope(people: [person]), mode: "brief", arabic: true), "كل المدرسة")
    }

    // MARK: What the route sends

    func testTheRouteAnswersDecode() throws {
        let setup = try loadedSetup()
        XCTAssertEqual(setup.today, "2026-12-11")
        XCTAssertEqual(setup.calendar.terms.count, 3)
        XCTAssertEqual(setup.grades.map { $0.grade }, ["الصف الأول", "الصف الثاني"])
        XCTAssertEqual(setup.limits.maxDays, 400)
        let detail = try decode(ReportData.self, Fixtures.reportDetail)
        XCTAssertEqual(detail.students?.count, 2)
        XCTAssertEqual(detail.bands.map { $0.count }, [40, 10, 5, 2, 1])
        let brief = try decode(ReportData.self, Fixtures.reportBrief)
        XCTAssertNil(brief.students, "a brief report has no students key")
    }

    func testTheShareTextHasTheFiguresAndNames() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let data = try decode(ReportData.self, Fixtures.reportDetail)
        let period = try XCTUnwrap(resolve(.month))
        let summary = ReportLogic.summarize(data)
        let text = ReportShare.text(school: "مدرسة النور", period: period, scope: "كل المدرسة", brief: false, summary: summary, report: data, lang)
        XCTAssertTrue(text.hasPrefix("تقرير الحضور والغياب — مدرسة النور\nديسمبر 2026 · 1 ديسمبر – 11 ديسمبر 2026\nكل المدرسة\n"))
        XCTAssertTrue(text.contains("نسبة الحضور: 94.5%"))
        XCTAssertTrue(text.contains("سارة أحمد (الصف الأول / أ): غائب 3 • متأخر 1"))
        XCTAssertFalse(text.contains("منى خالد"), "only students who were absent are listed")
        XCTAssertFalse(text.contains("\u{2066}"), "the isolation marks are for the screen, not for a message")
    }

    func testABriefShareTextHasNoNames() throws {
        let lang = TestLanguage.make(.en, for: self)
        let data = try decode(ReportData.self, Fixtures.reportDetail)
        let period = try XCTUnwrap(resolve(.month))
        let text = ReportShare.text(school: "", period: period, scope: "The whole school", brief: true, summary: ReportLogic.summarize(data), report: data, lang)
        XCTAssertTrue(text.hasPrefix("Attendance and absence report\nDecember 2026 · 1 December – 11 December 2026\nThe whole school (brief)\n"))
        XCTAssertFalse(text.contains("سارة"), "a brief report is counts only")
        XCTAssertFalse(text.contains("Students with most absence"))
    }
}
