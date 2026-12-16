import XCTest
@testable import Khotwa

/// School visitors: what is read and sent, and the website's rules.
@MainActor
final class VisitorsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func json<T: Encodable>(_ value: T) throws -> [String: Any] {
        (try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any]) ?? [:]
    }

    private func visit(_ id: String, status: String = "waiting", name: String = "زائر") -> Visit {
        Visit(id: id, name: name, phone: "0501234567", reason: "سؤال عن طالب", target: "", hasChild: 0, childName: "", childClass: "", status: status, createdAt: "2026-12-15T07:00:00.000Z", enteredAt: "", meetingAt: "", leftAt: "", notes: "", studentId: "", revision: 1, source: "gate", details: "")
    }

    func testTheListDecodesWithTheServersRows() throws {
        let list = try decode(VisitList.self, #"""
        {"visits":[{"id":"v1","name":"أبو سالم","phone":"0501234567","reason":"سؤال عن طالب","target":"","hasChild":1,"childName":"سالم","childClass":"الثالث أ","details":"","status":"waiting","createdAt":"2026-12-15T07:00:00.000Z","enteredAt":"","meetingAt":"","leftAt":"","notes":"","studentId":"","revision":1,"source":"portal"}],
         "truncated":false,"portal":{"exists":true,"enabled":true,"rotatedAt":""},"portalUrl":"https://example.com/visit?k=abc","portalPath":"/visit?k=abc"}
        """#)
        XCTAssertEqual(list.visits.count, 1)
        XCTAssertTrue(list.visits[0].hasChildFlag)
        XCTAssertEqual(list.portal?.enabled, true)
        XCTAssertEqual(try decode(VisitCount.self, #"{"waiting":4}"#).waiting, 4)
        let events = try decode(VisitEvents.self, #"{"events":[{"id":"e1","at":"2026-12-15T07:00:00.000Z","actor":"الوكيل","summary":"سُجل الزائر عند البوابة"}]}"#)
        XCTAssertEqual(events.events[0].summary, "سُجل الزائر عند البوابة")
    }

    func testAVisitorAtTheGateIsSentWithTheCreateOperation() throws {
        let body = try json(VisitCreate(id: "v1", name: "أحمد", phone: "0501234567", reason: "مقابلة معلم", target: "أ. خالد", hasChild: true, childName: "سالم", childClass: "الثالث"))
        XCTAssertEqual(body["op"] as? String, "create")
        XCTAssertEqual(body["hasChild"] as? Bool, true)
        XCTAssertEqual(body["id"] as? String, "v1")
        XCTAssertEqual(body["reason"] as? String, "مقابلة معلم")
    }

    func testAnUpdateSendsOnlyWhatChanged() throws {
        let step = try json(VisitUpdate(id: "v1", revision: 3, status: "inside"))
        XCTAssertEqual(step["op"] as? String, "update")
        XCTAssertEqual(step["revision"] as? Int, 3)
        XCTAssertEqual(step["status"] as? String, "inside")
        XCTAssertNil(step["notes"])
        XCTAssertNil(step["studentId"])
        let notes = try json(VisitUpdate(id: "v1", revision: 3, status: nil, notes: "ملاحظة", studentId: ""))
        XCTAssertNil(notes["status"])
        XCTAssertEqual(notes["studentId"] as? String, "", "an empty student removes the match")
    }

    func testAVisitOnlyMovesForward() {
        XCTAssertEqual(VisitRules.next("waiting"), ["inside", "cancelled"])
        XCTAssertEqual(VisitRules.next("inside"), ["met", "left"])
        XCTAssertEqual(VisitRules.next("met"), ["left"])
        XCTAssertTrue(VisitRules.next("left").isEmpty)
        XCTAssertTrue(VisitRules.next("cancelled").isEmpty)
        XCTAssertTrue(VisitRules.canMove("waiting", "inside"))
        XCTAssertFalse(VisitRules.canMove("met", "inside"))
        XCTAssertFalse(VisitRules.canMove("waiting", "left"))
        XCTAssertEqual(VisitRules.stepTarget("waiting"), "inside")
        XCTAssertNil(VisitRules.stepTarget("left"))
    }

    func testEveryStatusAndStepHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(VisitRules.statuses.count, 5)
        for status in VisitRules.statuses { XCTAssertNotEqual(VisitRules.statusName(status, arabic), VisitRules.statusName(status, english), status) }
        for target in ["inside", "met", "left", "cancelled"] { XCTAssertNotEqual(VisitRules.actionName(to: target, arabic), VisitRules.actionName(to: target, english), target) }
        XCTAssertEqual(VisitRules.reasons.count, VisitRules.reasonsEnglish.count)
        XCTAssertEqual(VisitRules.reasonName(VisitRules.reasons[0], english), VisitRules.reasonsEnglish[0])
        XCTAssertEqual(VisitRules.reasonName(VisitRules.reasons[0], arabic), VisitRules.reasons[0])
    }

    /// The same inputs are checked against the website's `visitorPhone` by scripts/test-ios-app.mjs.
    private let phoneVectors: [(String, String)] = [
        ("0501234567", "0501234567"),
        ("501234567", "0501234567"),
        ("+966 50 123 4567", "0501234567"),
        ("00966501234567", "0501234567"),
        ("٠٥٠١٢٣٤٥٦٧", "0501234567"),
        ("۰۵۰۱۲۳۴۵۶۷", "0501234567"),
        ("(050) 123-4567", "0501234567"),
        ("447911123456", "447911123456"),
        ("0123456789", ""),
        ("12345", ""),
        ("abc", ""),
        ("", ""),
    ]

    func testThePhoneIsTheWebsitesOwn() {
        for (raw, expected) in phoneVectors { XCTAssertEqual(VisitRules.phone(raw), expected, raw) }
    }

    func testTheGateFormNeedsANameAReasonAndAChildNameWhenThereIsAChild() {
        XCTAssertNil(VisitRules.createProblem(name: "أحمد", phone: "", reason: VisitRules.reasons[0], hasChild: false, childName: "", arabic: true), "a number is not needed at the gate")
        XCTAssertNil(VisitRules.createProblem(name: "أحمد", phone: "0501234567", reason: VisitRules.reasons[7], hasChild: true, childName: "سالم", arabic: true))
        XCTAssertNotNil(VisitRules.createProblem(name: "أ", phone: "", reason: VisitRules.reasons[0], hasChild: false, childName: "", arabic: true))
        XCTAssertNotNil(VisitRules.createProblem(name: "أحمد", phone: "12345", reason: VisitRules.reasons[0], hasChild: false, childName: "", arabic: true), "a written number must be a number")
        XCTAssertNotNil(VisitRules.createProblem(name: "أحمد", phone: "", reason: "سبب آخر", hasChild: false, childName: "", arabic: true))
        XCTAssertNotNil(VisitRules.createProblem(name: "أحمد", phone: "", reason: VisitRules.reasons[0], hasChild: true, childName: "س", arabic: true))
    }

    func testTheChipsCountEachStatus() {
        let rows = [visit("1"), visit("2", status: "inside"), visit("3", status: "waiting"), visit("4", status: "left")]
        XCTAssertEqual(VisitRules.filter(rows, status: "").count, 4)
        XCTAssertEqual(VisitRules.filter(rows, status: "waiting").map { $0.id }, ["1", "3"])
        XCTAssertEqual(VisitRules.count(rows, status: "cancelled"), 0)
    }

    func testTheCsvQuotesAndDisarmsFormulas() {
        XCTAssertEqual(VisitRules.csvQuote("عادي"), "\"عادي\"")
        XCTAssertEqual(VisitRules.csvQuote("قال \"نعم\""), "\"قال \"\"نعم\"\"\"")
        XCTAssertEqual(VisitRules.csvQuote("=HYPERLINK(1)"), "\"'=HYPERLINK(1)\"")
        XCTAssertEqual(VisitRules.csvQuote("-5"), "\"'-5\"")
        let english = TestLanguage.make(.en, for: self)
        let text = VisitRules.csv([visit("1", name: "=bad")], english)
        XCTAssertTrue(text.hasPrefix("\u{FEFF}\"Visitor\""))
        XCTAssertTrue(text.contains("\"'=bad\""))
        XCTAssertEqual(text.components(separatedBy: "\r\n").count, 2)
    }

    func testTheStoreRefusesWhatTheServerWouldRefuse() async {
        let store = VisitorsStore()
        let badStatus = await store.update(VisitUpdate(id: "v1", revision: 1, status: "gone"))
        XCTAssertFalse(badStatus)
        let longNotes = await store.update(VisitUpdate(id: "v1", revision: 1, status: nil, notes: String(repeating: "ا", count: 3001), studentId: nil))
        XCTAssertFalse(longNotes)
        let badPortal = await store.portal("portal-delete")
        XCTAssertFalse(badPortal)
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
        await store.setPeriod(from: "2026-12-20", to: "2026-12-10")
        XCTAssertEqual(store.from, DateText.today(), "an upside-down period changes nothing")
    }
}
