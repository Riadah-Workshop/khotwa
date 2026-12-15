import XCTest
@testable import Khotwa

/// Answers every request from a closure, so the sign-in flow runs without a network.
final class StubProtocol: URLProtocol {
    static var handler: ((URLRequest) -> (Int, String))?
    static var seen: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        StubProtocol.seen.append(request)
        let (status, body) = StubProtocol.handler?(request) ?? (500, "")
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@MainActor
final class SessionTests: XCTestCase {
    private var lang = LanguageStore()

    private func makeStore() -> SessionStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return SessionStore(api: api, lang: lang)
    }

    func testLaunchWithNoSessionShowsSignIn() async {
        StubProtocol.handler = { _ in (401, #"{"error":"Authentication required"}"#) }
        let store = makeStore()
        await store.restore()
        XCTAssertEqual(store.phase, .signedOut)
    }

    func testLaunchWithASessionOpensTheHome() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "manager", name: "مدير")) }
        let store = makeStore()
        await store.restore()
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .manager)
    }

    func testLaunchWithoutNetworkAsksToRetryInsteadOfSigningOut() async {
        StubProtocol.handler = { _ in (503, "") }
        let store = makeStore()
        await store.restore()
        guard case .launchFailed = store.phase else { return XCTFail("expected a retry screen, got \(store.phase)") }
    }

    func testSignInOpensTheHomeOfTheAccount() async {
        StubProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/api/app/session")
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Origin"), "https://example.test")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
            return (200, Fixtures.ready(role: "parent", name: "", school: "", tail: "567"))
        }
        let store = makeStore()
        await store.signIn(identifier: " 0501234567 ", password: "secret")
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .parent)
        XCTAssertNil(store.errorText)
    }

    func testWrongPasswordStaysOnSignInWithAMessage() async {
        StubProtocol.handler = { _ in (401, #"{"error":"Authentication required"}"#) }
        let store = makeStore()
        await store.restore()
        XCTAssertEqual(store.phase, .signedOut)
        StubProtocol.handler = { _ in (401, #"{"code":"invalid_credentials"}"#) }
        await store.signIn(identifier: "a@b.c", password: "wrong")
        XCTAssertEqual(store.phase, .signedOut)
        XCTAssertNotNil(store.errorText)
    }

    func testEmptyFieldsAreNotSent() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "parent")) }
        let store = makeStore()
        await store.signIn(identifier: "  ", password: "")
        XCTAssertTrue(StubProtocol.seen.isEmpty)
        XCTAssertNotNil(store.errorText)
    }

    func testSeveralAccountsAskWhichToOpenThenOpenTheChosenOne() async {
        StubProtocol.handler = { request in
            if request.url?.path == "/api/app/session/choose" { return (200, Fixtures.ready(role: "parent", tail: "567")) }
            return (200, Fixtures.choose)
        }
        let store = makeStore()
        await store.signIn(identifier: "a@b.c", password: "secret")
        guard case .choosing(let accounts) = store.phase else { return XCTFail("expected the list") }
        XCTAssertEqual(accounts.count, 2)
        await store.choose(accounts[1])
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .parent)
    }

    func testTheAdministratorOpensHisOwnHome() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "main_admin", name: "مدير النظام", school: "")) }
        let store = makeStore()
        await store.signIn(identifier: "admin@school.sa", password: "secret")
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .mainAdmin)
    }

    func testAnOlderServerStillSendsTheAdministratorToTheWebsite() async {
        StubProtocol.handler = { _ in (200, Fixtures.unsupported) }
        let store = makeStore()
        await store.signIn(identifier: "admin@school.sa", password: "secret")
        XCTAssertEqual(store.phase, .unsupported("main_admin"))
    }

    func testAnEndedSessionReturnsToSignIn() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.restore()
        store.sessionEnded()
        XCTAssertEqual(store.phase, .signedOut)
        XCTAssertNotNil(store.errorText)
    }

    func testSignOutEndsTheServerSessionAndShowsSignIn() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.restore()
        await store.signOut()
        XCTAssertEqual(store.phase, .signedOut)
        XCTAssertTrue(StubProtocol.seen.contains { $0.url?.path == "/logout" })
    }

    func testTheAppNamesItselfTheWayTheServerExpects() {
        XCTAssertNotNil(AppConfig.clientHeader.range(of: #"^(ios|android)/\d{1,3}(\.\d{1,3}){1,3}$"#, options: .regularExpression))
        XCTAssertNotNil(AppConfig.userAgent.range(of: #"KhotwaApp/\d{1,3}(\.\d{1,3}){1,3} \((android|ios)\)"#, options: .regularExpression))
        XCTAssertEqual(AppConfig.origin, "https://" + AppConfig.host)
    }

    func testStatusCodesBecomeTheRightErrors() {
        XCTAssertThrowsError(try APIClient.check(401, Data())) { XCTAssertEqual($0 as? APIError, .unauthorized) }
        XCTAssertThrowsError(try APIClient.check(503, Data())) { XCTAssertEqual($0 as? APIError, .unavailable) }
        XCTAssertThrowsError(try APIClient.check(403, Data(#"{"error":"لا"}"#.utf8))) { XCTAssertEqual($0 as? APIError, .refused("لا")) }
        XCTAssertThrowsError(try APIClient.check(409, Data(#"{"error":"مكرر","problem":"duplicate"}"#.utf8))) {
            XCTAssertEqual($0 as? APIError, .rejected("مكرر", problem: "duplicate"))
        }
        XCTAssertNoThrow(try APIClient.check(200, Data()))
    }
}
