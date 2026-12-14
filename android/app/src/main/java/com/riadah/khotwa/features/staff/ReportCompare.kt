package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.ReportClass
import com.riadah.khotwa.core.ReportText
import kotlin.math.floor

/** Whether absence got better or worse from one period (or class, or student) to another. Fewer absences is better. */
enum class DeltaDirection { BETTER, WORSE, SAME, UNKNOWN }

/** One thing against another: the totals of both, how the rates moved (in percentage points, one decimal) and which way it went. */
data class ReportDelta(
    val before: ReportTotals,
    val after: ReportTotals,
    val attendancePoints: Double?,
    val absencePoints: Double?,
    val latePoints: Double?,
    val absentDays: Int,
    val direction: DeltaDirection,
)

data class ReportClassDelta(val grade: String, val classroom: String, val delta: ReportDelta)

/** The three kinds of comparison on the «المقارنات» tab. */
enum class CompareKind(val raw: String) {
    CLASSES("classes"),
    PERIODS("periods"),
    STUDENT("student"),
}

/** One measure of a comparison chart and its value for each thing compared (null: nothing recorded). */
data class ReportMeasureGroup(val label: ReportText, val values: List<Double?>)

// The comparisons of the attendance reports, the same as the website's lib/attendance-stats.ts and app/attendance-report-panel.tsx.

val ReportLogic.comparedClassesMax: Int get() = 4

/** JavaScript's Math.round: a half goes up, below zero as well (Swift's own rounding sends -2.5 to -3). */
private fun roundHalfUp(value: Double): Double = floor(value + 0.5)

private fun points(before: Double?, after: Double?): Double? {
    val first = before ?: return null
    val second = after ?: return null
    return roundHalfUp((second - first) * 10) / 10
}

/** `before` against `after` (a month against the next, a class against another, a student against himself). */
fun ReportLogic.compare(before: ReportCounting, after: ReportCounting): ReportDelta {
    val first = totals(before)
    val second = totals(after)
    val absence = points(first.absenceRate, second.absenceRate)
    var direction = DeltaDirection.UNKNOWN
    if (absence != null) {
        direction = if (absence <= -0.1) DeltaDirection.BETTER else if (absence >= 0.1) DeltaDirection.WORSE else DeltaDirection.SAME
    }
    return ReportDelta(
        before = first, after = second, attendancePoints = points(first.attendanceRate, second.attendanceRate), absencePoints = absence,
        latePoints = points(first.lateRate, second.lateRate), absentDays = second.absent - first.absent, direction = direction,
    )
}

/**
 * Classes recorded in both periods, with how each changed: the one that got worse first, then the ones that got better (a class without a
 * rate in either period last). The order within a tie is the order of a school roll.
 */
fun ReportLogic.compareClasses(before: List<ReportClass>, after: List<ReportClass>): List<ReportClassDelta> {
    val earlier = mutableMapOf<String, ReportClass>()
    for (row in before) earlier[classKey(row.grade, row.classroom)] = row
    val rows = mutableListOf<ReportClassDelta>()
    for (row in after) {
        val other = earlier[classKey(row.grade, row.classroom)] ?: continue
        rows.add(ReportClassDelta(row.grade, row.classroom, compare(other.counts, row.counts)))
    }
    val order = rolled(rows) { RollKey(it.grade, it.classroom, "") }
    val numbered = order.withIndex().toList()
    val sorted = numbered.sortedWith(Comparator { first, second ->
        val one = first.value.delta.absencePoints
        val two = second.value.delta.absencePoints
        if (one != null && two != null && one != two) return@Comparator if (one > two) -1 else 1
        if (one == null && two != null) return@Comparator 1
        if (one != null && two == null) return@Comparator -1
        first.index.compareTo(second.index)
    })
    return sorted.map { it.value }
}

fun ReportLogic.directionText(direction: DeltaDirection): ReportText = when (direction) {
    DeltaDirection.BETTER -> ReportText("تحسّن", "Better")
    DeltaDirection.WORSE -> ReportText("تراجع", "Worse")
    DeltaDirection.SAME -> ReportText("مستقر", "Steady")
    DeltaDirection.UNKNOWN -> ReportText("لا توجد بيانات للمقارنة", "Nothing to compare")
}

fun ReportLogic.directionMark(direction: DeltaDirection): String = when (direction) {
    DeltaDirection.BETTER -> "▼"
    DeltaDirection.WORSE -> "▲"
    DeltaDirection.SAME -> "＝"
    DeltaDirection.UNKNOWN -> "—"
}

