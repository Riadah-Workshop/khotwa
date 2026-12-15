import XCTest
@testable import Khotwa

/// Activity approvals, the school's side: what is read and sent, and the website's price and form rules.
@MainActor
final class ActivityOffersTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func json<T: Encodable>(_ value: T) throws -> [String: Any] {
        (try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any]) ?? [:]
    }

    func testTheOfferOfATripDecodes() throws {
        let state = try decode(ActivityOfferState.self, #"""
        {"today":"2026-12-15","offer":{"id":"o1","tripId":"t1","kind":"trip","title":"رحلة المتحف","destination":"المتحف","date":"2026-12-30","meetingTime":"07:00","departureTime":"07:30","returnTime":"12:00","supervisor":"أ. خالد","details":"","bring":"ماء","priceHalalas":4550,"paymentNote":"نقدًا","replyBy":"2026-12-25","status":"open","sentAt":"2026-12-15T08:00:00.000Z"},
         "remindedToday":false,"counts":{"total":3,"pending":1,"approved":1,"declined":1,"price":1,"type":0,"other":0},
         "answers":[{"id":"a1","studentId":"s1","studentName":"حسن","grade":"الأول","classroom":"أ","answer":"declined","declineKind":"price","declineNote":"","answeredAt":"2026-12-15T09:00:00.000Z"}]}
        """#)
        XCTAssertEqual(state.offer?.priceHalalas, 4550)
        XCTAssertEqual(state.counts.price, 1)
        XCTAssertEqual(state.answers[0].declineKind, "price")
        let none = try decode(ActivityOfferState.self, #"{"today":"2026-12-15","offer":null,"counts":{"total":0,"pending":0,"approved":0,"declined":0,"price":0,"type":0,"other":0},"answers":[]}"#)
        XCTAssertNil(none.offer)
        XCTAssertEqual(try decode(ActivityOfferDone.self, #"{"ok":true,"id":"o1","sent":28,"noPhone":2,"notified":true}"#).sent, 28)
        XCTAssertEqual(try decode(ActivityOfferDone.self, #"{"ok":true,"reminded":5,"notified":false}"#).reminded, 5)
    }

    func testTheBodiesAreTheRoutes() throws {
        let send = try json(ActivityOfferSend(tripId: "t1", price: "45.5", paymentNote: "نقدًا", bring: "ماء", replyBy: "2026-12-25"))
        XCTAssertEqual(send["op"] as? String, "send")
        XCTAssertEqual(send["tripId"] as? String, "t1")
        XCTAssertEqual(send["price"] as? String, "45.5")
        XCTAssertEqual(send["replyBy"] as? String, "2026-12-25")
        let remind = try json(ActivityOfferCommand(op: "remind", offerId: "o1"))
        XCTAssertEqual(remind["op"] as? String, "remind")
        XCTAssertEqual(remind["offerId"] as? String, "o1")
    }

    /// The website's own answers (`priceHalalas`); scripts/test-ios-app.mjs runs the same inputs through it. -1 is «not a price».
    private let priceVectors: [(String, Int)] = [
        ("", 0),
        ("0", 0),
        ("45", 4500),
        ("45.5", 4550),
        ("45.50", 4550),
        ("45.555", -1),
        ("٤٥٫٥", 4550),
        ("5000", 500000),
        ("5000.01", -1),
        ("5001", -1),
        ("12345", -1),
        ("-5", -1),
        ("abc", -1),
        (" 7 ", 700),
        ("0.1", 10),
        ("۴۵", -1),
        ("1e3", -1),
        (".5", -1),
        ("5.", -1),
    ]

    func testThePriceIsTheWebsitesOwn() {
        for (text, expected) in priceVectors { XCTAssertEqual(ActivityOfferRules.halalas(text) ?? -1, expected, text) }
    }

    func testThePriceIsWrittenAsTheWebsiteWritesIt() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(ActivityOfferRules.price(0, arabic), "مجاني")
        XCTAssertEqual(ActivityOfferRules.price(0, english), "Free")
        XCTAssertEqual(ActivityOfferRules.price(4500, arabic), "45 ريال")
        XCTAssertEqual(ActivityOfferRules.price(4550, arabic), "45.50 ريال")
        XCTAssertEqual(ActivityOfferRules.price(4550, english), "45.50 SAR")
        XCTAssertEqual(ActivityOfferRules.price(5, arabic), "0.05 ريال")
    }

    func testTheFormIsRefusedWhereTheServerWouldRefuseIt() {
        func problem(_ price: String = "", note: String = "", bring: String = "", reply: String = "") -> String? {
            ActivityOfferRules.problem(price: price, paymentNote: note, bring: bring, replyBy: reply, today: "2026-12-15", eventDate: "2026-12-30", arabic: true)
        }
        XCTAssertNil(problem())
        XCTAssertNil(problem("45", reply: "2026-12-15"))
        XCTAssertNil(problem("45", reply: "2026-12-30"))
        XCTAssertNotNil(problem("45.555"))
        XCTAssertNotNil(problem(note: String(repeating: "ا", count: 301)))
        XCTAssertNotNil(problem(bring: String(repeating: "ا", count: 501)))
        XCTAssertNil(problem(note: String(repeating: "ا", count: 300), bring: String(repeating: "ا", count: 500)))
        XCTAssertNotNil(problem(reply: "2026-12-14"), "before today")
        XCTAssertNotNil(problem(reply: "2026-12-31"), "after the activity")
    }

    func testOnlyAnOpenTripBeingPlannedBeforeItsDayCanBeSent() {
        func trip(_ status: String?, _ execution: String?, _ day: String) -> StaffTrip {
            StaffTrip(id: "t", kind: "trip", title: "رحلة", destination: nil, eventDate: day, meetingTime: "07:00", departureTime: nil, returnTime: "12:00", supervisor: "أ", details: nil, status: status, executionStatus: execution, revision: 1, createdAt: nil, actor: nil)
        }
        XCTAssertTrue(ActivityOfferRules.canSend(trip("open", "planning", "2026-12-16"), today: "2026-12-15"))
        XCTAssertFalse(ActivityOfferRules.canSend(trip("open", "planning", "2026-12-15"), today: "2026-12-15"), "the day itself is too late")
        XCTAssertFalse(ActivityOfferRules.canSend(trip("closed", "planning", "2026-12-16"), today: "2026-12-15"))
        XCTAssertFalse(ActivityOfferRules.canSend(trip("open", "completed", "2026-12-16"), today: "2026-12-15"))
    }

    func testEveryDeclineReasonHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for kind in ActivityOfferRules.declineKinds { XCTAssertNotEqual(ActivityOfferRules.declineName(kind, arabic), ActivityOfferRules.declineName(kind, english), kind) }
    }

    func testTheStoreSendsNothingWithABadPrice() async {
        let store = TripStore()
        let sent = await store.sendOffer(ActivityOfferSend(tripId: "t", price: "abc", paymentNote: "", bring: "", replyBy: ""))
        XCTAssertNil(sent)
        let other = await store.commandOffer("delete", offerId: "o", tripId: "t")
        XCTAssertNil(other)
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
    }
}
