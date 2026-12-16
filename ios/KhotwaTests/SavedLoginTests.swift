import XCTest
@testable import Khotwa

/// A vault held in memory: the real one needs a face (or a finger) in front of a phone.
final class FakeVault: LoginVault {
    var kind: BiometryKind = .face
    var saved: SavedLogin?
    var loadError: LoginVaultError?
    var reasons: [String] = []

    var biometryKind: BiometryKind { kind }
    var hasSavedLogin: Bool { saved != nil }

    func save(_ login: SavedLogin) throws { saved = login }

    func load(reason: String) async throws -> SavedLogin {
        reasons.append(reason)
        if let error = loadError {
            if error == .missing { saved = nil }
            throw error
        }
        guard let saved = saved else { throw LoginVaultError.missing }
        return saved
    }

    func forget() { saved = nil }
}

/// Face ID sign-in: what is saved and when, the one-look sign-in, and the cases where nothing is saved or the saved details are dropped.
@MainActor
final class SavedLoginTests: XCTestCase {
    private var lang = LanguageStore()
    private let vault = FakeVault()

    private func makeStore() -> SessionStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = SessionStore(api: api, lang: lang)
        store.enableSavedLogin(vault)
        return store
    }

    private func signInRequests() -> Int {
        StubProtocol.seen.filter { $0.url?.path == "/api/app/session" && $0.httpMethod == "POST" }.count
    }

    func testSignInWithRememberKeepsTheDetailsBehindFaceID() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "parent", name: "", school: "", tail: "567")) }
        let store = makeStore()
        XCTAssertFalse(store.hasSavedLogin)
        await store.signIn(identifier: " 0501234567 ", password: "secret", remember: true)
        XCTAssertEqual(vault.saved, SavedLogin(identifier: "0501234567", password: "secret"))
        XCTAssertTrue(store.hasSavedLogin)
    }

    func testSignInWithoutRememberForgetsWhatWasSavedBefore() async {
        vault.saved = SavedLogin(identifier: "old@school.sa", password: "old")
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        XCTAssertTrue(store.hasSavedLogin)
        await store.signIn(identifier: "new@school.sa", password: "new", remember: false)
        XCTAssertNil(vault.saved)
        XCTAssertFalse(store.hasSavedLogin)
    }

    func testNothingIsSavedOnAPhoneWithoutFaceIDOrTouchID() async {
        vault.kind = .none
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        XCTAssertEqual(store.biometryKind, .none)
        await store.signIn(identifier: "a@b.c", password: "secret", remember: true)
        XCTAssertNil(vault.saved)
        XCTAssertFalse(store.hasSavedLogin)
    }

    func testAWrongPasswordSavesNothing() async {
        StubProtocol.handler = { _ in (401, #"{"code":"invalid_credentials"}"#) }
        let store = makeStore()
        await store.signIn(identifier: "a@b.c", password: "wrong", remember: true)
        XCTAssertNil(vault.saved)
    }

    func testTheDetailsAreSavedOnlyAfterTheAccountIsChosen() async {
        StubProtocol.handler = { request in
            if request.url?.path == "/api/app/session/choose" { return (200, Fixtures.ready(role: "parent", tail: "567")) }
            return (200, Fixtures.choose)
        }
        let store = makeStore()
        await store.signIn(identifier: "a@b.c", password: "secret", remember: true)
        guard case .choosing(let accounts) = store.phase else { return XCTFail("expected the list") }
        XCTAssertNil(vault.saved, "still choosing: nothing is saved yet")
        await store.choose(accounts[0])
        XCTAssertEqual(vault.saved, SavedLogin(identifier: "a@b.c", password: "secret"))
    }

    func testGoingBackFromTheAccountListSavesNothing() async {
        StubProtocol.handler = { _ in (200, Fixtures.choose) }
        let store = makeStore()
        await store.signIn(identifier: "a@b.c", password: "secret", remember: true)
        await store.cancelChoice()
        XCTAssertNil(vault.saved)
        XCTAssertTrue(store.skipAutomaticBiometrics)
    }

    func testTheSystemAdministratorsDetailsAreNeverSaved() async {
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "main_admin", name: "مدير النظام", school: "")) }
        let store = makeStore()
        await store.signIn(identifier: "admin@school.sa", password: "secret", remember: true)
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .mainAdmin)
        XCTAssertNil(vault.saved, "even with «save my details» chosen, nothing of the administrator is kept")
    }

    func testAnOlderServersAdministratorAnswerSavesNothingEither() async {
        StubProtocol.handler = { _ in (200, Fixtures.unsupported) }
        let store = makeStore()
        await store.signIn(identifier: "admin@school.sa", password: "secret", remember: true)
        XCTAssertEqual(store.phase, .unsupported("main_admin"))
        XCTAssertNil(vault.saved)
    }

    func testFaceIDSignsInWithTheSavedDetailsInOneStep() async {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "secret")
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.signInWithBiometrics()
        guard case .signedIn(let account) = store.phase else { return XCTFail("not signed in") }
        XCTAssertEqual(account.kind, .deputy)
        XCTAssertEqual(signInRequests(), 1)
        XCTAssertEqual(vault.reasons.count, 1)
        XCTAssertEqual(vault.saved, SavedLogin(identifier: "a@b.c", password: "secret"), "the details stay saved for the next time")
    }

    func testACancelledFaceCheckSignsNothingInAndSaysNothing() async {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "secret")
        vault.loadError = .cancelled
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.signInWithBiometrics()
        XCTAssertEqual(signInRequests(), 0)
        XCTAssertNil(store.errorText)
        XCTAssertNotNil(vault.saved)
    }

    func testAChangedPasswordDropsTheSavedDetails() async {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "old")
        StubProtocol.handler = { _ in (401, #"{"code":"invalid_credentials"}"#) }
        let store = makeStore()
        await store.signInWithBiometrics()
        XCTAssertNil(vault.saved)
        XCTAssertFalse(store.hasSavedLogin)
        XCTAssertNotNil(store.errorText)
    }

    func testChangedFacesEmptyTheVaultAndAskForThePassword() async {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "secret")
        vault.loadError = .missing
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.signInWithBiometrics()
        XCTAssertEqual(signInRequests(), 0)
        XCTAssertFalse(store.hasSavedLogin)
        XCTAssertNotNil(store.errorText)
    }

    func testTheAutomaticCheckRunsAfterASessionEndsButNotAfterSigningOut() async {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "secret")
        StubProtocol.handler = { _ in (200, Fixtures.ready(role: "deputy")) }
        let store = makeStore()
        await store.restore()
        await store.signOut()
        XCTAssertTrue(store.skipAutomaticBiometrics)
        await store.signInWithBiometrics(automatic: true)
        XCTAssertEqual(signInRequests(), 0, "just signed out on purpose: Face ID does not sign back in by itself")
        XCTAssertEqual(store.phase, .signedOut)

        // The person signs in again, then the session ends while the app is open: now the check opens by itself, once.
        await store.signIn(identifier: "a@b.c", password: "secret", remember: true)
        store.sessionEnded()
        XCTAssertFalse(store.skipAutomaticBiometrics)
        await store.signInWithBiometrics(automatic: true)
        XCTAssertEqual(signInRequests(), 2)
        XCTAssertTrue(store.skipAutomaticBiometrics)
        await store.signInWithBiometrics(automatic: true)
        XCTAssertEqual(signInRequests(), 2, "after the automatic check ran, it does not repeat until a session ends")
    }

    func testForgettingTheSavedAccountEmptiesTheVault() {
        vault.saved = SavedLogin(identifier: "a@b.c", password: "secret")
        let store = makeStore()
        XCTAssertTrue(store.hasSavedLogin)
        store.forgetSavedLogin()
        XCTAssertNil(vault.saved)
        XCTAssertFalse(store.hasSavedLogin)
    }
}
