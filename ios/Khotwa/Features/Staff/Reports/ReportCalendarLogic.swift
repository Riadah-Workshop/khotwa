import Foundation

/// What is wrong with a school calendar a person typed (the website's CalendarProblem).
enum CalendarProblem: Equatable {
    case shape, dates, order, outside, long
}

/// Two dates the person is editing: the school year, or one term.
struct CalendarSpan: Equatable {
    var from: String
    var to: String
}

/// The school calendar while it is being edited: the year and its terms (the number of terms stays as it is).
struct CalendarDraft: Equatable {
    var year: CalendarSpan
    var terms: [CalendarSpan]

    init(_ calendar: ReportCalendar) {
        year = CalendarSpan(from: calendar.year.from, to: calendar.year.to)
        terms = calendar.terms.map { CalendarSpan(from: $0.from, to: $0.to) }
    }

    var calendar: ReportCalendar {
        ReportCalendar(year: ReportTerm(from: year.from, to: year.to), terms: terms.map { ReportTerm(from: $0.from, to: $0.to) })
    }
}

/// What the route is sent to save, or to go back to the default calendar.
struct ReportCalendarPayload: Encodable {
    let op: String
    let calendar: ReportCalendar
}

struct ReportResetPayload: Encodable {
    let op: String
}

extension ReportLogic {
    static let termsMin = 1
    static let termsMax = 4

    /// A calendar a person typed: the year, and one to four terms inside it, in order and not overlapping. nil means it is fine.
    /// The checks come in the website's order, so the same calendar is refused for the same reason.
    static func checkCalendar(_ calendar: ReportCalendar) -> CalendarProblem? {
        let spans: [ReportTerm] = [calendar.year] + calendar.terms
        if calendar.terms.count < termsMin || calendar.terms.count > termsMax { return .shape }
        if spans.contains(where: { !isIsoDay($0.from) || !isIsoDay($0.to) }) { return .shape }
        if spans.contains(where: { $0.from > $0.to }) { return .dates }
        if spanDays(calendar.year.from, calendar.year.to) > maxDays { return .long }
        if calendar.terms.contains(where: { $0.from < calendar.year.from || $0.to > calendar.year.to }) { return .outside }
        for index in 1..<max(1, calendar.terms.count) where calendar.terms[index].from <= calendar.terms[index - 1].to { return .order }
        return nil
    }

    static func calendarProblemText(_ problem: CalendarProblem, arabic: Bool) -> String {
        switch problem {
        case .shape: return arabic ? "التقويم الدراسي غير صحيح" : "The school calendar is not right"
        case .dates: return arabic ? "تاريخ البداية يجب ألا يكون بعد تاريخ النهاية" : "A start date cannot be after its end date"
        case .long: return arabic ? "العام الدراسي أطول من المسموح (أكثر من 400 يوم)" : "The school year is longer than allowed (over 400 days)"
        case .outside: return arabic ? "يجب أن يقع كل فصل دراسي داخل العام الدراسي" : "Every term must fall inside the school year"
        case .order: return arabic ? "الفصول الدراسية يجب أن تتتابع دون تداخل" : "The terms must follow one another without overlapping"
        }
    }

    /// Why the calendar on screen is only an approximation (it is shown until the school saves its own).
    static func approximateCalendarText(stale: Bool, arabic: Bool) -> String {
        if stale {
            return arabic
                ? "انتهى العام الدراسي المحفوظ، فعُرض التقويم التقريبي لعام جديد. عدّله واحفظه."
                : "The saved school year is over, so an approximate calendar for the new year is shown. Change it and save."
        }
        return arabic
            ? "هذا تقويم تقريبي وليس التقويم الرسمي للوزارة. عدّل التواريخ بحسب تقويم مدرستك ثم احفظ."
            : "This is an approximate calendar, not the Ministry’s. Set the dates of your school and save."
    }
}
