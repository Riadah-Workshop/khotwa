import XCTest
@testable import Khotwa

/// The system administrator's console in the app: the schools and the accounts of every school.
@MainActor
final class AdminTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func encoded<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    private let overview = #"""
    {"schools":[{"id":"abc123def456","code":"DEMO-1","name":"مدرسة التجربة","region":"riyadh","city":"riyadh","stage":"elementary","active":1,"created_at":"2026-09-01T07:00:00.000Z","studentCount":120,"deputyCount":3},
                {"id":"0123456789ab","code":"OLD","name":"مدرسة قديمة","region":null,"city":null,"stage":null,"active":0,"created_at":"2026-01-01T07:00:00.000Z","studentCount":0,"deputyCount":0}],
     "accounts":[{"id":"u1","school_id":"abc123def456","email":"deputy@x.sa","full_name":"الوكيل","role":"deputy","active":1,"created_at":"2026-09-02T07:00:00.000Z","activated_at":"2026-09-03T07:00:00.000Z","password_set_at":"2026-09-03T07:00:00.000Z","first_login_at":"2026-09-04T07:00:00.000Z","invited_at":"2026-09-02T07:00:00.000Z","invitation_status":"sent","invitation_error_code":null,"email_accepted_at":null,"email_delivered_at":null,"invitation_expires_at":null,"signInLocked":true},
                 {"id":"u2","school_id":"abc123def456","email":"m@x.sa","full_name":"المدير","role":"manager","active":1,"created_at":"2026-09-02T07:00:00.000Z","activated_at":null,"first_login_at":null,"invited_at":"2026-09-02T07:00:00.000Z","invitation_status":"failed","invitation_error_code":"mail","invitation_expires_at":"2026-09-09T07:00:00.000Z","signInLocked":false}],
     "legacyStudents":5,"adminEmail":"admin@x.sa"}
    """#

    func testTheConsoleDecodesWithTheDatabaseColumnNames() throws {
        let value = try decode(AdminOverview.self, overview)
        XCTAssertEqual(value.schools.count, 2)
        XCTAssertEqual(value.schools[0].studentCount, 120)
        XCTAssertEqual(value.schools[0].deputyCount, 3)
        XCTAssertTrue(value.schools[0].isActive)
        XCTAssertFalse(value.schools[1].isActive)
        XCTAssertNil(value.schools[1].stage, "an old school may have no stage or place")
        XCTAssertEqual(value.accounts[0].fullName, "الوكيل")
        XCTAssertEqual(value.accounts[0].schoolId, "abc123def456")
        XCTAssertEqual(value.accounts[0].signInLocked, true)
        XCTAssertTrue(value.accounts[0].activated)
        XCTAssertFalse(value.accounts[1].activated)
        XCTAssertEqual(value.legacyStudents, 5)
    }

    func testAnAccountsStateIsSaidTheWayTheConsoleSaysIt() throws {
        let value = try decode(AdminOverview.self, overview)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(AdminLabels.state(value.accounts[0], english).text, "Active")
        XCTAssertEqual(AdminLabels.state(value.accounts[1], english).text, "Invitation not sent")
        XCTAssertEqual(AdminLabels.state(value.accounts[1], english).tone, .red)
    }

    func testEveryStageAndRoleHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for stage in AdminLabels.stages {
            XCTAssertNotEqual(AdminLabels.stage(stage, arabic), AdminLabels.stage(stage, english), stage)
        }
        for role in ["deputy", "manager", "absence_officer"] {
            XCTAssertNotEqual(AdminLabels.role(role, arabic), AdminLabels.role(role, english), role)
        }
        XCTAssertEqual(AdminLabels.stage(nil, english), "Other / All stages")
    }

    func testEachRoleHasItsOwnCreateOperation() {
        XCTAssertEqual(AdminLabels.createOp("deputy"), "create-deputy")
        XCTAssertEqual(AdminLabels.createOp("manager"), "create-manager")
        XCTAssertEqual(AdminLabels.createOp("absence_officer"), "create-absence-officer")
    }

    func testEveryCommandIsOpAndData() throws {
        let edit = try encoded(AdminCommand(op: "edit-school", data: AdminEditSchool(id: "abc123def456", name: "مدرسة", code: "DEMO-1", active: false, region: "riyadh", city: "riyadh", stage: "general")))
        XCTAssertEqual(edit["op"] as? String, "edit-school")
        let data = edit["data"] as? [String: Any]
        XCTAssertEqual(data?["active"] as? Bool, false)
        XCTAssertEqual(data?["code"] as? String, "DEMO-1")
        let create = try encoded(AdminCommand(op: "create-manager", data: AdminCreateAccount(schoolId: "abc123def456", fullName: "المدير", email: "m@x.sa")))
        XCTAssertEqual((create["data"] as? [String: Any])?["email"] as? String, "m@x.sa")
        let unlock = try encoded(AdminCommand(op: "unlock-signin", data: AdminAccountId(id: "u1")))
        XCTAssertEqual((unlock["data"] as? [String: Any])?["id"] as? String, "u1")
        let byName = try encoded(AdminCommand(op: "unlock-signin", data: AdminUnlockIdentifier(identifier: "0501234567")))
        XCTAssertEqual((byName["data"] as? [String: Any])?["identifier"] as? String, "0501234567")
    }

    func testTheSchoolCodeRule() {
        XCTAssertTrue(AdminRules.validCode("DEMO-1"))
        XCTAssertTrue(AdminRules.validCode("AB"))
        XCTAssertFalse(AdminRules.validCode("A"), "two characters at least")
        XCTAssertFalse(AdminRules.validCode(String(repeating: "A", count: 26)))
        XCTAssertFalse(AdminRules.validCode("demo"), "capital letters only")
        XCTAssertFalse(AdminRules.validCode("DE MO"))
        XCTAssertFalse(AdminRules.validCode("مدرسة"))
    }

    func testTheLocationsAreRegionsWithCitiesAndAValidPairIsKnown() {
        XCTAssertEqual(SaudiLocations.regions.count, 13)
        XCTAssertTrue(SaudiLocations.valid(region: "riyadh", city: "riyadh"))
        XCTAssertFalse(SaudiLocations.valid(region: "riyadh", city: "jeddah"), "a city of another region")
        XCTAssertFalse(SaudiLocations.valid(region: "nowhere", city: "riyadh"))
        XCTAssertFalse(SaudiLocations.valid(region: "riyadh", city: ""))
        for region in SaudiLocations.regions {
            XCTAssertFalse(region.cities.isEmpty, region.id)
            XCTAssertEqual(Set(region.cities.map { $0.id }).count, region.cities.count, "city ids are unique in " + region.id)
        }
    }

    func testTheStoreSendsNothingThatTheWebsiteWouldRefuse() async {
        let store = AdminStore()
        let a = await store.createSchool(name: "ab", region: "riyadh", city: "riyadh", stage: "general")
        XCTAssertFalse(a, "a name of three letters at least")
        let b = await store.createSchool(name: "مدرسة", region: "riyadh", city: "jeddah", stage: "general")
        XCTAssertFalse(b, "the city must be of the region")
        let c = await store.createSchool(name: "مدرسة", region: "riyadh", city: "riyadh", stage: "college")
        XCTAssertFalse(c, "a stage the website does not have")
        let d = await store.createAccount(role: "owner", schoolId: "abc123def456", fullName: "أحمد", email: "a@x.sa")
        XCTAssertFalse(d)
        let e = await store.createAccount(role: "deputy", schoolId: "abc123def456", fullName: "أحمد", email: "bad")
        XCTAssertFalse(e)
        let f = await store.unlock(identifier: "ab")
        XCTAssertFalse(f)
        XCTAssertNil(store.busy)
        XCTAssertNil(store.actionError)
    }
}
