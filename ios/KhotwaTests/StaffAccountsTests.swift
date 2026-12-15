import XCTest
@testable import Khotwa

/// The parents' accounts and the absence officers, as Student Affairs manages them.
@MainActor
final class StaffAccountsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func encoded<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    func testTheGrantsDecodeWithTheDatabaseColumnNames() throws {
        let list = try decode(ParentGrantList.self, #"""
        {"grants":[{"phone":"0501234567","student_ids":"[\"a\",\"b\"]","enabled":1,"updated_at":"2026-12-01T07:00:00.000Z"},
                   {"phone":"0507654321","student_ids":"not json","enabled":0,"updated_at":"2026-12-02T07:00:00.000Z"}],
         "schoolName":"مدرسة","portalUrl":"/parent-login","existingParent":false,"lockedUntil":0}
        """#)
        XCTAssertEqual(list.grants.count, 2)
        XCTAssertEqual(list.grants[0].linked, ["a", "b"])
        XCTAssertTrue(list.grants[0].isEnabled)
        XCTAssertEqual(list.grants[1].linked, [], "an unreadable list is no link at all")
        XCTAssertFalse(list.grants[1].isEnabled)
        XCTAssertEqual(list.portalUrl, "/parent-login")
    }

    func testALockIsReadFromAFutureTime() throws {
        let list = try decode(ParentGrantList.self, #"{"grants":[],"schoolName":"","portalUrl":"/parent-login","existingParent":true,"lockedUntil":4102444800000}"#)
        XCTAssertTrue(list.existingParent)
        XCTAssertGreaterThan(list.lockedUntil, Date().timeIntervalSince1970 * 1000)
    }

    func testWhatTheAppSendsForAParentAccount() throws {
        let activate = try encoded(ParentAccountAct(op: "activate", phone: "0501234567", studentIds: ["a"]))
        XCTAssertEqual(activate["op"] as? String, "activate")
        XCTAssertEqual(activate["phone"] as? String, "0501234567")
        XCTAssertEqual(activate["studentIds"] as? [String], ["a"])
        let reset = try encoded(ParentAccountAct(op: "reset", phone: "0501234567", studentIds: nil))
        XCTAssertNil(reset["studentIds"], "only an activation names children")
    }

    func testTheTemporaryPasswordComesOnlyWithANewPassword() throws {
        let created = try decode(ParentAccountDone.self, #"{"ok":true,"linkedExisting":false,"temporaryPassword":"Ab3-xyz"}"#)
        XCTAssertEqual(created.temporaryPassword, "Ab3-xyz")
        let linked = try decode(ParentAccountDone.self, #"{"ok":true,"linkedExisting":true}"#)
        XCTAssertNil(linked.temporaryPassword)
        XCTAssertEqual(linked.linkedExisting, true)
        XCTAssertEqual(try decode(ParentAccountDone.self, #"{"ok":true,"lifted":true}"#).lifted, true)
    }

    func testTheInvitationTextHasTheNumberThePasswordAndTheLink() {
        let text = ParentInvitation.text(phone: "0501234567", password: "Ab3-xyz", portal: "https://khotwa-ksa.com/parent-login")
        XCTAssertTrue(text.contains("الرابط: https://khotwa-ksa.com/parent-login"))
        XCTAssertTrue(text.contains("رقم الجوال: 0501234567"))
        XCTAssertTrue(text.contains("كلمة المرور المؤقتة: Ab3-xyz"))
        XCTAssertTrue(text.contains("لا تشاركها مع أحد"))
    }

    func testTheOfficersDecodeWithAndWithoutALock() throws {
        let list = try decode(AbsenceOfficerList.self, #"""
        {"limit":10,"officers":[
          {"signInLocked":true,"id":"1","name":"أحمد","email":"a@x.sa","active":true,"activated":true,"signedIn":true,"invitation":{"status":"sent","errorCode":"","at":"2026-12-01T07:00:00.000Z"},"grantedBy":"الوكيل","grantedAt":"2026-12-01T07:00:00.000Z"},
          {"id":"2","name":"سعد","email":"s@x.sa","active":false,"activated":false,"signedIn":false,"invitation":{"status":"failed","errorCode":"mail","at":""},"grantedBy":"","grantedAt":"2026-12-02T07:00:00.000Z"}]}
        """#)
        XCTAssertEqual(list.limit, 10)
        XCTAssertNil(list.legacy)
        XCTAssertEqual(list.officers[0].signInLocked, true)
        XCTAssertNil(list.officers[1].signInLocked)
        XCTAssertEqual(list.officers[1].invitation.status, "failed")
        let legacy = try decode(AbsenceOfficerList.self, #"{"officers":[],"limit":10,"legacy":true}"#)
        XCTAssertEqual(legacy.legacy, true)
    }

    func testWhatTheAppSendsForAnOfficer() throws {
        let add = try encoded(OfficerAdd(fullName: "أحمد", email: "a@x.sa"))
        XCTAssertEqual(add["op"] as? String, "add")
        XCTAssertEqual(add["fullName"] as? String, "أحمد")
        let toggle = try encoded(OfficerSetActive(id: "1", active: false))
        XCTAssertEqual(toggle["op"] as? String, "set-active")
        XCTAssertEqual(toggle["active"] as? Bool, false)
        XCTAssertEqual(try encoded(OfficerAct(op: "resend", id: "1"))["op"] as? String, "resend")
        let remove = try encoded(OfficerRemove(id: "1", confirmEmail: "a@x.sa"))
        XCTAssertEqual(remove["op"] as? String, "remove")
        XCTAssertEqual(remove["confirmEmail"] as? String, "a@x.sa")
    }

    func testTheOfficerNameAndEmailFollowTheWebsitesRules() {
        XCTAssertTrue(OfficerRules.validName("أحمد"))
        XCTAssertFalse(OfficerRules.validName("أح"), "three letters at least")
        XCTAssertFalse(OfficerRules.validName("   "))
        XCTAssertFalse(OfficerRules.validName(String(repeating: "ا", count: 151)))
        XCTAssertTrue(OfficerRules.validEmail(" Ahmed@School.SA "))
        XCTAssertEqual(OfficerRules.normalizedEmail(" Ahmed@School.SA "), "ahmed@school.sa")
        XCTAssertFalse(OfficerRules.validEmail("ahmed"))
        XCTAssertFalse(OfficerRules.validEmail("ahmed@school"))
        XCTAssertFalse(OfficerRules.validEmail("@school.sa"))
        XCTAssertFalse(OfficerRules.validEmail("a b@school.sa"))
        XCTAssertFalse(OfficerRules.validEmail("a@@school.sa"))
    }

    func testAnOfficerIsNotRemovedUnlessTheTypedEmailMatches() async {
        let store = AccountsStore()
        let officer = AbsenceOfficer(id: "1", name: "أحمد", email: "a@x.sa", active: true, signInLocked: nil, activated: true, signedIn: true,
                                     invitation: OfficerInvitation(status: "sent", errorCode: "", at: ""), grantedBy: "", grantedAt: "")
        let removed = await store.removeOfficer(officer, typedEmail: "someone@else.sa")
        XCTAssertFalse(removed, "a wrong e-mail never reaches the server")
        XCTAssertNil(store.actionError)
    }

    func testAnInvalidOfficerIsNeverSent() async {
        let store = AccountsStore()
        let added = await store.addOfficer(name: "أ", email: "bad")
        XCTAssertFalse(added)
        XCTAssertNil(store.busyOfficer)
    }

    func testAParentActionNeedsANumber() async {
        let store = AccountsStore()
        let done = await store.actOnParent("reset", phone: "")
        XCTAssertFalse(done)
        let unknown = await store.actOnParent("delete", phone: "0501234567")
        XCTAssertFalse(unknown, "an operation the route does not have is never sent")
        XCTAssertNil(store.credential)
    }
}
