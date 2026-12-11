import Foundation

/// Whether absence got better or worse from one period (or class, or student) to another. Fewer absences is better.
enum DeltaDirection: Equatable {
    case better, worse, same, unknown
}

/// One thing against another: the totals of both, how the rates moved (in percentage points, one decimal) and which way it went.
struct ReportDelta: Equatable {
    let before: ReportTotals
    let after: ReportTotals
    let attendancePoints: Double?
    let absencePoints: Double?
    let latePoints: Double?
    let absentDays: Int
    let direction: DeltaDirection
}

struct ReportClassDelta: Equatable {
    let grade: String
    let classroom: String
    let delta: ReportDelta
}

/// The three kinds of comparison on the «المقارنات» tab.
enum CompareKind: String, CaseIterable, Equatable {
    case classes, periods, student
}

/// The comparisons of the attendance reports, the same as the website's lib/attendance-stats.ts and app/attendance-report-panel.tsx.
extension ReportLogic {
    static let comparedClassesMax = 4

    /// JavaScript's Math.round: a half goes up, below zero as well (Swift's own rounding sends -2.5 to -3).
    private static func roundHalfUp(_ value: Double) -> Double { (value + 0.5).rounded(.down) }

    private static func points(_ before: Double?, _ after: Double?) -> Double? {
        guard let first = before, let second = after else { return nil }
        return roundHalfUp((second - first) * 10) / 10
    }

    /// `before` against `after` (a month against the next, a class against another, a student against himself).
    static func compare(_ before: ReportCounting, _ after: ReportCounting) -> ReportDelta {
        let first = totals(before)
        let second = totals(after)
        let absence = points(first.absenceRate, second.absenceRate)
        var direction = DeltaDirection.unknown
        if let moved = absence {
            direction = moved <= -0.1 ? .better : moved >= 0.1 ? .worse : .same
        }
        return ReportDelta(
            before: first, after: second, attendancePoints: points(first.attendanceRate, second.attendanceRate), absencePoints: absence,
            latePoints: points(first.lateRate, second.lateRate), absentDays: second.absent - first.absent, direction: direction)
    }

    /// Classes recorded in both periods, with how each changed: the one that got worse first, then the ones that got better (a class without a
    /// rate in either period last). The order within a tie is the order of a school roll.
    static func compareClasses(before: [ReportClass], after: [ReportClass]) -> [ReportClassDelta] {
        var earlier: [String: ReportClass] = [:]
        for row in before { earlier[classKey(row.grade, row.classroom)] = row }
        var rows: [ReportClassDelta] = []
        for row in after {
            if let other = earlier[classKey(row.grade, row.classroom)] {
                rows.append(ReportClassDelta(grade: row.grade, classroom: row.classroom, delta: compare(other, row)))
            }
        }
        let order = rolled(rows) { (grade: $0.grade, classroom: $0.classroom, name: "") }
        let numbered = Array(order.enumerated())
        let sorted = numbered.sorted { first, second in
            let one = first.element.delta.absencePoints
            let two = second.element.delta.absencePoints
            if let a = one, let b = two, a != b { return a > b }
            if one == nil, two != nil { return false }
            if one != nil, two == nil { return true }
            return first.offset < second.offset
        }
        return sorted.map { $0.element }
    }

    static func directionText(_ direction: DeltaDirection) -> ReportText {
        switch direction {
        case .better: return ReportText(ar: "تحسّن", en: "Better")
        case .worse: return ReportText(ar: "تراجع", en: "Worse")
        case .same: return ReportText(ar: "مستقر", en: "Steady")
        case .unknown: return ReportText(ar: "لا توجد بيانات للمقارنة", en: "Nothing to compare")
        }
    }

    static func directionMark(_ direction: DeltaDirection) -> String {
        switch direction {
        case .better: return "▼"
        case .worse: return "▲"
        case .same: return "＝"
        case .unknown: return "—"
        }
    }

