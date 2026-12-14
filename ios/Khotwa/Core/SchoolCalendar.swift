import Foundation

/// Which days a leave request can be for: school days, which are every day except Friday, Saturday and the holidays the server lists
/// (the same rule as lib/school-calendar.ts on the server, which decides in the end). The date field cannot grey days out, so the form
/// asks this before it lets a request go.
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
}
