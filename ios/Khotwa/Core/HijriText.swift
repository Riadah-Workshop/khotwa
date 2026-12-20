import Foundation

/// The Hijri (Umm al-Qura) date of a school day, written the way Madrasati shows it: «1448/07/06».
enum HijriText {
    /// For a day «2026-12-15» (or any ISO text that starts with one); empty when the text is not a day.
    static func day(_ text: String) -> String {
        guard let date = DateText.date(fromDay: text) else { return "" }
        var calendar = Calendar(identifier: .islamicUmmAlQura)
        calendar.timeZone = DateText.riyadh
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        guard let year = parts.year, let month = parts.month, let dayOfMonth = parts.day else { return "" }
        return String(format: "%04ld/%02ld/%02ld", year, month, dayOfMonth)
    }

    /// For a date picked on the screen.
    static func day(_ date: Date) -> String { day(DateText.day(date)) }
}
