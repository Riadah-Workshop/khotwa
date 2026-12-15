import XCTest
@testable import Khotwa

/// What the school manager reads beside the plain counts: the months against the month before, Student Affairs' work, the cafeteria summary, and the CSV.
@MainActor
final class ManagerInsightsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private let overviewJSON = #"""
    {"schoolName":"مدرسة","schoolCode":"X1","from":"2026-11-08","to":"2026-12-07","students":120,"openFollowups":4,
     "grades":[{"name":"الأول","value":60}],"attendance":[{"name":"present","value":90},{"name":"late","value":5},{"name":"absent","value":5}],
     "categories":[{"name":"=HYPERLINK(\"x\")","value":3}],"trend":[{"month":"2026-11","value":6}],
     "monthly":[
       {"month":"2026-11","cases":6,"attendance":100,"present":80,"late":10,"absent":10,"attendanceRate":90,"absenceRate":10,"lateRate":10,"casesChange":20,"attendancePoints":-5,"absencePoints":5,"inProgress":false,"daysIn":null},
       {"month":"2026-12","cases":3,"attendance":0,"present":0,"late":0,"absent":0,"attendanceRate":null,"absenceRate":null,"lateRate":null,"casesChange":null,"attendancePoints":null,"absencePoints":null,"inProgress":true,"daysIn":7}],
     "studentAffairs":{"period":{"from":"2026-11-08","to":"2026-12-07"},"previous":{"from":"2026-10-09","to":"2026-11-07"},
       "tasks":[{"key":"cases","total":9,"done":null,"rate":null,"previousTotal":3,"previousRate":null,"change":200,"ratePoints":null},
                {"key":"leave","total":10,"done":8,"rate":80,"previousTotal":5,"previousRate":40,"change":100,"ratePoints":40},
                {"key":"complaints","total":2,"done":1,"rate":50,"previousTotal":0,"previousRate":null,"change":null,"ratePoints":null}]}}
    """#

    func testTheOverviewReadsTheMonthsAndTheTasks() throws {
        let overview = try decode(ManagerOverview.self, overviewJSON)
        XCTAssertEqual(overview.monthly?.count, 2)
        XCTAssertEqual(overview.monthly?.first?.casesChange, 20)
        XCTAssertEqual(overview.monthly?.first?.attendancePoints, -5)
        XCTAssertNil(overview.monthly?.last?.attendanceRate)
        XCTAssertEqual(overview.monthly?.last?.inProgress, true)
        XCTAssertEqual(overview.monthly?.last?.daysIn, 7)
        XCTAssertEqual(overview.studentAffairs?.previous.from, "2026-10-09")
        XCTAssertEqual(overview.studentAffairs?.tasks.map { $0.key }, ["cases", "leave", "complaints"])
        XCTAssertNil(overview.studentAffairs?.tasks.first?.done)
        XCTAssertEqual(overview.studentAffairs?.tasks[1].ratePoints, 40)
    }

    func testAnOlderServerWithoutTheNewFiguresStillDecodes() throws {
        let overview = try decode(ManagerOverview.self, Fixtures.overview)
        XCTAssertNil(overview.monthly)
        XCTAssertNil(overview.studentAffairs)
    }

    func testTheCafeteriaSummaryReadsTheServersColumnNames() throws {
        let list = try decode(CafeteriaSummaryList.self, #"{"cafeterias":[{"name":"مقصف الفسحة","purchases":12,"sales_minor":123456},{"name":"مقصف ٢","purchases":0,"sales_minor":0}]}"#)
        XCTAssertEqual(list.cafeterias.count, 2)
        XCTAssertEqual(list.cafeterias[0].purchases, 12)
        XCTAssertEqual(list.cafeterias[0].sales, "1234.56")
        XCTAssertEqual(list.cafeterias[1].sales, "0.00")
    }

    func testAChangeIsShownWithAnArrowAndColouredByWhetherItMovedTheGoodWay() {
        XCTAssertEqual(ManagerInsights.changeText(12), "▲ 12%")
        XCTAssertEqual(ManagerInsights.changeText(-5), "▼ 5%")
        XCTAssertEqual(ManagerInsights.changeText(0), "= 0%")
        XCTAssertEqual(ManagerInsights.changeText(nil), "—")
        XCTAssertEqual(ManagerInsights.changeText(-3, unit: " pts"), "▼ 3 pts")
        XCTAssertEqual(ManagerInsights.tone(change: 10, upIsGood: true), .green)
        XCTAssertEqual(ManagerInsights.tone(change: 10, upIsGood: false), .red)
        XCTAssertEqual(ManagerInsights.tone(change: -10, upIsGood: false), .green)
        XCTAssertEqual(ManagerInsights.tone(change: -10, upIsGood: true), .red)
        XCTAssertEqual(ManagerInsights.tone(change: 0, upIsGood: true), .slate)
        XCTAssertEqual(ManagerInsights.tone(change: nil, upIsGood: false), .slate)
        XCTAssertEqual(ManagerInsights.tone(change: 40, upIsGood: nil), .slate, "more or less of a task is neither good nor bad")
    }

    func testTheOverallCompletionCountsOnlyTasksThatHaveADone() throws {
        let overview = try decode(ManagerOverview.self, overviewJSON)
        let sum = ManagerInsights.overall(overview.studentAffairs?.tasks ?? [])
        XCTAssertEqual(sum.done, 9)
        XCTAssertEqual(sum.total, 12)
        XCTAssertEqual(sum.percent, 75)
        XCTAssertNil(ManagerInsights.overall([]).percent)
    }

    func testEveryTaskHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(ManagerInsights.order.count, 13)
        XCTAssertEqual(Set(ManagerInsights.order).count, 13)
        for key in ManagerInsights.order {
            XCTAssertNotEqual(ManagerInsights.taskLabel(key, english), key, key)
            XCTAssertNotEqual(ManagerInsights.taskLabel(key, arabic), ManagerInsights.taskLabel(key, english), key)
            if key != "cases" { XCTAssertFalse(ManagerInsights.doneLabel(key, english).isEmpty, key) }
        }
    }

    func testTheCSVHasTheWebsitesRowsThenTheMonthsAndTheTasksAndNeverRunsAFormula() throws {
        let overview = try decode(ManagerOverview.self, overviewJSON)
        let english = TestLanguage.make(.en, for: self)
        let text = ManagerReportCSV.make(overview, english)
        XCTAssertTrue(text.hasPrefix("\u{FEFF}"), "a byte-order mark so Excel reads Arabic")
        XCTAssertTrue(text.contains("\"School\",\"مدرسة\""))
        XCTAssertTrue(text.contains("\"Active students\",\"120\""))
        XCTAssertTrue(text.contains("\"Attendance\",\"Present\",\"90\""))
        XCTAssertTrue(text.contains("\"Case type\",\"'=HYPERLINK(\"\"x\"\")\",\"3\""), "a text that starts with = is made safe and its quotes are doubled")
        XCTAssertTrue(text.contains("\"Monthly cases\",\"2026-11\",\"6\""))
        XCTAssertTrue(text.contains("\"2026-11\",\"6\",\"20\",\"90\",\"-5\",\"10\",\"5\""), "the month against the month before")
        XCTAssertTrue(text.contains("\"2026-12\",\"3\",\"\",\"\",\"\",\"\",\"\""), "what could not be worked out is an empty cell")
        XCTAssertTrue(text.contains("\"Leave requests\",\"10\",\"8\",\"80\",\"5\",\"100\""))
        XCTAssertTrue(text.contains("\r\n"))
        XCTAssertEqual(ManagerReportCSV.fileName(overview), "khotwa-manager-report-2026-11-08-2026-12-07.csv")
        XCTAssertEqual(ManagerReportCSV.render(.text("+1")), "\"'+1\"")
        XCTAssertEqual(ManagerReportCSV.render(.text("-1")), "\"'-1\"")
        XCTAssertEqual(ManagerReportCSV.render(.number(-1)), "\"-1\"", "a number is not a formula")
        XCTAssertEqual(ManagerReportCSV.render(.text("plain")), "\"plain\"")
    }

    func testTheShareTextNamesTheMonthAndTheTasks() throws {
        let overview = try decode(ManagerOverview.self, overviewJSON)
        let english = TestLanguage.make(.en, for: self)
        let text = ManagerReportText.make(overview, english)
        XCTAssertTrue(text.contains("Active students: 120"))
        XCTAssertTrue(text.contains("Attendance rate: 95%"))
        XCTAssertTrue(text.contains("Leave requests: 8 / 10 (80%)"))
        XCTAssertTrue(text.contains("Cases recorded: 9"))
    }

    func testTheMonthNameIsShortAndInTheLanguageChosen() {
        XCTAssertEqual(DateText.month("2026-11", .en), "Nov 26")
        XCTAssertEqual(DateText.month("2026-12", .en), "Dec 26")
        XCTAssertEqual(DateText.month("bad", .en), "bad")
    }
}
