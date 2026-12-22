import XCTest
@testable import Khotwa

/// The administrator's holidays and change log.
@MainActor
final class AdminToolsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func encoded<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    func testTheHolidaysDecode() throws {
        let list = try decode(HolidayList.self, #"{"holidays":[{"id":"h1","name":"اليوم الوطني","nameEn":"National Day","start":"2026-09-23","end":"2026-09-23"},{"id":"h2","name":"إجازة الشتاء","nameEn":"","start":"2026-12-20","end":"2026-12-24"}]}"#)
        XCTAssertEqual(list.holidays.count, 2)
        XCTAssertEqual(list.holidays[0].nameEn, "National Day")
        XCTAssertEqual(list.holidays[1].end, "2026-12-24")
    }

    func testWhatTheAppSendsForAHoliday() throws {
        let add = try encoded(HolidaySave(id: nil, name: "إجازة", nameEn: "", start: "2026-12-20", end: "2026-12-24"))
        XCTAssertEqual(add["op"] as? String, "save")
        XCTAssertNil(add["id"], "a new holiday has no id")
        let change = try encoded(HolidaySave(id: "h1", name: "إجازة", nameEn: "Break", start: "2026-12-20", end: "2026-12-24"))
        XCTAssertEqual(change["id"] as? String, "h1")
        XCTAssertEqual(change["nameEn"] as? String, "Break")
        let delete = try encoded(HolidayDelete(id: "h1"))
        XCTAssertEqual(delete["op"] as? String, "delete")
        XCTAssertEqual(delete["id"] as? String, "h1")
    }

    func testTheHolidayRulesAreTheWebsites() {
        XCTAssertTrue(HolidayRules.validName("اليوم الوطني"))
        XCTAssertFalse(HolidayRules.validName("ا"), "two characters at least")
        XCTAssertFalse(HolidayRules.validName("   "))
        XCTAssertFalse(HolidayRules.validName(String(repeating: "ا", count: 81)))
        XCTAssertTrue(HolidayRules.validEnglishName(""))
        XCTAssertFalse(HolidayRules.validEnglishName(String(repeating: "a", count: 81)))
        XCTAssertTrue(HolidayRules.validRange(start: "2026-12-20", end: "2026-12-20"), "one day is a holiday")
        XCTAssertTrue(HolidayRules.validRange(start: "2026-12-20", end: "2026-12-24"))
        XCTAssertFalse(HolidayRules.validRange(start: "2026-12-24", end: "2026-12-20"))
        XCTAssertFalse(HolidayRules.validRange(start: "", end: "2026-12-20"))
    }

    func testTheChangeLogPageDecodes() throws {
        let page = try decode(ChangePage.self, #"""
        {"rows":[{"id":"c1","at":"2026-12-15T10:00:00.000Z","day":"2026-12-15","actorId":"u1","actorName":"الوكيل","actorEmail":"d@x.sa","actorRole":"deputy","actorPhone":"",
                  "schoolId":"abc","schoolName":"مدرسة","method":"POST","path":"/api/complaints","op":"reply","action":"/api/complaints:reply","targets":{"id":"c9"},"count":1,"status":200,"channel":"ios","appVersion":"1.2.0"},
                 {"id":"c2","at":"2026-12-15T09:00:00.000Z","day":"2026-12-15","actorId":"u2","actorName":"","actorEmail":"m@x.sa","actorRole":"manager","actorPhone":"",
                  "schoolId":"abc","schoolName":"","method":"POST","path":"/api/data","op":"","action":"/api/data","targets":["damaged"],"count":3,"status":403,"channel":"web","appVersion":""}],
         "next":"2026-12-15T09:00:00.000Z|c2","total":42,"actors":5,"schools":[{"id":"abc","name":"مدرسة"}],"retentionDays":180}
        """#)
        XCTAssertEqual(page.rows.count, 2)
        XCTAssertEqual(page.rows[0].targets.values["id"], "c9")
        XCTAssertEqual(page.rows[1].targets.values, [:], "a damaged targets column still lists the row")
        XCTAssertTrue(page.rows[0].succeeded)
        XCTAssertFalse(page.rows[1].succeeded)
        XCTAssertEqual(page.next, "2026-12-15T09:00:00.000Z|c2")
        XCTAssertEqual(page.retentionDays, 180)
        let last = try decode(ChangePage.self, #"{"rows":[],"next":null,"total":0,"actors":0,"schools":[],"retentionDays":180}"#)
        XCTAssertNil(last.next)
    }

    func testEveryRoleOfTheLogHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(ChangeLogRules.roles.count, 8)
        for role in ChangeLogRules.roles {
            XCTAssertNotEqual(ChangeLogRules.roleName(role, arabic), role, role)
            XCTAssertNotEqual(ChangeLogRules.roleName(role, arabic), ChangeLogRules.roleName(role, english), role)
        }
    }

    func testThePeriodsCountBackFromToday() {
        XCTAssertEqual(ChangeLogRules.fromDay(days: 1), DateText.today())
        XCTAssertEqual(ChangeLogRules.fromDay(days: 7), DateText.day(DateText.addingDays(-6)))
        XCTAssertEqual(ChangeLogRules.fromDay(days: 0), DateText.today(), "never before today's own day")
    }

    func testTheStoreRefusesWhatTheWebsiteWouldRefuse() async {
        let store = AdminToolsStore()
        let a = await store.saveHoliday(id: nil, name: "ا", nameEn: "", start: "2026-12-20", end: "2026-12-24")
        XCTAssertFalse(a, "a name of two characters at least")
        let b = await store.saveHoliday(id: nil, name: "إجازة", nameEn: "", start: "2026-12-24", end: "2026-12-20")
        XCTAssertFalse(b, "the last day before the first")
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
        await store.setDays(3)
        XCTAssertEqual(store.days, 7, "only today, 7 or 30 days")
        await store.setRole("hacker")
        XCTAssertEqual(store.role, "")
    }
}
