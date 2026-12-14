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

    func testClockTimesAreParsedStrictly() {
        XCTAssertEqual(SchoolCalendar.minutes("08:30"), 510)
        XCTAssertEqual(SchoolCalendar.minutes("00:00"), 0)
        XCTAssertEqual(SchoolCalendar.minutes("23:59"), 1439)
        for bad in ["8:30", "24:00", "12:60", "12:30:00", "", "ab:cd", "1230"] { XCTAssertNil(SchoolCalendar.minutes(bad), bad) }
        XCTAssertEqual(SchoolCalendar.clock(minutes: 510), "08:30")
        XCTAssertEqual(SchoolCalendar.lastLeaveTime(end: "12:30"), "12:29")
    }

    func testALeaveTimeIsInsideTheSchoolDayFromItsStartUpToNotIncludingItsEnd() {
        XCTAssertTrue(SchoolCalendar.isInsideHours("08:00", start: "08:00", end: "12:30"))
        XCTAssertTrue(SchoolCalendar.isInsideHours("11:00", start: "08:00", end: "12:30"))
        XCTAssertTrue(SchoolCalendar.isInsideHours("12:29", start: "08:00", end: "12:30"))
        XCTAssertFalse(SchoolCalendar.isInsideHours("07:59", start: "08:00", end: "12:30"))
        XCTAssertFalse(SchoolCalendar.isInsideHours("12:30", start: "08:00", end: "12:30"))
        XCTAssertFalse(SchoolCalendar.isInsideHours("14:00", start: "08:00", end: "12:30"))
        XCTAssertFalse(SchoolCalendar.isInsideHours("nonsense", start: "08:00", end: "12:30"))
    }

    func testOnlyTodaysTimeCanHaveGone() {
        // 2026-12-10 10:00 in Riyadh is 07:00 UTC.
        let now = Date(timeIntervalSince1970: 1_796_886_000)
        XCTAssertEqual(DateText.day(now), "2026-12-10")
        XCTAssertEqual(DateText.clock(now), "10:00")
        XCTAssertTrue(SchoolCalendar.isPast(day: "2026-12-10", time: "09:59", now: now))
        XCTAssertTrue(SchoolCalendar.isPast(day: "2026-12-10", time: "10:00", now: now), "the present minute is gone too")
        XCTAssertFalse(SchoolCalendar.isPast(day: "2026-12-10", time: "10:01", now: now))
        XCTAssertFalse(SchoolCalendar.isPast(day: "2026-12-13", time: "08:00", now: now), "a later day is never gone")
    }
}
