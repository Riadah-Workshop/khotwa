import Foundation

/// «متابعة الغياب»: who has reached three school days in a row or ten absences, the parent's message, and the number rule.
/// The website's lib/repeated-absence.ts and lib/absence-followup-whatsapp.ts are the source.
enum RepeatedAbsence {
    struct Pattern: Equatable {
        let studentId: String
        let dates: [String]
        let total: Int
        let longest: Int
        let consecutive: Bool
        let intermittent: Bool
        let lastAbsent: String

        var eligible: Bool { consecutive || intermittent }
    }

    static let consecutiveDays = 3
    static let accumulatedDays = 10

    // MARK: School days (Sunday to Thursday)

    private static var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        return calendar
    }

    /// 2026-12-10 → that day at noon UTC; nil for anything that is not a real date written yyyy-MM-dd.
    private static func noon(_ day: String) -> Date? {
        let parts = day.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              day.allSatisfy({ $0.isASCII && ($0.isNumber || $0 == "-") }),
              let year = Int(parts[0]), let month = Int(parts[1]), let date = Int(parts[2]) else { return nil }
        var components = DateComponents()
        components.year = year
        components.month = month
        components.day = date
        components.hour = 12
        guard let found = utc.date(from: components) else { return nil }
        let back = utc.dateComponents([.year, .month, .day], from: found)
        guard back.year == year, back.month == month, back.day == date else { return nil }
        return found
    }

    private static func text(_ date: Date) -> String {
        let parts = utc.dateComponents([.year, .month, .day], from: date)
        let year: String = String(format: "%04d", parts.year ?? 0)
        let month: String = String(format: "%02d", parts.month ?? 0)
        let day: String = String(format: "%02d", parts.day ?? 0)
        return year + "-" + month + "-" + day
    }

    /// JavaScript's getUTCDay: 0 is Sunday … 5 is Friday, 6 is Saturday.
    private static func weekday(_ date: Date) -> Int {
        utc.component(.weekday, from: date) - 1
    }

    static func isSchoolDay(_ day: String) -> Bool {
        guard let date = noon(day) else { return false }
        let number = weekday(date)
        return number != 5 && number != 6
    }

    /// The next day school is open: a Thursday is followed by the Sunday.
    static func nextSchoolDay(_ day: String) -> String {
        guard var date = noon(day) else { return "" }
        repeat {
            date = utc.date(byAdding: .day, value: 1, to: date) ?? date.addingTimeInterval(86_400)
        } while weekday(date) == 5 || weekday(date) == 6
        return text(date)
    }

    // MARK: Who qualifies

    /// One record per student and day (the latest save wins; at a tie «absent» loses), only from approved rounds and school days.
    static func patterns(students: [StaffStudent], attendance: [StaffAttendance], rounds: [StaffRound]) -> [Pattern] {
        var approved = Set<String>()
        for round in rounds where (round.completed ?? 0) != 0 { approved.insert(round.id) }
        var daily: [String: StaffAttendance] = [:]
        for row in attendance {
            guard let round = row.roundId, approved.contains(round), isSchoolDay(row.date) else { continue }
            let key = row.studentId + "|" + row.date
            let stamp: String = row.updatedAt ?? ""
            if let old = daily[key] {
                let oldStamp: String = old.updatedAt ?? ""
                if stamp > oldStamp || (stamp == oldStamp && row.status != "absent") { daily[key] = row }
            } else {
                daily[key] = row
            }
        }
        var absentDays: [String: [String]] = [:]
        for row in daily.values where row.status == "absent" { absentDays[row.studentId, default: []].append(row.date) }
        var out: [Pattern] = []
        for student in students where (student.active ?? 1) != 0 {
            let dates: [String] = (absentDays[student.id] ?? []).sorted()
            var run = 0
            var longest = 0
            var previous = ""
            for date in dates {
                run = (!previous.isEmpty && nextSchoolDay(previous) == date) ? run + 1 : 1
                if run >= longest { longest = run }
                previous = date
            }
            out.append(Pattern(studentId: student.id, dates: dates, total: dates.count, longest: longest, consecutive: longest >= consecutiveDays, intermittent: dates.count >= accumulatedDays, lastAbsent: dates.last ?? ""))
        }
        return out
    }

    /// The students whose open follow-ups are shown (the website's `eligibleIds`).
    static func eligibleIDs(_ data: StaffData) -> Set<String> {
        let found = patterns(students: data.students, attendance: data.attendance, rounds: data.attendanceRounds ?? [])
        return Set(found.filter { $0.eligible }.map { $0.studentId })
    }

    // MARK: The parent's message

    private static let arabicDigits = Array("٠١٢٣٤٥٦٧٨٩")
    private static let persianDigits = Array("۰۱۲۳۴۵۶۷۸۹")

    private static func allowed(_ character: Character) -> Bool {
        if character.isASCII && character.isNumber { return true }
        if character.isWhitespace { return true }
        return "()+.-".contains(character)
    }

    /// The number WhatsApp needs (digits with the country code), or empty when it is not a valid number.
    static func phone(_ value: String) -> String {
        var digits = ""
        for character in value.trimmingCharacters(in: .whitespacesAndNewlines) {
            if let index = arabicDigits.firstIndex(of: character) {
                digits.append(Character(String(index)))
            } else if let index = persianDigits.firstIndex(of: character) {
                digits.append(Character(String(index)))
            } else {
                digits.append(character)
            }
        }
        for character in digits where !allowed(character) { return "" }
        digits = digits.filter { $0.isASCII && $0.isNumber }
        if digits.hasPrefix("00") { digits = String(digits.dropFirst(2)) }
        if digits.count == 10 && digits.hasPrefix("05") {
            digits = "966" + String(digits.dropFirst())
        } else if digits.count == 9 && digits.hasPrefix("5") {
            digits = "966" + digits
        } else if digits.count == 13 && digits.hasPrefix("96605") {
            digits = "966" + String(digits.dropFirst(4))
        }
        guard (9...15).contains(digits.count), let first = digits.first, first != "0" else { return "" }
        return digits
    }

    static func message(name: String, total: Int, lastAbsent: String, school: String) -> String {
        var lines: [String] = []
        lines.append("ولي أمر الطالب " + name + "، السلام عليكم.")
        lines.append(school)
        lines.append("بلغ غياب الطالب " + String(total) + " أيام، وآخر غياب بتاريخ " + lastAbsent + ". نأمل التواصل مع شؤون الطلاب لتوضيح الأسباب ومتابعة انتظام الطالب.")
        lines.append("مع تحيات شؤون الطلاب.")
        return lines.joined(separator: "\n")
    }

    static func whatsappURL(phone: String, message: String) -> URL? {
        let number = Self.phone(phone)
        if number.isEmpty { return nil }
        return CaseMessage.whatsappURL(number: number, text: message)
    }

    /// The note the website writes when WhatsApp is opened.
    static let openedNote = "فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا."

    // MARK: History

    /// The follow-up's own steps, newest first (a notice about one day's absence is not part of it).
    static func history(_ events: [StaffAbsenceEvent], studentID: String) -> [StaffAbsenceEvent] {
        events
            .filter { $0.studentId == studentID && !$0.kind.hasPrefix("attendance-notification-") }
            .sorted { ($0.createdAt ?? "") > ($1.createdAt ?? "") }
    }
}

struct AbsenceFollowPayload: Encodable, Equatable {
    let studentId: String
    let status: String
    let contactStatus: String
    let notes: String
    let kind: String
}
