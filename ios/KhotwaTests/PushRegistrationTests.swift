import XCTest
@testable import Khotwa

@MainActor
final class FakePushSystem: PushSystem {
    var allow = true
    var asked = 0
    var registered = 0
    func askPermission() async -> Bool {
        asked += 1
        return allow
    }
    func registerWithApple() { registered += 1 }
}

@MainActor
final class PushRegistrationTests: XCTestCase {
    private let tokenBytes = Data(repeating: 0xab, count: 32)
    private let tokenText = String(repeating: "ab", count: 32)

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

    private func make(allow: Bool = true, status: Int = 200) -> (PushRegistration, FakePushSystem) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        StubProtocol.handler = { _ in (status, #"{"ok":true}"#) }
        let system = FakePushSystem()
        system.allow = allow
        return (PushRegistration(api: api, system: system), system)
    }

    private func pushCalls() -> [URLRequest] {
        StubProtocol.seen.filter { $0.url?.path == "/api/parent/push" }
    }

    func testTheTokenIsWrittenAsLowerCaseHex() {
        XCTAssertEqual(PushToken.hex(Data([0x00, 0xab, 0x0f, 0xff])), "00ab0fff")
        XCTAssertEqual(PushToken.hex(tokenBytes), tokenText)
        XCTAssertEqual(PushToken.hex(tokenBytes).count, 64)
    }

    func testTheRequestBodyCarriesOnlyWhatTheServerReads() throws {
        let register = try JSONSerialization.jsonObject(with: JSONEncoder().encode(PushBody(op: "register", token: "ab", environment: "production", appVersion: "1.0.0"))) as? [String: Any]
        XCTAssertEqual(Set(register?.keys ?? [:].keys), ["op", "token", "environment", "appVersion"])
        let unregister = try JSONSerialization.jsonObject(with: JSONEncoder().encode(PushBody(op: "unregister", token: "ab"))) as? [String: Any]
        XCTAssertEqual(Set(unregister?.keys ?? [:].keys), ["op", "token"])
    }

    func testAParentSigningInAsksForPermissionThenForTheToken() async {
        let (push, system) = make()
        await push.parentSignedIn()
        XCTAssertEqual(system.asked, 1)
        XCTAssertEqual(system.registered, 1)
        XCTAssertTrue(pushCalls().isEmpty, "nothing to send until Apple has answered")
    }

    func testTheTokenGoesToTheServerOnceAndOnlyWhileAParentIsSignedIn() async {
        let (push, _) = make()
        await push.tokenArrived(tokenBytes)
        XCTAssertTrue(pushCalls().isEmpty, "no parent signed in yet")
        await push.parentSignedIn()
        XCTAssertEqual(pushCalls().count, 1)
        let sent = body(of: pushCalls()[0])
        XCTAssertEqual(pushCalls()[0].httpMethod, "POST")
        XCTAssertEqual(sent?["op"] as? String, "register")
        XCTAssertEqual(sent?["token"] as? String, tokenText)
        XCTAssertEqual(sent?["environment"] as? String, PushRegistration.environment)
        XCTAssertEqual(sent?["appVersion"] as? String, AppConfig.version)
        await push.tokenArrived(tokenBytes)
        XCTAssertEqual(pushCalls().count, 1, "the same token is not sent twice")
        await push.tokenArrived(Data(repeating: 0xcd, count: 32))
        XCTAssertEqual(pushCalls().count, 2, "a new token is")
    }

    func testRefusingNotificationsSendsNothingAndAsksNoFurther() async {
        let (push, system) = make(allow: false)
        await push.tokenArrived(tokenBytes)
        await push.parentSignedIn()
        XCTAssertEqual(system.registered, 0)
        XCTAssertTrue(pushCalls().isEmpty)
    }

    func testSigningOutTakesTheTokenBack() async {
        let (push, _) = make()
        await push.parentSignedIn()
        await push.tokenArrived(tokenBytes)
        XCTAssertEqual(pushCalls().count, 1)
        await push.parentSignedOut()
        XCTAssertEqual(pushCalls().count, 2)
        let sent = body(of: pushCalls()[1])
        XCTAssertEqual(sent?["op"] as? String, "unregister")
        XCTAssertEqual(sent?["token"] as? String, tokenText)
        XCTAssertNil(sent?["environment"])
        await push.tokenArrived(tokenBytes)
        XCTAssertEqual(pushCalls().count, 2, "nothing is registered once the parent has signed out")
    }

    func testAServerFailureIsNotAnErrorAndTheNextSignInTriesAgain() async {
        let (push, _) = make(status: 503)
        await push.parentSignedIn()
        await push.tokenArrived(tokenBytes)
        XCTAssertEqual(pushCalls().count, 1)
        StubProtocol.handler = { _ in (200, #"{"ok":true}"#) }
        await push.parentSignedIn()
        XCTAssertEqual(pushCalls().count, 2, "the failed token is sent again")
        await push.parentSignedIn()
        XCTAssertEqual(pushCalls().count, 2, "and once it is accepted it is not sent again")
    }

    func testOnlyAParentGetsPushAndSignOutIsNeverBlocked() async {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy", name: "وكيل")) }
        let system = FakePushSystem()
        let store = SessionStore(api: api, lang: TestLanguage.make(.ar, for: self), push: PushRegistration(api: api, system: system))
        await store.restore()
        await Task.yield()
        XCTAssertEqual(system.asked, 0, "staff are never asked")
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "parent", name: "", school: "", tail: "567")) }
        await store.restore()
        for _ in 0..<50 where system.asked == 0 { await Task.yield() }
        XCTAssertEqual(system.asked, 1, "a parent is asked once signed in")
        StubProtocol.handler = { _ in (500, "") }
        await store.signOut()
        XCTAssertEqual(store.phase, .signedOut)
    }
}