    /// «+1.5», «-1.5» or «0»: how the absence rate moved, with its sign.
    static func signedPoints(_ value: Double) -> String {
        (value > 0 ? "+" : "") + number(value)
    }

    /// What the chip beside a comparison says: «▼ تحسّن -1.5».
    static func deltaChip(_ delta: ReportDelta, arabic: Bool) -> String {
        let name = directionText(delta.direction)
        var text = directionMark(delta.direction) + " " + (arabic ? name.ar : name.en)
        if let moved = delta.absencePoints { text += " " + ltr(signedPoints(moved)) }
        return text
    }

    /// The sentence under «كيف تغيّر الغياب؟», for a period against another.
    static func periodsSentence(_ delta: ReportDelta, arabic: Bool) -> String {
        guard delta.direction != .unknown, let before = delta.before.absenceRate, let after = delta.after.absenceRate else {
            return arabic ? "لا توجد بيانات كافية في إحدى الفترتين." : "One of the two periods has no records."
        }
        let days: String = String(delta.before.absent) + (arabic ? " إلى " : " to ") + String(delta.after.absent)
        if arabic {
            let from: String = ltr(number(before) + "%")
            let to: String = ltr(number(after) + "%")
            let rates: String = "نسبة الغياب من " + from + " إلى " + to
            return rates + "، وأيام الغياب من " + days + "."
        }
        let rates: String = "Absence went from " + number(before) + "% to " + number(after) + "%"
        return rates + ", and days of absence from " + days + "."
    }

    /// The sentence under the student's name, for him against himself.
    static func studentSentence(_ delta: ReportDelta, arabic: Bool) -> String {
        if delta.direction == .unknown {
            return arabic ? "لا يوجد رصد لهذا الطالب في إحدى الفترتين." : "This student has no records in one of the two periods."
        }
        let absent: String = String(delta.before.absent) + (arabic ? " ثم " : ", then ") + String(delta.after.absent)
        let late: String = String(delta.before.late) + (arabic ? " ثم " : ", then ") + String(delta.after.late)
        if arabic { return "أيام الغياب: " + absent + ". أيام التأخر: " + late + "." }
        return "Days absent: " + absent + ". Days late: " + late + "."
    }

    /// The period before this one, for «this against the one before»; nil when there is none (a school year, two dates, the first term).
    static func previousOptions(_ pick: PeriodPick) -> PeriodPick? {
        var before = pick
        switch pick.kind {
        case .week, .month:
            before.offset = pick.offset - 1
            return before
        case .term:
            if pick.term > 1 {
                before.term = pick.term - 1
                return before
            }
            return nil
        case .year, .custom:
            return nil
        }
    }

    /// The period to compare with when the person has not chosen one: the one before, or the first of this month up to today.
    static func defaultOtherPick(_ pick: PeriodPick, today: String) -> PeriodPick {
        if let before = previousOptions(pick) { return before }
        var other = pick
        other.kind = .custom
        if other.from.isEmpty { other.from = String(today.prefix(8)) + "01" }
        if other.to.isEmpty { other.to = today }
        return other
    }

    /// What the chart and the table of a comparison say: the same three measures for each thing compared.
    static func measureGroups(_ totals: [ReportTotals]) -> [(label: ReportText, values: [Double?])] {
        [
            (label: ReportText(ar: "الحضور", en: "Attendance"), values: totals.map { $0.attendanceRate }),
            (label: ReportText(ar: "الغياب", en: "Absence"), values: totals.map { $0.absenceRate }),
            (label: ReportText(ar: "التأخر", en: "Late"), values: totals.map { $0.lateRate }),
        ]
    }

    /// «السابقة: …» and «الحالية: …» for a period against another.
    static func periodSeriesNames(before: ReportPeriod, now: ReportPeriod?, arabic: Bool) -> [String] {
        let nowLabel: ReportText = now?.label ?? ReportText(ar: "", en: "")
        if arabic { return ["السابقة: " + before.label.ar, "الحالية: " + nowLabel.ar] }
        return ["Before: " + before.label.en, "Now: " + nowLabel.en]
    }
}