/** «+1.5», «-1.5» or «0»: how the absence rate moved, with its sign. */
fun ReportLogic.signedPoints(value: Double): String = (if (value > 0) "+" else "") + number(value)

/** What the chip beside a comparison says: «▼ تحسّن -1.5». */
fun ReportLogic.deltaChip(delta: ReportDelta, arabic: Boolean): String {
    val name = directionText(delta.direction)
    var text = directionMark(delta.direction) + " " + (if (arabic) name.ar else name.en)
    val moved = delta.absencePoints
    if (moved != null) text += " " + ltr(signedPoints(moved))
    return text
}

/** The sentence under «كيف تغيّر الغياب؟», for a period against another. */
fun ReportLogic.periodsSentence(delta: ReportDelta, arabic: Boolean): String {
    val before = delta.before.absenceRate
    val after = delta.after.absenceRate
    if (delta.direction == DeltaDirection.UNKNOWN || before == null || after == null) {
        return if (arabic) "لا توجد بيانات كافية في إحدى الفترتين." else "One of the two periods has no records."
    }
    val days = delta.before.absent.toString() + (if (arabic) " إلى " else " to ") + delta.after.absent.toString()
    if (arabic) {
        val from = ltr(number(before) + "%")
        val to = ltr(number(after) + "%")
        val rates = "نسبة الغياب من " + from + " إلى " + to
        return rates + "، وأيام الغياب من " + days + "."
    }
    val rates = "Absence went from " + number(before) + "% to " + number(after) + "%"
    return rates + ", and days of absence from " + days + "."
}

/** The sentence under the student's name, for him against himself. */
fun ReportLogic.studentSentence(delta: ReportDelta, arabic: Boolean): String {
    if (delta.direction == DeltaDirection.UNKNOWN) {
        return if (arabic) "لا يوجد رصد لهذا الطالب في إحدى الفترتين." else "This student has no records in one of the two periods."
    }
    val absent = delta.before.absent.toString() + (if (arabic) " ثم " else ", then ") + delta.after.absent.toString()
    val late = delta.before.late.toString() + (if (arabic) " ثم " else ", then ") + delta.after.late.toString()
    if (arabic) return "أيام الغياب: " + absent + ". أيام التأخر: " + late + "."
    return "Days absent: " + absent + ". Days late: " + late + "."
}

/** The period before this one, for «this against the one before»; null when there is none (a school year, two dates, the first term). */
fun ReportLogic.previousOptions(pick: PeriodPick): PeriodPick? = when (pick.kind) {
    PeriodKind.WEEK, PeriodKind.MONTH -> pick.copy(offset = pick.offset - 1)
    PeriodKind.TERM -> if (pick.term > 1) pick.copy(term = pick.term - 1) else null
    PeriodKind.YEAR, PeriodKind.CUSTOM -> null
}

/** The period to compare with when the person has not chosen one: the one before, or the first of this month up to today. */
fun ReportLogic.defaultOtherPick(pick: PeriodPick, today: String): PeriodPick {
    previousOptions(pick)?.let { return it }
    var other = pick.copy(kind = PeriodKind.CUSTOM)
    if (other.from.isEmpty()) other = other.copy(from = today.take(8) + "01")
    if (other.to.isEmpty()) other = other.copy(to = today)
    return other
}

/** What the chart and the table of a comparison say: the same three measures for each thing compared. */
fun ReportLogic.measureGroups(totals: List<ReportTotals>): List<ReportMeasureGroup> = listOf(
    ReportMeasureGroup(ReportText("الحضور", "Attendance"), totals.map { it.attendanceRate }),
    ReportMeasureGroup(ReportText("الغياب", "Absence"), totals.map { it.absenceRate }),
    ReportMeasureGroup(ReportText("التأخر", "Late"), totals.map { it.lateRate }),
)

/** «السابقة: …» and «الحالية: …» for a period against another. */
fun ReportLogic.periodSeriesNames(before: ReportPeriod, now: ReportPeriod?, arabic: Boolean): List<String> {
    val nowLabel = now?.label ?: ReportText("", "")
    if (arabic) return listOf("السابقة: " + before.label.ar, "الحالية: " + nowLabel.ar)
    return listOf("Before: " + before.label.en, "Now: " + nowLabel.en)
}
