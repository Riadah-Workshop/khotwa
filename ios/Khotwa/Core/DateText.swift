import Foundation

/// Dates the server sends («2026-12-10», or a full ISO time) shown in the person's language. School days are Riyadh days.
enum DateText {
    static let riyadh = TimeZone(identifier: "Asia/Riyadh") ?? TimeZone(secondsFromGMT: 3 * 3600)!

    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = riyadh
        return calendar
    }

    private static func formatter(_ pattern: String, _ locale: Locale) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = riyadh
        formatter.locale = locale
        formatter.dateFormat = pattern
        return formatter
    }

    /// «2026-12-10» for a date, the way the server writes school days.
    static func day(_ date: Date) -> String {
        formatter("yyyy-MM-dd", Locale(identifier: "en_US_POSIX")).string(from: date)
    }

    static func today() -> String { day(Date()) }

    /// A school day «2026-12-10» (the first ten characters of any ISO text) as a Date at noon, so time zones never move it.
    static func date(fromDay text: String) -> Date? {
        guard text.count >= 10 else { return nil }
        let head = String(text.prefix(10))
        let parser = formatter("yyyy-MM-dd HH:mm", Locale(identifier: "en_US_POSIX"))
        return parser.date(from: head + " 12:00")
    }

    /// «Thursday 10 Dec» / «الخميس 10 ديسمبر».
    static func long(_ text: String, _ language: AppLanguage) -> String {
        guard let date = date(fromDay: text) else { return text }
        return formatter("EEEE d MMM", language.locale).string(from: date)
    }

    /// «10 Dec 2026».
    static func medium(_ text: String, _ language: AppLanguage) -> String {
        guard let date = date(fromDay: text) else { return text }
        return formatter("d MMM yyyy", language.locale).string(from: date)
    }

    /// «10 Dec»: for lists where the year is clear.
    static func short(_ text: String, _ language: AppLanguage) -> String {
        guard let date = date(fromDay: text) else { return text }
        return formatter("d MMM", language.locale).string(from: date)
    }

    /// The school day (Riyadh) of a full ISO time like «2026-12-10T21:30:00.000Z» (which is already the 11th in Riyadh).
    static func riyadhDay(fromISO text: String) -> String {
        if let date = instant(fromISO: text) { return day(date) }
        return String(text.prefix(10))
    }

    /// «21:30»-style clock time in Riyadh for a full ISO time; empty when the text has no time.
    static func clock(fromISO text: String) -> String {
        guard let date = instant(fromISO: text) else { return "" }
        return formatter("HH:mm", Locale(identifier: "en_US_POSIX")).string(from: date)
    }

    static func instant(fromISO text: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = withFraction.date(from: text) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: text)
    }

    static func addingDays(_ days: Int, to date: Date = Date()) -> Date {
        calendar.date(byAdding: .day, value: days, to: date) ?? date
    }
}
