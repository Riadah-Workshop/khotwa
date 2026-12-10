import XCTest
@testable import Khotwa

final class DateTextTests: XCTestCase {
    func testDayFormatIsTheServersFormat() {
        let date = DateText.date(fromDay: "2026-12-10")
        XCTAssertNotNil(date)
        XCTAssertEqual(DateText.day(date!), "2026-12-10")
    }

    func testIsoTextKeepsItsDay() {
        // 21:30 UTC on the 9th is already the 10th in Riyadh, but the server writes school days itself: the first ten characters are the day.
        XCTAssertEqual(DateText.day(DateText.date(fromDay: "2026-12-09T21:30:00.000Z")!), "2026-12-09")
    }

    func testBadTextIsReturnedAsItIs() {
        XCTAssertEqual(DateText.long("soon", .en), "soon")
        XCTAssertNil(DateText.date(fromDay: "x"))
    }

    func testLongFormatsInBothLanguages() {
        XCTAssertTrue(DateText.long("2026-12-10", .en).contains("Thu"))
        XCTAssertTrue(DateText.long("2026-12-10", .en).contains("10"))
        XCTAssertFalse(DateText.long("2026-12-10", .ar).isEmpty)
    }

    func testAddingDays() {
        let start = DateText.date(fromDay: "2026-12-10")!
        XCTAssertEqual(DateText.day(DateText.addingDays(30, to: start)), "2027-01-09")
        XCTAssertEqual(DateText.day(DateText.addingDays(-6, to: start)), "2026-12-04")
    }
}
