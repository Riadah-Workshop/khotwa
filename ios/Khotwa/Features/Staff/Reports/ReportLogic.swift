import Foundation

/// The counts every report row carries.
protocol ReportCounting {
    var present: Int { get }
    var late: Int { get }
    var absent: Int { get }
}

extension ReportDay: ReportCounting {}
extension ReportClass: ReportCounting {}
extension ReportStudent: ReportCounting {}

struct ReportCounts: Equatable, ReportCounting {
    var present = 0
    var late = 0
    var absent = 0
}

/// Rates are percentages with one decimal, and nil (never 0) when nothing was recorded.
struct ReportTotals: Equatable, ReportCounting {
    let present: Int
    let late: Int
    let absent: Int
    let recorded: Int
    let attendanceRate: Double?
    let absenceRate: Double?
    let lateRate: Double?
}

enum PeriodKind: String, CaseIterable, Equatable {
    case week, month, term, year, custom
}

struct ReportPeriod: Equatable {
    let kind: PeriodKind
    let from: String
    let to: String
    let label: ReportText
}

/// What the person chose for a period: a kind and which one (back and forth for weeks and months, a term number, or two dates).
struct PeriodPick: Equatable {
    var kind: PeriodKind = .month
    var offset = 0
    var term = 1
    var from = ""
    var to = ""
}

enum BucketUnit: Equatable {
    case day, week, month
}

struct ReportBucket: Equatable, ReportCounting {
    let key: String
    let from: String
    var to: String
    let unit: BucketUnit
    let label: ReportText
    var present: Int
    var late: Int
    var absent: Int
}

struct ReportWeekday: Equatable, ReportCounting {
    let weekday: Int
    var days: Int
    let name: ReportText
    var present: Int
    var late: Int
    var absent: Int
}

struct ReportGradeRow: Equatable, ReportCounting {
    let grade: String
    var classes: Int
    var students: Int
    var present: Int
    var late: Int
    var absent: Int
}

struct ReportRanked<Row> {
    let row: Row
    let totals: ReportTotals
}

enum RankBy {
    case absenceRate, attendanceRate, lateRate
}

enum StudentSort {
    case absent, late, rate, name
}

enum InsightTone: Equatable {
    case good, warn, info
}

struct ReportInsight: Equatable {
    let id: String
    let tone: InsightTone
    let text: ReportText
}

struct ReportSummary {
    let totals: ReportTotals
    let buckets: [ReportBucket]
    let weekdays: [ReportWeekday]
    let classes: [ReportClass]
    let grades: [ReportGradeRow]
    let studentsRecorded: Int
    let studentsWithAbsence: Int
    let schoolDays: Int
    let notes: [ReportInsight]
}

/// Which grades, classes or students a report is about; nothing chosen means the whole school.
struct ReportScope: Equatable {
    var grades: [String] = []
    /// "grade|class" keys, only of the chosen grades.
    var classes: [String] = []
    var people: [ReportPerson] = []

    var isWholeSchool: Bool { grades.isEmpty && classes.isEmpty && people.isEmpty }
}

/// The rules of the attendance and absence reports, the same as the website's lib/attendance-stats.ts (kept in step by scripts/test-ios-app.mjs).
/// The route sends counts by day and by class; every rate, chart figure and note is worked out here, as on the website.
enum ReportLogic {
    static let maxDays = 400
    static let gradesMax = 12
    static let classesMax = 60
    static let studentsMax = 50
    static let searchMin = 2
    static let searchMax = 40
    static let nameMax = 50

