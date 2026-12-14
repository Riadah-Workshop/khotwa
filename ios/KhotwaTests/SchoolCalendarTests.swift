import XCTest
@testable import Khotwa

final class SchoolCalendarTests: XCTestCase {
    private let midYear = LeaveHoliday(name: "إجازة منتصف العام الدراسي", nameEn: "Mid-year break", start: "2027-01-08", end: "2027-01-16")

    func testFridayAndSaturdayAreTheWeekend() {
        XCTAssertTrue(SchoolCalendar.isWeekend("2026-12-11"))  // Friday
        XCTAssertTrue(SchoolCalendar.isWeekend("2026-12-12"))  // Saturday
        XCTAssertFalse(SchoolCalendar.isWeekend("2026-12-13")) // Sunday
        XCTAssertFalse(SchoolCalendar.isWeekend("2026-12-10")) // Thursday
    }

    func testAHolidayCoversItsFirstAndLastDayAndEverythingBetween() {
        XCTAssertNotNil(SchoolCalendar.holiday(on: "2027-01-08", in: [midYear]))
        XCTAssertNotNil(SchoolCalendar.holiday(on: "2027-01-12", in: [midYear]))
        XCTAssertNotNil(SchoolCalendar.holiday(on: "2027-01-16", in: [midYear]))
        XCTAssertNil(SchoolCalendar.holiday(on: "2027-01-07", in: [midYear]))
        XCTAssertNil(SchoolCalendar.holiday(on: "2027-01-17", in: [midYear]))
    }

    func testASchoolDayIsNeitherAWeekendNorAHoliday() {
        XCTAssertTrue(SchoolCalendar.isSchoolDay("2026-12-10", holidays: [midYear]))
        XCTAssertFalse(SchoolCalendar.isSchoolDay("2026-12-11", holidays: [midYear]))
        XCTAssertFalse(SchoolCalendar.isSchoolDay("2027-01-10", holidays: [midYear])) // a Sunday inside the break
        XCTAssertTrue(SchoolCalendar.isSchoolDay("2027-01-17", holidays: [midYear]))  // classes resume
        XCTAssertTrue(SchoolCalendar.isSchoolDay("2027-01-10", holidays: []))
    }
}
