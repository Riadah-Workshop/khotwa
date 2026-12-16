import XCTest
@testable import Khotwa

/// «أوراق عدم التفاعل»: the papers, their rules and the class round's marks.
@MainActor
final class PlatformPapersTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func encoded<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    private func paper(_ id: String, name: String = "سالم", status: String = PaperRules.delivered, signed: Int = 0, returned: Int = 0, day: String = "2026-12-07") -> PlatformPaper {
        PlatformPaper(id: id, studentId: "s-" + id, name: name, grade: "الأول", classroom: "أ", deliveredAt: day, status: status, signed: signed, returned: returned, notes: "", revision: 3, updatedAt: "2026-12-07T07:00:00.000Z")
    }

    func testThePapersDecodeWithTheServersRow() throws {
        let list = try decode(PaperList.self, #"""
        {"rows":[{"id":"p1","studentId":"s1","name":"سالم","grade":"الأول","classroom":"أ","deliveredAt":"2026-12-07","status":"سُلّمت","signed":0,"returned":0,"notes":"","revision":1,"updatedAt":"2026-12-07T07:00:00.000Z","actor":"الوكيل"}]}
        """#)
        XCTAssertEqual(list.rows.count, 1)
        XCTAssertEqual(list.rows[0].revision, 1)
        XCTAssertEqual(list.rows[0].status, PaperRules.delivered)
        let saved = try decode(PaperSaved.self, #"{"row":{"id":"p1","studentId":"s1","name":"سالم","grade":"الأول","classroom":"أ","deliveredAt":"2026-12-07","status":"أُعيدت","signed":1,"returned":1,"notes":"تم","revision":2,"updatedAt":"2026-12-08T07:00:00.000Z"}}"#)
        XCTAssertEqual(saved.row.revision, 2)
    }

    func testAnewPaperHasNoIdAndAChangeCarriesItsRevision() throws {
        let new = try encoded(PaperSave(id: nil, revision: nil, studentId: "s1", deliveredAt: "2026-12-07", status: PaperRules.delivered, signed: 0, returned: 0, notes: ""))
        XCTAssertNil(new["id"])
        XCTAssertNil(new["revision"])
        let change = try encoded(PaperSave(id: "p1", revision: 4, studentId: "s1", deliveredAt: "2026-12-07", status: PaperRules.returned, signed: 1, returned: 1, notes: "ملاحظة"))
        XCTAssertEqual(change["id"] as? String, "p1")
        XCTAssertEqual(change["revision"] as? Int, 4)
        XCTAssertEqual(change["status"] as? String, "أُعيدت")
    }

    func testTheStatusMustMatchTheMarks() {
        XCTAssertTrue(PaperRules.consistent(status: PaperRules.delivered, signed: 0, returned: 0))
        XCTAssertTrue(PaperRules.consistent(status: PaperRules.returned, signed: 0, returned: 1))
        XCTAssertFalse(PaperRules.consistent(status: PaperRules.returned, signed: 1, returned: 0), "returned needs the returned mark")
        XCTAssertFalse(PaperRules.consistent(status: PaperRules.signed, signed: 0, returned: 0), "signed needs the signed mark")
        XCTAssertFalse(PaperRules.consistent(status: PaperRules.notReturned, signed: 0, returned: 1), "not returned cannot have the returned mark")
        XCTAssertTrue(PaperRules.consistent(status: PaperRules.followUp, signed: 1, returned: 1))
        XCTAssertFalse(PaperRules.consistent(status: "other", signed: 0, returned: 0))
        XCTAssertFalse(PaperRules.consistent(status: PaperRules.delivered, signed: 2, returned: 0))
    }

    func testEveryStatusHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(PaperRules.statuses.count, 5)
        for status in PaperRules.statuses {
            XCTAssertNotEqual(PaperRules.statusName(status, arabic), PaperRules.statusName(status, english), status)
        }
    }

    func testTheDayMustBeARealOne() {
        XCTAssertTrue(PaperRules.validDay("2026-12-07"))
        XCTAssertFalse(PaperRules.validDay("2026-02-30"))
        XCTAssertFalse(PaperRules.validDay("2026-12-7"))
        XCTAssertFalse(PaperRules.validDay(""))
    }

    func testTheListFilters() {
        let rows = [paper("1", name: "سالم أحمد"), paper("2", name: "خالد", status: PaperRules.returned, signed: 1, returned: 1), paper("3", name: "ليلى", status: PaperRules.followUp)]
        XCTAssertEqual(PaperRules.filter(rows, query: "", status: "", pending: false).count, 3)
        XCTAssertEqual(PaperRules.filter(rows, query: " سالم ", status: "", pending: false).map { $0.id }, ["1"])
        XCTAssertEqual(PaperRules.filter(rows, query: "", status: PaperRules.returned, pending: false).map { $0.id }, ["2"])
        XCTAssertEqual(PaperRules.filter(rows, query: "", status: "", pending: true).map { $0.id }, ["1", "3"], "the ones not brought back")
    }

    func testTheRoundMarksANewPaperAndKeepsWhatWasSavedOnAnOldOne() {
        let new = PaperRules.roundMark(nil, studentId: "s9", day: "2026-12-07", returned: true)
        XCTAssertNil(new.id)
        XCTAssertEqual(new.status, PaperRules.returned)
        XCTAssertEqual(new.returned, 1)
        XCTAssertEqual(new.signed, 0)
        XCTAssertTrue(PaperRules.consistent(status: new.status, signed: new.signed, returned: new.returned))
        let old = PlatformPaper(id: "p1", studentId: "s1", name: "سالم", grade: "الأول", classroom: "أ", deliveredAt: "2026-12-07", status: PaperRules.signed, signed: 1, returned: 0, notes: "اتصلت بالأب", revision: 6, updatedAt: "")
        let back = PaperRules.roundMark(old, studentId: "s1", day: "2026-12-07", returned: false)
        XCTAssertEqual(back.id, "p1")
        XCTAssertEqual(back.revision, 6)
        XCTAssertEqual(back.status, PaperRules.notReturned)
        XCTAssertEqual(back.signed, 1, "the signature stays")
        XCTAssertEqual(back.notes, "اتصلت بالأب")
        XCTAssertTrue(PaperRules.consistent(status: back.status, signed: back.signed, returned: back.returned))
    }

    func testTheStoreNeverSendsAPaperTheWebsiteWouldRefuse() async {
        let store = PapersStore()
        let noStudent = await store.save(PaperSave(id: nil, revision: nil, studentId: "", deliveredAt: "2026-12-07", status: PaperRules.delivered, signed: 0, returned: 0, notes: ""))
        XCTAssertFalse(noStudent)
        let badDay = await store.save(PaperSave(id: nil, revision: nil, studentId: "s1", deliveredAt: "2026-13-40", status: PaperRules.delivered, signed: 0, returned: 0, notes: ""))
        XCTAssertFalse(badDay)
        let mismatch = await store.save(PaperSave(id: nil, revision: nil, studentId: "s1", deliveredAt: "2026-12-07", status: PaperRules.returned, signed: 0, returned: 0, notes: ""))
        XCTAssertFalse(mismatch)
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
    }
}
