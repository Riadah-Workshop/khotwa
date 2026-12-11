import XCTest
@testable import Khotwa

@MainActor
final class ReportStoreTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func stubbedStore() -> ReportStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = ReportStore(api: api)
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return store
    }

    private func queryOf(_ request: URLRequest?) -> [String: String] {
        guard let url = request?.url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return [:] }
        var out: [String: String] = [:]
        for item in parts.queryItems ?? [] { out[item.name] = item.value ?? "" }
        return out
    }

    private func answers() {
        StubProtocol.handler = { request in
            let query = request.url?.query ?? ""
            if query.contains("op=setup") { return (200, Fixtures.reportSetup) }
            if query.contains("op=students") { return (200, #"{"students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"}]}"#) }
            return (200, query.contains("mode=brief") ? Fixtures.reportBrief : Fixtures.reportDetail)
        }
    }

    func testTheSetupAndAReportLoadFromTheReportAddress() async throws {
        let store = stubbedStore()
        answers()
        await store.loadSetup()
        let setup = try XCTUnwrap(store.setup)
        XCTAssertEqual(setup.grades.count, 2)
        XCTAssertEqual(queryOf(StubProtocol.seen.last)["op"], "setup")
        XCTAssertEqual(StubProtocol.seen.last?.url?.path, "/api/attendance-report")
        let period = try XCTUnwrap(ReportLogic.resolve(PeriodPick(), today: setup.today, calendar: setup.calendar))
        await store.loadReport(ReportLogic.reportQuery(period: period, mode: "detail", scope: ReportScope(grades: ["الصف الأول"]), setup: setup))
        let asked = queryOf(StubProtocol.seen.last)
        XCTAssertEqual([asked["from"], asked["to"], asked["mode"], asked["grades"]], ["2026-12-01", "2026-12-11", "detail", "الصف الأول"])
        XCTAssertEqual(store.report?.students?.count, 2)
        XCTAssertNil(store.reportError)
        XCTAssertFalse(store.refreshing)
    }

    func testABriefReportComesBackWithoutStudents() async throws {
        let store = stubbedStore()
        answers()
        await store.loadSetup()
        let setup = try XCTUnwrap(store.setup)
        let period = try XCTUnwrap(ReportLogic.resolve(PeriodPick(), today: setup.today, calendar: setup.calendar))
        await store.loadReport(ReportLogic.reportQuery(period: period, mode: "brief", scope: ReportScope(), setup: setup))
        XCTAssertEqual(store.report?.mode, "brief")
        XCTAssertNil(store.report?.students)
        XCTAssertNil(queryOf(StubProtocol.seen.last)["students"])
    }

    func testAFailedReportKeepsWhatWasOnScreenAndSaysWhy() async throws {
        let store = stubbedStore()
        answers()
        await store.loadSetup()
        let setup = try XCTUnwrap(store.setup)
        let period = try XCTUnwrap(ReportLogic.resolve(PeriodPick(), today: setup.today, calendar: setup.calendar))
        let items = ReportLogic.reportQuery(period: period, mode: "detail", scope: ReportScope(), setup: setup)
        await store.loadReport(items)
        StubProtocol.handler = { _ in (400, #"{"error":"تاريخ البداية والنهاية غير صحيحين"}"#) }
        await store.loadReport(items)
        XCTAssertEqual(store.reportError, "تاريخ البداية والنهاية غير صحيحين")
        XCTAssertNotNil(store.report, "the report loaded before stays")
        XCTAssertFalse(store.refreshing)
        answers()
        await store.loadReport(items)
        XCTAssertNil(store.reportError, "a good answer clears the message")
    }

    func testClearingTheReportEmptiesTheScreen() async throws {
        let store = stubbedStore()
        answers()
        await store.loadSetup()
        let setup = try XCTUnwrap(store.setup)
        let period = try XCTUnwrap(ReportLogic.resolve(PeriodPick(), today: setup.today, calendar: setup.calendar))
        await store.loadReport(ReportLogic.reportQuery(period: period, mode: "detail", scope: ReportScope(), setup: setup))
        store.clearReport()
        XCTAssertNil(store.report)
        XCTAssertNil(store.reportError)
    }

    func testTheStudentFinderNeedsTwoLetters() async {
        let store = stubbedStore()
        answers()
        await store.search("س")
        XCTAssertTrue(store.found.isEmpty)
        XCTAssertTrue(StubProtocol.seen.isEmpty, "one letter asks nothing")
        await store.search("  سا ")
        XCTAssertEqual(store.found.map { $0.name }, ["سارة أحمد"])
        let asked = queryOf(StubProtocol.seen.last)
        XCTAssertEqual([asked["op"], asked["q"]], ["students", "سا"])
        await store.search(String(repeating: "س", count: ReportLogic.searchMax + 1))
        XCTAssertTrue(store.found.isEmpty, "a text longer than the route allows asks nothing")
        XCTAssertEqual(StubProtocol.seen.count, 1)
    }

    func testASetupThatFailsCanBeTriedAgain() async {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (503, "") }
        await store.loadSetup()
        XCTAssertNil(store.setup)
        XCTAssertNotNil(store.loadError)
        answers()
        await store.loadSetup()
        XCTAssertNotNil(store.setup)
        XCTAssertNil(store.loadError)
    }
}
