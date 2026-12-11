import XCTest
@testable import Khotwa

@MainActor
final class StaffLeaveTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func body(of request: URLRequest) -> [String: Any]? {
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

    private func stubbedStore() -> LeaveReviewStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = LeaveReviewStore(api: api)
        // The notices the store writes are Arabic here; nothing asks the server (the session is only held weakly).
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return store
    }

    private func answers(post: (Int, String)) {
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return post }
            if request.url?.query?.contains("count=1") == true { return (200, #"{"pending":2}"#) }
            return (200, Fixtures.staffLeaves)
        }
    }

    func testTheListDecodes() throws {
        let list = try decode(StaffLeaveList.self, Fixtures.staffLeaves)
        XCTAssertEqual(list.counts.pending, 2)
        XCTAssertEqual(list.requests.map { $0.id }, ["l1", "l2"])
        XCTAssertEqual(list.requests[0].decidedAt, "")
        XCTAssertEqual(list.requests[1].decidedBy, "وكيل")
        XCTAssertEqual(list.requests[1].note, "بالسلامة")
    }

    func testLoadingAsksForTheWaitingRequestsFirstAndKeepsTheCount() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.load()
        XCTAssertEqual(store.list?.requests.count, 2)
        XCTAssertEqual(store.pending, 2)
        XCTAssertEqual(StubProtocol.seen.first?.url?.path, "/api/leave")
        XCTAssertEqual(StubProtocol.seen.first?.url?.query, "status=pending")
    }

    func testChoosingAnotherStatusAsksForIt() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.load()
        await store.select("approved")
        XCTAssertEqual(store.filter, "approved")
        XCTAssertEqual(StubProtocol.seen.last?.url?.query, "status=approved")
        let before = StubProtocol.seen.count
        await store.select("approved")
        await store.select("nonsense")
        XCTAssertEqual(StubProtocol.seen.count, before, "the same or an unknown status asks nothing")
        XCTAssertEqual(store.filter, "approved")
    }

    func testTheMenuCountIsAskedQuietly() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.loadCount()
        XCTAssertEqual(store.pending, 2)
        XCTAssertEqual(StubProtocol.seen.first?.url?.query, "count=1")
        StubProtocol.handler = { _ in (503, "") }
        await store.loadCount()
        XCTAssertEqual(store.pending, 2, "a failure keeps the number and shows nothing")
        XCTAssertNil(store.loadError)
    }

    func testApprovingSendsTheTopLevelBodyAndShowsTheNotice() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true,"status":"approved","notified":true}"#))
        await store.load()
        let done = await store.decide("l1", decision: "approved", note: "  بالسلامة  ")
        XCTAssertTrue(done)
        let sent = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }).flatMap { body(of: $0) })
        XCTAssertEqual(sent["op"] as? String, "decide")
        XCTAssertEqual(sent["id"] as? String, "l1")
        XCTAssertEqual(sent["decision"] as? String, "approved")
        XCTAssertEqual(sent["note"] as? String, "بالسلامة")
        XCTAssertNil(sent["data"], "the route reads the keys at the top level")
        XCTAssertEqual(StubProtocol.seen.first(where: { $0.httpMethod == "POST" })?.url?.path, "/api/leave")
        XCTAssertEqual(store.notice, "تمت الموافقة وأُرسل إشعار لولي الأمر.")
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 2, "the list was loaded again")
        XCTAssertNil(store.busy)
    }

    func testDecliningAndAnUndeliveredNotice() async {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true,"status":"declined","notified":true}"#))
        _ = await store.decide("l1", decision: "declined", note: "")
        XCTAssertEqual(store.notice, "تم الرفض وأُرسل إشعار لولي الأمر.")
        answers(post: (200, #"{"ok":true,"status":"approved","notified":false}"#))
        _ = await store.decide("l1", decision: "approved", note: "")
        XCTAssertEqual(store.notice, "حُفظ القرار، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.")
    }

    func testAnAlreadyAnsweredRequestShowsTheServersMessageAndReloads() async {
        let store = stubbedStore()
        answers(post: (409, #"{"error":"تم الرد على هذا الطلب مسبقًا"}"#))
        let done = await store.decide("l1", decision: "approved", note: "")
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "تم الرد على هذا الطلب مسبقًا")
        XCTAssertNil(store.notice)
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 1, "what the server holds is shown again")
    }

    func testOnlyApproveAndDeclineAreSent() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        let done = await store.decide("l1", decision: "cancelled", note: "")
        XCTAssertFalse(done)
        XCTAssertTrue(StubProtocol.seen.isEmpty)
    }
}
