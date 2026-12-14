package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportTerm
import kotlinx.serialization.Serializable

/** What is wrong with a school calendar a person typed (the website's CalendarProblem). */
enum class CalendarProblem { SHAPE, DATES, ORDER, OUTSIDE, LONG }

/** Two dates the person is editing: the school year, or one term. */
data class CalendarSpan(val from: String, val to: String)

/** The school calendar while it is being edited: the year and its terms (the number of terms stays as it is). */
data class CalendarDraft(val year: CalendarSpan, val terms: List<CalendarSpan>) {
    constructor(calendar: ReportCalendar) : this(
        CalendarSpan(calendar.year.from, calendar.year.to),
        calendar.terms.map { CalendarSpan(it.from, it.to) },
    )

    val calendar: ReportCalendar
        get() = ReportCalendar(ReportTerm(year.from, year.to), terms.map { ReportTerm(it.from, it.to) })
}

/** What the route is sent to save, or to go back to the default calendar. */
@Serializable
data class ReportCalendarPayload(val op: String, val calendar: ReportCalendar)

@Serializable
data class ReportResetPayload(val op: String)

val ReportLogic.termsMin: Int get() = 1
val ReportLogic.termsMax: Int get() = 4

/**
 * A calendar a person typed: the year, and one to four terms inside it, in order and not overlapping. null means it is fine.
 * The checks come in the website's order, so the same calendar is refused for the same reason.
 */
fun ReportLogic.checkCalendar(calendar: ReportCalendar): CalendarProblem? {
    val spans: List<ReportTerm> = listOf(calendar.year) + calendar.terms
    if (calendar.terms.size < termsMin || calendar.terms.size > termsMax) return CalendarProblem.SHAPE
    if (spans.any { !isIsoDay(it.from) || !isIsoDay(it.to) }) return CalendarProblem.SHAPE
    if (spans.any { it.from > it.to }) return CalendarProblem.DATES
    if (spanDays(calendar.year.from, calendar.year.to) > ReportLogic.maxDays) return CalendarProblem.LONG
    if (calendar.terms.any { it.from < calendar.year.from || it.to > calendar.year.to }) return CalendarProblem.OUTSIDE
    for (index in 1 until maxOf(1, calendar.terms.size)) {
        if (calendar.terms[index].from <= calendar.terms[index - 1].to) return CalendarProblem.ORDER
    }
    return null
}

fun ReportLogic.calendarProblemText(problem: CalendarProblem, arabic: Boolean): String = when (problem) {
    CalendarProblem.SHAPE -> if (arabic) "التقويم الدراسي غير صحيح" else "The school calendar is not right"
    CalendarProblem.DATES -> if (arabic) "تاريخ البداية يجب ألا يكون بعد تاريخ النهاية" else "A start date cannot be after its end date"
    CalendarProblem.LONG -> if (arabic) "العام الدراسي أطول من المسموح (أكثر من 400 يوم)" else "The school year is longer than allowed (over 400 days)"
    CalendarProblem.OUTSIDE -> if (arabic) "يجب أن يقع كل فصل دراسي داخل العام الدراسي" else "Every term must fall inside the school year"
    CalendarProblem.ORDER -> if (arabic) "الفصول الدراسية يجب أن تتتابع دون تداخل" else "The terms must follow one another without overlapping"
}

/** Why the calendar on screen is only an approximation (it is shown until the school saves its own). */
fun ReportLogic.approximateCalendarText(stale: Boolean, arabic: Boolean): String {
    if (stale) {
        return if (arabic) {
            "انتهى العام الدراسي المحفوظ، فعُرض التقويم التقريبي لعام جديد. عدّله واحفظه."
        } else {
            "The saved school year is over, so an approximate calendar for the new year is shown. Change it and save."
        }
    }
    return if (arabic) {
        "هذا تقويم تقريبي وليس التقويم الرسمي للوزارة. عدّل التواريخ بحسب تقويم مدرستك ثم احفظ."
    } else {
        "This is an approximate calendar, not the Ministry’s. Set the dates of your school and save."
    }
}
