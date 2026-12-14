import Foundation

/// Which days and times a leave request can be for: school days, which are every day except Friday, Saturday and the holidays the server lists,
/// and a time inside the school's hours (the same rules as lib/school-calendar.ts on the server, which decides in the end). The date field cannot
/// grey days out, so the form asks this before it lets a request go.
enum SchoolCalendar {
    /// Friday and Saturday, for a school day «2026-12-10».
    static func isWeekend(_ day: String) -> Bool {
        guard let date = DateText.date(fromDay: day) else { return false }
        let weekday = DateText.calendar.component(.weekday, from: date) // Gregorian: Sunday is 1
        return weekday == 6 || weekday == 7
    }

    /// The holiday a day falls in (its first and last day and everything between), or nil.
    static func holiday(on day: String, in holidays: [LeaveHoliday]) -> LeaveHoliday? {
        holidays.first { $0.start <= day && day <= $0.end }
    }

    static func isSchoolDay(_ day: String, holidays: [LeaveHoliday]) -> Bool {
        !isWeekend(day) && holiday(on: day, in: holidays) == nil
    }

    /// «08:30» as minutes after midnight (510), or nil when it is not a «HH:MM» time.
    static func minutes(_ clock: String) -> Int? {
        let parts = clock.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2, parts[0].count == 2, parts[1].count == 2,
              let hour = Int(parts[0]), let minute = Int(parts[1]), (0..<24).contains(hour), (0..<60).contains(minute) else { return nil }
        return hour * 60 + minute
    }

    /// Minutes as «08:30».
    static func clock(minutes: Int) -> String {
        String(format: "%02d:%02d", minutes / 60, minutes % 60)
    }

    /// The last time a child can leave: the minute before the school day ends («12:29» for a day that ends at 12:30).
    static func lastLeaveTime(end: String) -> String? {
        guard let value = minutes(end) else { return nil }
        return clock(minutes: value - 1)
    }

    /// Whether a leave time is inside the school day: from its start up to, not including, its end.
    static func isInsideHours(_ time: String, start: String, end: String) -> Bool {
        guard let at = minutes(time), let from = minutes(start), let to = minutes(end) else { return false }
        return at >= from && at < to
    }

    /// For a leave on `day` at `time`: has that moment already gone? Only today can be; the time has to be after the present minute.
    static func isPast(day: String, time: String, now: Date = Date()) -> Bool {
        guard day == DateText.day(now), let at = minutes(time), let present = minutes(DateText.clock(now)) else { return false }
        return at <= present
    }
}