    static let weekdayNames: [ReportText] = [
        ReportText(ar: "الأحد", en: "Sunday"), ReportText(ar: "الاثنين", en: "Monday"), ReportText(ar: "الثلاثاء", en: "Tuesday"),
        ReportText(ar: "الأربعاء", en: "Wednesday"), ReportText(ar: "الخميس", en: "Thursday"), ReportText(ar: "الجمعة", en: "Friday"),
        ReportText(ar: "السبت", en: "Saturday"),
    ]
    static let monthNames: [ReportText] = [
        ReportText(ar: "يناير", en: "January"), ReportText(ar: "فبراير", en: "February"), ReportText(ar: "مارس", en: "March"),
        ReportText(ar: "أبريل", en: "April"), ReportText(ar: "مايو", en: "May"), ReportText(ar: "يونيو", en: "June"),
        ReportText(ar: "يوليو", en: "July"), ReportText(ar: "أغسطس", en: "August"), ReportText(ar: "سبتمبر", en: "September"),
        ReportText(ar: "أكتوبر", en: "October"), ReportText(ar: "نوفمبر", en: "November"), ReportText(ar: "ديسمبر", en: "December"),
    ]

    // MARK: Days (noon UTC, as the website does, so a day never slips)

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? TimeZone.current
        return calendar
    }()

    private static func parts(_ day: String) -> (year: Int, month: Int, day: Int)? {
        let pieces = day.split(separator: "-", omittingEmptySubsequences: false)
        guard pieces.count == 3, pieces[0].count == 4, pieces[1].count == 2, pieces[2].count == 2 else { return nil }
        for piece in pieces where !piece.allSatisfy({ $0.isASCII && $0.isNumber }) { return nil }
        guard let year = Int(pieces[0]), let month = Int(pieces[1]), let dayNumber = Int(pieces[2]) else { return nil }
        return (year, month, dayNumber)
    }

    private static func date(_ day: String) -> Date? {
        guard let found = parts(day) else { return nil }
        return utc.date(from: DateComponents(year: found.year, month: found.month, day: found.day, hour: 12))
    }

    private static func text(of date: Date) -> String {
        let found = utc.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", found.year ?? 0, found.month ?? 0, found.day ?? 0)
    }

    /// A real calendar day written yyyy-MM-dd.
    static func isIsoDay(_ value: String) -> Bool {
        guard let found = parts(value), let moved = date(value) else { return false }
        let back = utc.dateComponents([.year, .month, .day], from: moved)
        return back.year == found.year && back.month == found.month && back.day == found.day
    }

    static func addDays(_ day: String, _ count: Int) -> String {
        guard let start = date(day), let moved = utc.date(byAdding: .day, value: count, to: start) else { return day }
        return text(of: moved)
    }

    /// 0 = Sunday ... 6 = Saturday.
    static func weekdayOf(_ day: String) -> Int {
        guard let start = date(day) else { return 0 }
        return utc.component(.weekday, from: start) - 1
    }

    /// How many days from `from` to `to`, both included.
    static func spanDays(_ from: String, _ to: String) -> Int {
        guard let a = date(from), let b = date(to) else { return 0 }
        return Int((b.timeIntervalSince(a) / 86400).rounded()) + 1
    }

    private static func yearOf(_ day: String) -> Int { Int(day.prefix(4)) ?? 0 }
    private static func monthOf(_ day: String) -> Int { max(0, min(11, (Int(day.dropFirst(5).prefix(2)) ?? 1) - 1)) }
    private static func dayNo(_ day: String) -> Int { Int(day.dropFirst(8).prefix(2)) ?? 1 }

    /// "7 ديسمبر"
    static func shortDay(_ day: String) -> ReportText {
        let month = monthNames[monthOf(day)]
        return ReportText(ar: String(dayNo(day)) + " " + month.ar, en: String(dayNo(day)) + " " + String(month.en.prefix(3)))
    }

    /// "7 ديسمبر – 13 ديسمبر 2026" (the year once when both ends are in it).
    static func formatRange(_ from: String, _ to: String) -> ReportText {
        func one(_ day: String, _ withYear: Bool) -> ReportText {
            let month = monthNames[monthOf(day)]
            let year: String = withYear ? " " + String(yearOf(day)) : ""
            return ReportText(ar: String(dayNo(day)) + " " + month.ar + year, en: String(dayNo(day)) + " " + month.en + year)
        }
        if from == to { return one(from, true) }
        let sameYear = yearOf(from) == yearOf(to)
        let a = one(from, !sameYear)
        let b = one(to, true)
        return ReportText(ar: a.ar + " – " + b.ar, en: a.en + " – " + b.en)
    }

    // MARK: Periods

    private static func clamp(_ kind: PeriodKind, _ from: String, _ to: String, _ label: ReportText?, today: String) -> ReportPeriod? {
        let end = to > today ? today : to
        if from > end { return nil }
        return ReportPeriod(kind: kind, from: from, to: end, label: label ?? formatRange(from, end))
    }

    private static func lastDay(year: Int, monthIndex: Int) -> String {
        let first = String(format: "%04d-%02d-01", year, monthIndex + 1)
        guard let start = date(first), let count = utc.range(of: .day, in: .month, for: start)?.count else { return first }
        return String(format: "%04d-%02d-%02d", year, monthIndex + 1, count)
    }

    /// One of the periods a report is asked for. A week starts on Sunday, a month is the calendar month, a term and the year come from the school
    /// calendar. `offset` goes back (0 = this one, -1 = the one before). A period never reaches past today; one that has not begun is nil.
    static func resolve(_ pick: PeriodPick, today: String, calendar: ReportCalendar) -> ReportPeriod? {
        let back = min(0, max(-120, pick.offset))
        switch pick.kind {
        case .week:
            let start = addDays(today, -weekdayOf(today) + back * 7)
            return clamp(.week, start, addDays(start, 6), nil, today: today)
        case .month:
            let total = yearOf(today) * 12 + monthOf(today) + back
            let year = total / 12
            let month = total % 12
            let name = monthNames[month]
            let label = ReportText(ar: name.ar + " " + String(year), en: name.en + " " + String(year))
            return clamp(.month, String(format: "%04d-%02d-01", year, month + 1), lastDay(year: year, monthIndex: month), label, today: today)
        case .term:
            let index = pick.term - 1
            guard index >= 0, index < calendar.terms.count else { return nil }
            let term = calendar.terms[index]
            let label = ReportText(ar: "الفصل الدراسي " + String(index + 1), en: "Term " + String(index + 1))
            return clamp(.term, term.from, term.to, label, today: today)
        case .year:
            return clamp(.year, calendar.year.from, calendar.year.to, ReportText(ar: "العام الدراسي", en: "School year"), today: today)
        case .custom:
            guard isIsoDay(pick.from), isIsoDay(pick.to), pick.from <= pick.to, spanDays(pick.from, pick.to) <= maxDays else { return nil }
            return clamp(.custom, pick.from, pick.to, nil, today: today)
        }
    }

    /// The 1-based number of the term `today` is in; before the first term it is 1, between terms the one that ended last, after the last the last.
    static func currentTerm(_ calendar: ReportCalendar, today: String) -> Int {
        var found = 1
        for (index, term) in calendar.terms.enumerated() where term.from <= today { found = index + 1 }
        return found
    }

    // MARK: Totals and rates

    static func percent(_ part: Int, _ whole: Int) -> Double? {
        whole > 0 ? (Double(1000 * part) / Double(whole)).rounded() / 10 : nil
    }

    static func sum(_ rows: [ReportCounting]) -> ReportCounts {
        var total = ReportCounts()
        for row in rows {
            total.present += row.present
            total.late += row.late
            total.absent += row.absent
        }
        return total
    }

    static func totals(_ counts: ReportCounting) -> ReportTotals {
        let recorded = counts.present + counts.late + counts.absent
        return ReportTotals(
            present: counts.present, late: counts.late, absent: counts.absent, recorded: recorded,
            attendanceRate: percent(counts.present + counts.late, recorded), absenceRate: percent(counts.absent, recorded), lateRate: percent(counts.late, recorded))
    }

    // MARK: Trend: days, weeks or months

    /// A short period is drawn day by day, a term week by week, a year month by month.
    static func bucketUnit(_ from: String, _ to: String) -> BucketUnit {
        let days = spanDays(from, to)
        if days <= 31 { return .day }
        return days <= 140 ? .week : .month
    }

    static func bucketDays(_ days: [ReportDay], from: String, to: String) -> [ReportBucket] {
        let unit = bucketUnit(from, to)
        var order: [String] = []
        var buckets: [String: ReportBucket] = [:]
        for row in days.sorted(by: { $0.date < $1.date }) {
            if row.date < from || row.date > to || row.present + row.late + row.absent == 0 { continue }
            let start: String
            switch unit {
            case .day: start = row.date
            case .week: start = addDays(row.date, -weekdayOf(row.date))
            case .month: start = String(row.date.prefix(7)) + "-01"
            }
            if buckets[start] == nil {
                let label: ReportText
                if unit == .month {
                    let month = monthNames[monthOf(start)]
                    label = ReportText(ar: month.ar, en: String(month.en.prefix(3)))
                } else {
                    label = shortDay(start)
                }
                buckets[start] = ReportBucket(key: start, from: start, to: row.date, unit: unit, label: label, present: 0, late: 0, absent: 0)
                order.append(start)
            }
            if var bucket = buckets[start] {
                bucket.present += row.present
                bucket.late += row.late
                bucket.absent += row.absent
                bucket.to = row.date
                buckets[start] = bucket
            }
        }
        return order.compactMap { buckets[$0] }
    }

    /// Sunday to Saturday, only the weekdays somebody was recorded on, with how many school days each had.
    static func weekdayProfile(_ days: [ReportDay]) -> [ReportWeekday] {
        var rows: [Int: ReportWeekday] = [:]
        for row in days where row.present + row.late + row.absent > 0 {
            let weekday = weekdayOf(row.date)
            var entry = rows[weekday] ?? ReportWeekday(weekday: weekday, days: 0, name: weekdayNames[weekday], present: 0, late: 0, absent: 0)
            entry.days += 1
            entry.present += row.present
            entry.late += row.late
            entry.absent += row.absent
            rows[weekday] = entry
        }
        return rows.values.sorted { $0.weekday < $1.weekday }
    }

    // MARK: Classes and grades

    static func classKey(_ grade: String, _ classroom: String) -> String { grade + "|" + classroom }

    private static func compare(_ a: String, _ b: String) -> ComparisonResult {
        a.compare(b, options: [.numeric, .caseInsensitive, .diacriticInsensitive], range: nil, locale: Locale(identifier: "ar"))
    }

    /// Grade, then class, then name, the way a school lists a roll (the website's sortStudents).
    private static func rollBefore(_ a: (grade: String, classroom: String, name: String), _ b: (grade: String, classroom: String, name: String)) -> Bool? {
        let rankA = NoorReport.gradeRank(a.grade)
        let rankB = NoorReport.gradeRank(b.grade)
        if rankA != rankB { return rankA < rankB }
        let byGrade = compare(NoorReport.norm(a.grade), NoorReport.norm(b.grade))
        if byGrade != .orderedSame { return byGrade == .orderedAscending }
        let byClass = compare(NoorReport.norm(a.classroom), NoorReport.norm(b.classroom))
        if byClass != .orderedSame { return byClass == .orderedAscending }
        let byName = a.name.compare(b.name, options: [], range: nil, locale: Locale(identifier: "ar"))
        if byName != .orderedSame { return byName == .orderedAscending }
        return nil
    }

    private static func rolled<T>(_ rows: [T], _ key: (T) -> (grade: String, classroom: String, name: String)) -> [T] {
        let numbered = Array(rows.enumerated())
        let sorted = numbered.sorted { first, second in
            if let before = rollBefore(key(first.element), key(second.element)) { return before }
            return first.offset < second.offset
        }
        return sorted.map { $0.element }
    }

    static func sortedClasses(_ rows: [ReportClass]) -> [ReportClass] {
        rolled(rows) { (grade: $0.grade, classroom: $0.classroom, name: "") }
    }

    static func gradeRows(_ classes: [ReportClass]) -> [ReportGradeRow] {
        var order: [String] = []
        var grades: [String: ReportGradeRow] = [:]
        for row in classes {
            var entry = grades[row.grade] ?? ReportGradeRow(grade: row.grade, classes: 0, students: 0, present: 0, late: 0, absent: 0)
            if grades[row.grade] == nil { order.append(row.grade) }
            entry.classes += 1
            entry.students += row.students
            entry.present += row.present
            entry.late += row.late
            entry.absent += row.absent
            grades[row.grade] = entry
        }
        let rows: [ReportGradeRow] = order.compactMap { grades[$0] }
        return rolled(rows) { (grade: $0.grade, classroom: "", name: "") }
    }

    private static func measure(_ totals: ReportTotals, _ by: RankBy) -> Double? {
        switch by {
        case .absenceRate: return totals.absenceRate
        case .attendanceRate: return totals.attendanceRate
        case .lateRate: return totals.lateRate
        }
    }

    /// Classes (or grades) from the worst to the best by the chosen measure; one nobody was recorded in comes last.
    static func rank<Row: ReportCounting>(_ rows: [Row], by: RankBy = .absenceRate) -> [ReportRanked<Row>] {
        let numbered: [(offset: Int, ranked: ReportRanked<Row>)] = rows.enumerated().map { ($0.offset, ReportRanked(row: $0.element, totals: totals($0.element))) }
        let sorted = numbered.sorted { first, second in
            let x = measure(first.ranked.totals, by)
            let y = measure(second.ranked.totals, by)
            switch (x, y) {
            case (nil, nil): return first.offset < second.offset
            case (nil, _): return false
            case (_, nil): return true
            case let (a?, b?):
                if a == b { return first.offset < second.offset }
                return by == .attendanceRate ? a < b : a > b
            }
        }
        return sorted.map { $0.ranked }
    }

    // MARK: Students: how many have how many absences (no names)

    // MARK: Reading the numbers back to the person

    /// Keeps a number and its % sign together when it sits inside Arabic text (otherwise the sign can land on the wrong side).
    static func ltr(_ text: String) -> String { "\u{2066}" + text + "\u{2069}" }

    /// 95 or 95.3, as JavaScript writes the number.
    static func number(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(value)
    }

    static func rate(_ value: Double?) -> String {
        guard let found = value else { return "—" }
        return ltr(number(found) + "%")
    }

    static func insights(totals: ReportTotals, classes: [ReportClass], weekdays: [ReportWeekday], buckets: [ReportBucket], bands: [ReportBand]) -> [ReportInsight] {
        if totals.recorded == 0 { return [] }
        var list: [ReportInsight] = []
        let attendance = rate(totals.attendanceRate)
        let level = totals.attendanceRate ?? 0
        if level >= 95 {
            list.append(ReportInsight(id: "rate", tone: .good, text: ReportText(ar: "نسبة الحضور " + attendance + " في هذه الفترة، وهي مرتفعة.", en: "Attendance was " + attendance + " in this period, which is high.")))
        } else if level < 90 {
            list.append(ReportInsight(id: "rate", tone: .warn, text: ReportText(ar: "نسبة الحضور " + attendance + " فقط في هذه الفترة، وتحتاج إلى متابعة.", en: "Attendance was only " + attendance + " in this period and needs follow-up.")))
        } else {
            list.append(ReportInsight(id: "rate", tone: .info, text: ReportText(ar: "نسبة الحضور " + attendance + " في هذه الفترة.", en: "Attendance was " + attendance + " in this period.")))
        }
        if let note = classNote(classes) { list.append(note) }
        if let note = weekdayNote(weekdays) { list.append(note) }
        if let note = heavyNote(bands) { list.append(note) }
        if let note = trendNote(buckets) { list.append(note) }
        return list
    }

    private static func classNote(_ classes: [ReportClass]) -> ReportInsight? {
        let enough = classes.filter { $0.present + $0.late + $0.absent >= 20 }
        let ranked = rank(enough, by: .absenceRate)
        guard ranked.count >= 2, let worst = ranked.first, let best = ranked.last else { return nil }
        let high = worst.totals.absenceRate ?? 0
        let low = best.totals.absenceRate ?? 0
        if high - low < 1 { return nil }
        let worstName: String = worst.row.grade + " / " + worst.row.classroom
        let bestName: String = best.row.grade + " / " + best.row.classroom
        let arabic: String = "أعلى نسبة غياب في " + worstName + " (" + rate(worst.totals.absenceRate) + ")، وأقلها في " + bestName + " (" + rate(best.totals.absenceRate) + ")."
        let english: String = "Highest absence in " + worstName + " (" + rate(worst.totals.absenceRate) + "), lowest in " + bestName + " (" + rate(best.totals.absenceRate) + ")."
        return ReportInsight(id: "class", tone: .warn, text: ReportText(ar: arabic, en: english))
    }

    private static func weekdayNote(_ weekdays: [ReportWeekday]) -> ReportInsight? {
        let rated: [(offset: Int, row: ReportWeekday, rate: Double)] = weekdays.enumerated().map { ($0.offset, $0.element, totals($0.element).absenceRate ?? 0) }
        let byDay = rated.sorted { $0.rate != $1.rate ? $0.rate > $1.rate : $0.offset < $1.offset }
        guard byDay.count >= 2, let top = byDay.first, let bottom = byDay.last, top.rate - bottom.rate >= 1 else { return nil }
        let arabic: String = "أكثر الأيام غياباً: " + top.row.name.ar + " (" + rate(top.rate) + ")."
        let english: String = "The day with most absence: " + top.row.name.en + " (" + rate(top.rate) + ")."
        return ReportInsight(id: "weekday", tone: .info, text: ReportText(ar: arabic, en: english))
    }

    private static func heavyNote(_ bands: [ReportBand]) -> ReportInsight? {
        let heavy = bands.filter { $0.id == "6-9" || $0.id == "10+" }.reduce(0) { $0 + $1.count }
        if heavy <= 0 { return nil }
        let word: String = heavy == 1 ? "طالب" : (heavy <= 10 ? "طلاب" : "طالباً")
        let arabic: String = String(heavy) + " " + word + " غابوا 6 أيام أو أكثر في هذه الفترة."
        let english: String = String(heavy) + " student" + (heavy == 1 ? "" : "s") + " missed 6 days or more in this period."
        return ReportInsight(id: "heavy", tone: .warn, text: ReportText(ar: arabic, en: english))
    }

    private static func trendNote(_ buckets: [ReportBucket]) -> ReportInsight? {
        if buckets.count < 4 { return nil }
        let half = buckets.count / 2
        guard let first = totals(sum(Array(buckets.prefix(half)))).absenceRate, let second = totals(sum(Array(buckets.suffix(half)))).absenceRate, abs(second - first) >= 1 else { return nil }
        let before: String = rate(first)
        let after: String = rate(second)
        if second < first {
            return ReportInsight(id: "trend", tone: .good, text: ReportText(ar: "الغياب في تحسن: من " + before + " في النصف الأول إلى " + after + " في النصف الأخير.", en: "Absence is improving: " + before + " in the first half, " + after + " in the last."))
        }
        return ReportInsight(id: "trend", tone: .warn, text: ReportText(ar: "الغياب في ازدياد: من " + before + " في النصف الأول إلى " + after + " في النصف الأخير.", en: "Absence is rising: " + before + " in the first half, " + after + " in the last."))
    }

    // MARK: Everything a screen draws from one report

    static func summarize(_ report: ReportData) -> ReportSummary {
        let total = totals(sum(report.days))
        let buckets = bucketDays(report.days, from: report.range.from, to: report.range.to)
        let weekdays = weekdayProfile(report.days)
        let recorded = report.bands.reduce(0) { $0 + $1.count }
        let none = report.bands.first(where: { $0.id == "0" })?.count ?? 0
        let notes = insights(totals: total, classes: report.classes, weekdays: weekdays, buckets: buckets, bands: report.bands)
        return ReportSummary(
            totals: total, buckets: buckets, weekdays: weekdays, classes: sortedClasses(report.classes), grades: gradeRows(report.classes),
            studentsRecorded: recorded, studentsWithAbsence: recorded - none,
            schoolDays: report.days.filter { $0.present + $0.late + $0.absent > 0 }.count, notes: notes)
    }

    static func sortStudents(_ rows: [ReportStudent], by: StudentSort = .absent) -> [ReportStudent] {
        let numbered = Array(rows.enumerated())
        func rateOf(_ row: ReportStudent) -> Double { totals(row).absenceRate ?? -1 }
        func later(_ a: ReportStudent, _ b: ReportStudent) -> Int {
            switch by {
            case .late: return b.late - a.late
            case .rate:
                let x = rateOf(a)
                let y = rateOf(b)
                return x == y ? 0 : (y > x ? 1 : -1)
            default: return b.absent - a.absent
            }
        }
        let sorted = numbered.sorted { first, second in
            let a = first.element
            let b = second.element
            if by == .name {
                if let before = rollBefore((a.grade, a.classroom, a.name), (b.grade, b.classroom, b.name)) { return before }
                return first.offset < second.offset
            }
            let primary = later(a, b)
            if primary != 0 { return primary < 0 }
            if a.absent != b.absent { return a.absent > b.absent }
            let byName = a.name.compare(b.name, options: [], range: nil, locale: Locale(identifier: "ar"))
            if byName != .orderedSame { return byName == .orderedAscending }
            return first.offset < second.offset
        }
        return sorted.map { $0.element }
    }

    // MARK: What the screen asks the route for

    /// The selection sent to the route: chosen students (detailed reports only); else classes (a grade with none chosen counts whole); else grades;
    /// else the whole school.
    static func scopeItems(_ scope: ReportScope, setup: ReportSetup, mode: String) -> [URLQueryItem] {
        if mode == "detail", !scope.people.isEmpty {
            return [URLQueryItem(name: "students", value: scope.people.map { $0.id }.joined(separator: ","))]
        }
        if !scope.classes.isEmpty {
            var keys: [String] = []
            for grade in scope.grades {
                let chosen = scope.classes.filter { $0.hasPrefix(grade + "|") }
                if !chosen.isEmpty {
                    keys += chosen
                } else {
                    let all: [String] = setup.grades.first(where: { $0.grade == grade })?.classes ?? []
                    keys += all.map { classKey(grade, $0) }
                }
            }
            return [URLQueryItem(name: "classes", value: keys.joined(separator: ","))]
        }
        if !scope.grades.isEmpty {
            return [URLQueryItem(name: "grades", value: scope.grades.joined(separator: ","))]
        }
        return []
    }

    static func reportQuery(period: ReportPeriod, mode: String, scope: ReportScope, setup: ReportSetup) -> [URLQueryItem] {
        scopeItems(scope, setup: setup, mode: mode) + [
            URLQueryItem(name: "from", value: period.from), URLQueryItem(name: "to", value: period.to), URLQueryItem(name: "mode", value: mode),
        ]
    }

    /// What the person sees as the selection: «كل المدرسة», the grades, the classes, or the number of chosen students.
    static func scopeText(_ scope: ReportScope, mode: String, arabic: Bool) -> String {
        if !scope.people.isEmpty && mode == "detail" {
            return arabic ? String(scope.people.count) + " طالب محدد" : String(scope.people.count) + " chosen student(s)"
        }
        if !scope.classes.isEmpty { return scope.classes.map { $0.replacingOccurrences(of: "|", with: " / ") }.joined(separator: "، ") }
        if !scope.grades.isEmpty { return scope.grades.joined(separator: "، ") }
        return arabic ? "كل المدرسة" : "The whole school"
    }
}
