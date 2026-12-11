import XCTest
@testable import Khotwa

@MainActor
final class ReportCompareStoreTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func stubbed(_ language: AppLanguage = .ar) -> (store: ReportStore, lang: LanguageStore) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = ReportStore(api: api)
        let lang = TestLanguage.make(language, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return (store, lang)
    }

    private func body(of request: URLRequest?) -> [String: Any]? {
        guard let request = request else { return nil }
        var bytes = request.httpBody
        if bytes == nil, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 4096)
            var collected = Data()
            while stream.hasBytesAvailable {
                let count = stream.read(&buffer, maxLength: buffer.count)
                if count <= 0 { break }
                collected.append(buffer, count: count)
            }
            bytes = collected
        }
        guard let found = bytes else { return nil }
        return (try? JSONSerialization.jsonObject(with: found)) as? [String: Any]
    }

    private func answers(post: (Int, String)? = nil) {
        StubProtocol.handler = { request in
            if request.httpMethod == "POST", let reply = post { return reply }
            let query = request.url?.query ?? ""
            if query.contains("op=setup") { return (200, Fixtures.reportSetup) }
            return (200, query.contains("mode=brief") ? Fixtures.reportBrief : Fixtures.reportDetail)
        }
    }

    private func queries(_ month: Int) -> [URLQueryItem] {
        [URLQueryItem(name: "from", value: "2026-" + String(format: "%02d", month) + "-01"), URLQueryItem(name: "to", value: "2026-" + String(format: "%02d", month) + "-28"), URLQueryItem(name: "mode", value: "detail")]
    }

    // MARK: The other reports of a comparison

    func testAnotherReportLoadsIntoItsOwnSlot() async {
        let (store, _) = stubbed()
        answers()
        await store.loadSlot(.other, queries(11))
        XCTAssertEqual(store.slot(.other).data?.classes.count, 2)
        XCTAssertFalse(store.slot(.other).loading)
        XCTAssertNil(store.slot(.other).error)
        XCTAssertNil(store.slot(.studentNow).data, "the other slots are untouched")
        XCTAssertEqual(StubProtocol.seen.last?.url?.path, "/api/attendance-report")
        XCTAssertNil(store.report, "the report on the overview is not replaced")
    }

    func testAFailedSlotKeepsWhatItShowedAndSaysWhy() async {
        let (store, _) = stubbed()
        answers()
        await store.loadSlot(.other, queries(11))
        StubProtocol.handler = { _ in (400, #"{"error":"الفترة أطول من المسموح (أكثر من 400 يوم)"}"#) }
        await store.loadSlot(.other, queries(10))
        XCTAssertEqual(store.slot(.other).error, "الفترة أطول من المسموح (أكثر من 400 يوم)")
        XCTAssertNotNil(store.slot(.other).data, "the answer before stays on screen")
        XCTAssertFalse(store.slot(.other).loading)
        XCTAssertNil(store.loadError, "the message belongs to the slot, not to the whole screen")
        answers()
        await store.loadSlot(.other, queries(9))
        XCTAssertNil(store.slot(.other).error)
    }

    func testNothingToCompareEmptiesTheSlot() async {
        let (store, _) = stubbed()
        answers()
        await store.loadSlot(.studentNow, queries(11))
        XCTAssertNotNil(store.slot(.studentNow).data)
        let asked = StubProtocol.seen.count
        await store.loadSlot(.studentNow, nil)
        XCTAssertNil(store.slot(.studentNow).data)
        XCTAssertEqual(StubProtocol.seen.count, asked, "no request for nothing")
    }

    // MARK: The school calendar

    private let savedJson = #"{"ok":true,"calendar":{"year":{"from":"2026-08-15","to":"2027-06-30"},"terms":[{"from":"2026-08-15","to":"2026-12-31"},{"from":"2027-01-10","to":"2027-06-30"}]},"custom":true,"stale":false}"#

    func testSavingTheCalendarSendsItAndTheReportsUseItAtOnce() async throws {
        let (store, _) = stubbed()
        answers(post: (200, savedJson))
        await store.loadSetup()
        let saved = try decode(ReportCalendarSaved.self, savedJson)
        let done = await store.saveCalendar(saved.calendar)
        XCTAssertTrue(done)
        let request = try XCTUnwrap(StubProtocol.seen.last)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/api/attendance-report")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Origin"), "https://example.test")
        let sent = try XCTUnwrap(body(of: request))
        XCTAssertEqual(sent["op"] as? String, "calendar")
        let calendar = try XCTUnwrap(sent["calendar"] as? [String: Any])
        XCTAssertEqual((calendar["year"] as? [String: String])?["from"], "2026-08-15")
        XCTAssertEqual((calendar["terms"] as? [[String: String]])?.count, 2)
        XCTAssertEqual(store.setup?.calendar.terms.count, 2, "the setup now has the new terms")
        XCTAssertEqual(store.setup?.custom, true)
        XCTAssertEqual(store.setup?.today, "2026-12-11")
        XCTAssertEqual(store.setup?.grades.count, 2, "the grades are the ones loaded before")
        XCTAssertNil(store.actionError)
        XCTAssertFalse(store.savingCalendar)
    }

    func testGoingBackToTheApproximateCalendar() async throws {
        let (store, _) = stubbed()
        let back = #"{"ok":true,"calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2026-11-15"},{"from":"2026-11-16","to":"2027-03-01"},{"from":"2027-03-02","to":"2027-07-31"}]},"custom":false,"stale":false}"#
        answers(post: (200, savedJson))
        await store.loadSetup()
        _ = await store.saveCalendar(try decode(ReportCalendarSaved.self, savedJson).calendar)
        XCTAssertEqual(store.setup?.custom, true)
        answers(post: (200, back))
        let done = await store.resetCalendar()
        XCTAssertTrue(done)
        let sent = try XCTUnwrap(body(of: StubProtocol.seen.last))
        XCTAssertEqual(sent["op"] as? String, "reset-calendar")
        XCTAssertNil(sent["calendar"], "a reset sends no calendar")
        XCTAssertEqual(store.setup?.custom, false)
        XCTAssertEqual(store.setup?.calendar.terms.count, 3)
    }

    func testARefusedCalendarChangesNothingAndSaysWhy() async throws {
        let (store, _) = stubbed()
        answers(post: (400, #"{"error":"التقويم الدراسي غير صحيح"}"#))
        await store.loadSetup()
        let before = store.setup
        let done = await store.saveCalendar(try decode(ReportCalendarSaved.self, savedJson).calendar)
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "التقويم الدراسي غير صحيح")
        XCTAssertEqual(store.setup?.calendar, before?.calendar, "the calendar on screen is the one the school has")
        XCTAssertFalse(store.savingCalendar)
    }

    func testTheNextSaveClearsTheMessageOfTheLastOne() async throws {
        let (store, _) = stubbed()
        answers(post: (503, ""))
        await store.loadSetup()
        let calendar = try decode(ReportCalendarSaved.self, savedJson).calendar
        _ = await store.saveCalendar(calendar)
        XCTAssertNotNil(store.actionError)
        answers(post: (200, savedJson))
        _ = await store.saveCalendar(calendar)
        XCTAssertNil(store.actionError)
    }

    // MARK: The Excel files

    private func firstReport(_ store: ReportStore, mode: String) async throws {
        await store.loadSetup()
        let setup = try XCTUnwrap(store.setup)
        let period = try XCTUnwrap(ReportLogic.resolve(PeriodPick(), today: setup.today, calendar: setup.calendar))
        await store.loadReport(ReportLogic.reportQuery(period: period, mode: mode, scope: ReportScope(), setup: setup))
    }

    func testALoadedDetailedReportHasTwoExcelFilesThatReadBack() async throws {
        let (store, _) = stubbed()
        answers()
        try await firstReport(store, mode: "detail")
        XCTAssertEqual(store.exports.map { $0.id }, ["classes", "students"])
        XCTAssertEqual(store.exports.map { $0.url.lastPathComponent }, ["attendance-detail-2026-12-01_2026-12-11-classes.xlsx", "attendance-detail-2026-12-01_2026-12-11-students.xlsx"])
        let classes = try Xlsx.tables(from: Data(contentsOf: store.exports[0].url))
        XCTAssertEqual(classes.count, 1)
        XCTAssertEqual(classes[0][0], ["الصف", "الفصل", "الطلاب", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"])
        XCTAssertEqual(classes[0][1], ["الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"])
        let students = try Xlsx.tables(from: Data(contentsOf: store.exports[1].url))
        XCTAssertEqual(students[0][1], ["سارة أحمد", "الصف الأول", "أ", "8", "1", "3", "75", "25"])
    }

    func testABriefReportHasOneExcelFileAndAClearedReportNone() async throws {
        let (store, _) = stubbed()
        answers()
        try await firstReport(store, mode: "brief")
        XCTAssertEqual(store.exports.map { $0.id }, ["classes"])
        XCTAssertEqual(store.exports.first?.url.lastPathComponent, "attendance-summary-2026-12-01_2026-12-11-classes.xlsx")
        store.clearReport()
        XCTAssertTrue(store.exports.isEmpty)
    }

    func testTheFilesAreWrittenAgainInTheNewLanguage() async throws {
        let (store, lang) = stubbed(.ar)
        answers()
        try await firstReport(store, mode: "detail")
        lang.language = .en
        store.rebuildExports()
        let classes = try Xlsx.tables(from: Data(contentsOf: store.exports[0].url))
        XCTAssertEqual(classes[0][0], ["Grade", "Class", "Students", "Present", "Late", "Absent", "Attendance %", "Absence %"])
        XCTAssertEqual(classes[0][1], ["الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"])
    }

    func testAFailedReportKeepsTheFilesOfTheOneOnScreen() async throws {
        let (store, _) = stubbed()
        answers()
        try await firstReport(store, mode: "detail")
        let files = store.exports
        StubProtocol.handler = { _ in (503, "") }
        await store.loadReport(queries(10))
        XCTAssertEqual(store.exports, files)
    }
}
