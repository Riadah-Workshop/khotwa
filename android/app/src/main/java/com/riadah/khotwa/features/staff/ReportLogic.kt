package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.ReportBand
import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportClass
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportDay
import com.riadah.khotwa.core.ReportPerson
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.core.ReportStudent
import com.riadah.khotwa.core.ReportText
import com.riadah.khotwa.features.absence.NoorReport
import java.text.Collator
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** The counts every report row carries. */
interface ReportCounting {
    val present: Int
    val late: Int
    val absent: Int
}

data class ReportCounts(
    override val present: Int = 0,
    override val late: Int = 0,
    override val absent: Int = 0,
) : ReportCounting

// The server's rows (core/Models.kt) carry the same three counts; these read them as ReportCounting (the Swift extensions that conform them).
val ReportDay.counts: ReportCounts get() = ReportCounts(present, late, absent)
val ReportClass.counts: ReportCounts get() = ReportCounts(present, late, absent)
val ReportStudent.counts: ReportCounts get() = ReportCounts(present, late, absent)

/** Rates are percentages with one decimal, and null (never 0) when nothing was recorded. */
data class ReportTotals(
    override val present: Int,
    override val late: Int,
    override val absent: Int,
    val recorded: Int,
    val attendanceRate: Double?,
    val absenceRate: Double?,
    val lateRate: Double?,
) : ReportCounting

enum class PeriodKind(val raw: String) {
    WEEK("week"),
    MONTH("month"),
    TERM("term"),
    YEAR("year"),
    CUSTOM("custom"),
}

data class ReportPeriod(val kind: PeriodKind, val from: String, val to: String, val label: ReportText)

/** What the person chose for a period: a kind and which one (back and forth for weeks and months, a term number, or two dates). */
data class PeriodPick(
    val kind: PeriodKind = PeriodKind.MONTH,
    val offset: Int = 0,
    val term: Int = 1,
    val from: String = "",
    val to: String = "",
)

enum class BucketUnit { DAY, WEEK, MONTH }

data class ReportBucket(
    val key: String,
    val from: String,
    val to: String,
    val unit: BucketUnit,
    val label: ReportText,
    override val present: Int,
    override val late: Int,
    override val absent: Int,
) : ReportCounting

data class ReportWeekday(
    val weekday: Int,
    val days: Int,
    val name: ReportText,
    override val present: Int,
    override val late: Int,
    override val absent: Int,
) : ReportCounting

data class ReportGradeRow(
    val grade: String,
    val classes: Int,
    val students: Int,
    override val present: Int,
    override val late: Int,
    override val absent: Int,
) : ReportCounting

data class ReportRanked<Row>(val row: Row, val totals: ReportTotals)

enum class RankBy { ABSENCE_RATE, ATTENDANCE_RATE, LATE_RATE }

enum class StudentSort { ABSENT, LATE, RATE, NAME }

enum class InsightTone { GOOD, WARN, INFO }

data class ReportInsight(val id: String, val tone: InsightTone, val text: ReportText)

data class ReportSummary(
    val totals: ReportTotals,
    val buckets: List<ReportBucket>,
    val weekdays: List<ReportWeekday>,
    val classes: List<ReportClass>,
    val grades: List<ReportGradeRow>,
    val studentsRecorded: Int,
    val studentsWithAbsence: Int,
    val schoolDays: Int,
    val notes: List<ReportInsight>,
)

/** Which grades, classes or students a report is about; nothing chosen means the whole school. */
data class ReportScope(
    val grades: List<String> = emptyList(),
    /** "grade|class" keys, only of the chosen grades. */
    val classes: List<String> = emptyList(),
    val people: List<ReportPerson> = emptyList(),
) {
    val isWholeSchool: Boolean get() = grades.isEmpty() && classes.isEmpty() && people.isEmpty()
}

/** A row's grade, class and name, for sorting the way a school lists a roll. */
data class RollKey(val grade: String, val classroom: String, val name: String)

/**
 * The rules of the attendance and absence reports, the same as the website's lib/attendance-stats.ts (kept in step by
 * scripts/test-ios-app.mjs). The route sends counts by day and by class; every rate, chart figure and note is worked out here, as on the
 * website.
 */
object ReportLogic {
    const val maxDays = 400
    const val gradesMax = 12
    const val classesMax = 60
    const val studentsMax = 50
    const val searchMin = 2
    const val searchMax = 40
    const val nameMax = 50

    val weekdayNames: List<ReportText> = listOf(
        ReportText("الأحد", "Sunday"), ReportText("الاثنين", "Monday"), ReportText("الثلاثاء", "Tuesday"),
        ReportText("الأربعاء", "Wednesday"), ReportText("الخميس", "Thursday"), ReportText("الجمعة", "Friday"),
        ReportText("السبت", "Saturday"),
    )
    val monthNames: List<ReportText> = listOf(
        ReportText("يناير", "January"), ReportText("فبراير", "February"), ReportText("مارس", "March"),
        ReportText("أبريل", "April"), ReportText("مايو", "May"), ReportText("يونيو", "June"),
        ReportText("يوليو", "July"), ReportText("أغسطس", "August"), ReportText("سبتمبر", "September"),
        ReportText("أكتوبر", "October"), ReportText("نوفمبر", "November"), ReportText("ديسمبر", "December"),
    )

    // MARK: Days (a calendar day with no time zone, as the website's noon UTC, so a day never slips)

    private data class DayParts(val year: Int, val month: Int, val day: Int)

    private fun parts(day: String): DayParts? {
        val pieces = day.split("-")
        if (pieces.size != 3 || pieces[0].length != 4 || pieces[1].length != 2 || pieces[2].length != 2) return null
        for (piece in pieces) if (!piece.all { it in '0'..'9' }) return null
        val year = pieces[0].toIntOrNull() ?: return null
        val month = pieces[1].toIntOrNull() ?: return null
        val dayNumber = pieces[2].toIntOrNull() ?: return null
        return DayParts(year, month, dayNumber)
    }

    /** The day, counted leniently as a calendar does (the 30th of February is the 2nd of March); null when it is not written yyyy-MM-dd. */
    private fun date(day: String): LocalDate? {
        val found = parts(day) ?: return null
        return LocalDate.of(found.year, 1, 1).plusMonths((found.month - 1).toLong()).plusDays((found.day - 1).toLong())
    }

    private fun text(date: LocalDate): String =
        String.format(Locale.ROOT, "%04d-%02d-%02d", date.year, date.monthValue, date.dayOfMonth)

    /** A real calendar day written yyyy-MM-dd. */
    fun isIsoDay(value: String): Boolean {
        val found = parts(value) ?: return false
        val moved = date(value) ?: return false
        return moved.year == found.year && moved.monthValue == found.month && moved.dayOfMonth == found.day
    }

    fun addDays(day: String, count: Int): String {
        val start = date(day) ?: return day
        return text(start.plusDays(count.toLong()))
    }

    /** 0 = Sunday ... 6 = Saturday. */
    fun weekdayOf(day: String): Int {
        val start = date(day) ?: return 0
        return start.dayOfWeek.value % 7
    }

    /** How many days from `from` to `to`, both included. */
    fun spanDays(from: String, to: String): Int {
        val a = date(from) ?: return 0
        val b = date(to) ?: return 0
        return ChronoUnit.DAYS.between(a, b).toInt() + 1
    }

    private fun yearOf(day: String): Int = day.take(4).toIntOrNull() ?: 0
    private fun monthOf(day: String): Int = max(0, min(11, (day.drop(5).take(2).toIntOrNull() ?: 1) - 1))
    private fun dayNo(day: String): Int = day.drop(8).take(2).toIntOrNull() ?: 1

    /** "7 ديسمبر" */
    fun shortDay(day: String): ReportText {
        val month = monthNames[monthOf(day)]
        return ReportText(dayNo(day).toString() + " " + month.ar, dayNo(day).toString() + " " + month.en.take(3))
    }

    /** "7 ديسمبر – 13 ديسمبر 2026" (the year once when both ends are in it). */
    fun formatRange(from: String, to: String): ReportText {
        fun one(day: String, withYear: Boolean): ReportText {
            val month = monthNames[monthOf(day)]
            val year = if (withYear) " " + yearOf(day) else ""
            return ReportText(dayNo(day).toString() + " " + month.ar + year, dayNo(day).toString() + " " + month.en + year)
        }
        if (from == to) return one(from, true)
        val sameYear = yearOf(from) == yearOf(to)
        val a = one(from, !sameYear)
        val b = one(to, true)
        return ReportText(a.ar + " – " + b.ar, a.en + " – " + b.en)
    }

    // MARK: Periods

    private fun clamp(kind: PeriodKind, from: String, to: String, label: ReportText?, today: String): ReportPeriod? {
        val end = if (to > today) today else to
        if (from > end) return null
        return ReportPeriod(kind, from, end, label ?: formatRange(from, end))
    }

    private fun lastDay(year: Int, monthIndex: Int): String {
        val first = String.format(Locale.ROOT, "%04d-%02d-01", year, monthIndex + 1)
        val start = date(first) ?: return first
        return String.format(Locale.ROOT, "%04d-%02d-%02d", year, monthIndex + 1, start.lengthOfMonth())
    }

    /**
     * One of the periods a report is asked for. A week starts on Sunday, a month is the calendar month, a term and the year come from the
     * school calendar. `offset` goes back (0 = this one, -1 = the one before). A period never reaches past today; one that has not begun is null.
     */
    fun resolve(pick: PeriodPick, today: String, calendar: ReportCalendar): ReportPeriod? {
        val back = min(0, max(-120, pick.offset))
        return when (pick.kind) {
            PeriodKind.WEEK -> {
                val start = addDays(today, -weekdayOf(today) + back * 7)
                clamp(PeriodKind.WEEK, start, addDays(start, 6), null, today)
            }
            PeriodKind.MONTH -> {
                val total = yearOf(today) * 12 + monthOf(today) + back
                val year = total / 12
                val month = total % 12
                val name = monthNames[month]
                val label = ReportText(name.ar + " " + year, name.en + " " + year)
                clamp(PeriodKind.MONTH, String.format(Locale.ROOT, "%04d-%02d-01", year, month + 1), lastDay(year, month), label, today)
            }
            PeriodKind.TERM -> {
                val index = pick.term - 1
                if (index < 0 || index >= calendar.terms.size) return null
                val term = calendar.terms[index]
                val label = ReportText("الفصل الدراسي " + (index + 1), "Term " + (index + 1))
                clamp(PeriodKind.TERM, term.from, term.to, label, today)
            }
            PeriodKind.YEAR ->
                clamp(PeriodKind.YEAR, calendar.year.from, calendar.year.to, ReportText("العام الدراسي", "School year"), today)
            PeriodKind.CUSTOM -> {
                if (!isIsoDay(pick.from) || !isIsoDay(pick.to) || pick.from > pick.to || spanDays(pick.from, pick.to) > maxDays) return null
                clamp(PeriodKind.CUSTOM, pick.from, pick.to, null, today)
            }
        }
    }

    /** The 1-based number of the term `today` is in; before the first term it is 1, between terms the one that ended last, after the last the last. */
    fun currentTerm(calendar: ReportCalendar, today: String): Int {
        var found = 1
        calendar.terms.forEachIndexed { index, term -> if (term.from <= today) found = index + 1 }
        return found
    }

    // MARK: Totals and rates

    /** Swift's `rounded()`: a half goes away from zero. */
    private fun roundAway(value: Double): Double = if (value >= 0) floor(value + 0.5) else -floor(-value + 0.5)

    fun percent(part: Int, whole: Int): Double? =
        if (whole > 0) roundAway((1000.0 * part) / whole.toDouble()) / 10 else null

    fun sum(rows: List<ReportCounting>): ReportCounts {
        var present = 0
        var late = 0
        var absent = 0
        for (row in rows) {
            present += row.present
            late += row.late
            absent += row.absent
        }
        return ReportCounts(present, late, absent)
    }

    @JvmName("sumDays")
    fun sum(rows: List<ReportDay>): ReportCounts = sum(rows.map { it.counts })

    fun totals(counts: ReportCounting): ReportTotals {
        val recorded = counts.present + counts.late + counts.absent
        return ReportTotals(
            present = counts.present, late = counts.late, absent = counts.absent, recorded = recorded,
            attendanceRate = percent(counts.present + counts.late, recorded), absenceRate = percent(counts.absent, recorded),
            lateRate = percent(counts.late, recorded),
        )
    }

    fun totals(row: ReportDay): ReportTotals = totals(row.counts)
    fun totals(row: ReportClass): ReportTotals = totals(row.counts)
    fun totals(row: ReportStudent): ReportTotals = totals(row.counts)

    // MARK: Trend: days, weeks or months

    /** A short period is drawn day by day, a term week by week, a year month by month. */
    fun bucketUnit(from: String, to: String): BucketUnit {
        val days = spanDays(from, to)
        if (days <= 31) return BucketUnit.DAY
        return if (days <= 140) BucketUnit.WEEK else BucketUnit.MONTH
    }

    fun bucketDays(days: List<ReportDay>, from: String, to: String): List<ReportBucket> {
        val unit = bucketUnit(from, to)
        val order = mutableListOf<String>()
        val buckets = mutableMapOf<String, ReportBucket>()
        for (row in days.sortedBy { it.date }) {
            if (row.date < from || row.date > to || row.present + row.late + row.absent == 0) continue
            val start = when (unit) {
                BucketUnit.DAY -> row.date
                BucketUnit.WEEK -> addDays(row.date, -weekdayOf(row.date))
                BucketUnit.MONTH -> row.date.take(7) + "-01"
            }
            if (buckets[start] == null) {
                val label = if (unit == BucketUnit.MONTH) {
                    val month = monthNames[monthOf(start)]
                    ReportText(month.ar, month.en.take(3))
                } else {
                    shortDay(start)
                }
                buckets[start] = ReportBucket(start, start, row.date, unit, label, 0, 0, 0)
                order.add(start)
            }
            val bucket = buckets[start] ?: continue
            buckets[start] = bucket.copy(
                present = bucket.present + row.present,
                late = bucket.late + row.late,
                absent = bucket.absent + row.absent,
                to = row.date,
            )
        }
        return order.mapNotNull { buckets[it] }
    }

    /** Sunday to Saturday, only the weekdays somebody was recorded on, with how many school days each had. */
    fun weekdayProfile(days: List<ReportDay>): List<ReportWeekday> {
        val rows = mutableMapOf<Int, ReportWeekday>()
        for (row in days) {
            if (row.present + row.late + row.absent <= 0) continue
            val weekday = weekdayOf(row.date)
            val entry = rows[weekday] ?: ReportWeekday(weekday, 0, weekdayNames[weekday], 0, 0, 0)
            rows[weekday] = entry.copy(
                days = entry.days + 1,
                present = entry.present + row.present,
                late = entry.late + row.late,
                absent = entry.absent + row.absent,
            )
        }
        return rows.values.sortedBy { it.weekday }
    }

    // MARK: Classes and grades

    fun classKey(grade: String, classroom: String): String = "$grade|$classroom"

    private val arabicLocale: Locale = Locale.forLanguageTag("ar")

    /** Case and diacritics do not count (Collator's primary strength), as Swift's .caseInsensitive and .diacriticInsensitive. */
    private fun looseCollator(): Collator = Collator.getInstance(arabicLocale).apply { strength = Collator.PRIMARY }

    private fun strictCollator(): Collator = Collator.getInstance(arabicLocale).apply { strength = Collator.TERTIARY }

    /** Splits a text into runs of digits and runs of anything else. */
    private fun runs(text: String): List<String> {
        val out = mutableListOf<String>()
        val current = StringBuilder()
        var digits = false
        for (char in text) {
            val isDigit = char in '0'..'9'
            if (current.isNotEmpty() && isDigit != digits) {
                out.add(current.toString())
                current.setLength(0)
            }
            digits = isDigit
            current.append(char)
        }
        if (current.isNotEmpty()) out.add(current.toString())
        return out
    }

    /** Swift's compare with .numeric, .caseInsensitive and .diacriticInsensitive in Arabic: «2» before «10», case and marks ignored. */
    private fun naturalCompare(a: String, b: String): Int {
        val collator = looseCollator()
        val left = runs(a)
        val right = runs(b)
        for (index in 0 until min(left.size, right.size)) {
            val x = left[index]
            val y = right[index]
            val numbers = x[0] in '0'..'9' && y[0] in '0'..'9'
            val result = if (numbers) {
                val p = x.trimStart('0')
                val q = y.trimStart('0')
                if (p.length != q.length) p.length.compareTo(q.length) else p.compareTo(q)
            } else {
                collator.compare(x, y)
            }
            if (result != 0) return result
        }
        return left.size.compareTo(right.size)
    }

    /** Grade, then class, then name, the way a school lists a roll (the website's sortStudents). null when the two are alike. */
    private fun rollBefore(a: RollKey, b: RollKey): Boolean? {
        val rankA = NoorReport.gradeRank(a.grade)
        val rankB = NoorReport.gradeRank(b.grade)
        if (rankA != rankB) return rankA < rankB
        val byGrade = naturalCompare(NoorReport.norm(a.grade), NoorReport.norm(b.grade))
        if (byGrade != 0) return byGrade < 0
        val byClass = naturalCompare(NoorReport.norm(a.classroom), NoorReport.norm(b.classroom))
        if (byClass != 0) return byClass < 0
        val byName = strictCollator().compare(a.name, b.name)
        if (byName != 0) return byName < 0
        return null
    }

    private fun Boolean.order(): Int = if (this) -1 else 1

    fun <T> rolled(rows: List<T>, key: (T) -> RollKey): List<T> {
        val numbered = rows.withIndex().toList()
        val sorted = numbered.sortedWith(Comparator { first, second ->
            val before = rollBefore(key(first.value), key(second.value))
            before?.order() ?: first.index.compareTo(second.index)
        })
        return sorted.map { it.value }
    }

    fun sortedClasses(rows: List<ReportClass>): List<ReportClass> = rolled(rows) { RollKey(it.grade, it.classroom, "") }

    fun gradeRows(classes: List<ReportClass>): List<ReportGradeRow> {
        val order = mutableListOf<String>()
        val grades = mutableMapOf<String, ReportGradeRow>()
        for (row in classes) {
            val entry = grades[row.grade] ?: ReportGradeRow(row.grade, 0, 0, 0, 0, 0)
            if (grades[row.grade] == null) order.add(row.grade)
            grades[row.grade] = entry.copy(
                classes = entry.classes + 1,
                students = entry.students + row.students,
                present = entry.present + row.present,
                late = entry.late + row.late,
                absent = entry.absent + row.absent,
            )
        }
        val rows = order.mapNotNull { grades[it] }
        return rolled(rows) { RollKey(it.grade, "", "") }
    }

    private fun measure(totals: ReportTotals, by: RankBy): Double? = when (by) {
        RankBy.ABSENCE_RATE -> totals.absenceRate
        RankBy.ATTENDANCE_RATE -> totals.attendanceRate
        RankBy.LATE_RATE -> totals.lateRate
    }

    private fun <Row> rankRows(rows: List<Row>, by: RankBy, counts: (Row) -> ReportCounting): List<ReportRanked<Row>> {
        val numbered = rows.mapIndexed { index, row -> index to ReportRanked(row, totals(counts(row))) }
        val sorted = numbered.sortedWith(Comparator { first, second ->
            val x = measure(first.second.totals, by)
            val y = measure(second.second.totals, by)
            when {
                x == null && y == null -> first.first.compareTo(second.first)
                x == null -> 1
                y == null -> -1
                x == y -> first.first.compareTo(second.first)
                by == RankBy.ATTENDANCE_RATE -> if (x < y) -1 else 1
                else -> if (x > y) -1 else 1
            }
        })
        return sorted.map { it.second }
    }

    /** Classes (or grades) from the worst to the best by the chosen measure; one nobody was recorded in comes last. */
    fun <Row : ReportCounting> rank(rows: List<Row>, by: RankBy = RankBy.ABSENCE_RATE): List<ReportRanked<Row>> =
        rankRows(rows, by) { it }

    @JvmName("rankClasses")
    fun rank(rows: List<ReportClass>, by: RankBy = RankBy.ABSENCE_RATE): List<ReportRanked<ReportClass>> =
        rankRows(rows, by) { it.counts }

    // MARK: Reading the numbers back to the person

    /** Keeps a number and its % sign together when it sits inside Arabic text (otherwise the sign can land on the wrong side). */
    fun ltr(text: String): String = "\u2066" + text + "\u2069"

    /** 95 or 95.3, as JavaScript writes the number. */
    fun number(value: Double): String =
        if (value == floor(value) && !value.isInfinite()) value.toLong().toString() else value.toString()

    fun rate(value: Double?): String {
        val found = value ?: return "—"
        return ltr(number(found) + "%")
    }

    fun insights(
        totals: ReportTotals,
        classes: List<ReportClass>,
        weekdays: List<ReportWeekday>,
        buckets: List<ReportBucket>,
        bands: List<ReportBand>,
    ): List<ReportInsight> {
        if (totals.recorded == 0) return emptyList()
        val list = mutableListOf<ReportInsight>()
        val attendance = rate(totals.attendanceRate)
        val level = totals.attendanceRate ?: 0.0
        if (level >= 95) {
            list.add(ReportInsight("rate", InsightTone.GOOD, ReportText("نسبة الحضور " + attendance + " في هذه الفترة، وهي مرتفعة.", "Attendance was " + attendance + " in this period, which is high.")))
        } else if (level < 90) {
            list.add(ReportInsight("rate", InsightTone.WARN, ReportText("نسبة الحضور " + attendance + " فقط في هذه الفترة، وتحتاج إلى متابعة.", "Attendance was only " + attendance + " in this period and needs follow-up.")))
        } else {
            list.add(ReportInsight("rate", InsightTone.INFO, ReportText("نسبة الحضور " + attendance + " في هذه الفترة.", "Attendance was " + attendance + " in this period.")))
        }
        classNote(classes)?.let { list.add(it) }
        weekdayNote(weekdays)?.let { list.add(it) }
        heavyNote(bands)?.let { list.add(it) }
        trendNote(buckets)?.let { list.add(it) }
        return list
    }

    private fun classNote(classes: List<ReportClass>): ReportInsight? {
        val enough = classes.filter { it.present + it.late + it.absent >= 20 }
        val ranked = rank(enough, RankBy.ABSENCE_RATE)
        if (ranked.size < 2) return null
        val worst = ranked.first()
        val best = ranked.last()
        val high = worst.totals.absenceRate ?: 0.0
        val low = best.totals.absenceRate ?: 0.0
        if (high - low < 1) return null
        val worstName = worst.row.grade + " / " + worst.row.classroom
        val bestName = best.row.grade + " / " + best.row.classroom
        val arabic = "أعلى نسبة غياب في " + worstName + " (" + rate(worst.totals.absenceRate) + ")، وأقلها في " + bestName + " (" + rate(best.totals.absenceRate) + ")."
        val english = "Highest absence in " + worstName + " (" + rate(worst.totals.absenceRate) + "), lowest in " + bestName + " (" + rate(best.totals.absenceRate) + ")."
        return ReportInsight("class", InsightTone.WARN, ReportText(arabic, english))
    }

    private data class RatedDay(val offset: Int, val row: ReportWeekday, val rate: Double)

    private fun weekdayNote(weekdays: List<ReportWeekday>): ReportInsight? {
        val rated = weekdays.mapIndexed { index, row -> RatedDay(index, row, totals(row).absenceRate ?: 0.0) }
        val byDay = rated.sortedWith(Comparator { a, b ->
            if (a.rate != b.rate) (if (a.rate > b.rate) -1 else 1) else a.offset.compareTo(b.offset)
        })
        if (byDay.size < 2) return null
        val top = byDay.first()
        val bottom = byDay.last()
        if (top.rate - bottom.rate < 1) return null
        val arabic = "أكثر الأيام غياباً: " + top.row.name.ar + " (" + rate(top.rate) + ")."
        val english = "The day with most absence: " + top.row.name.en + " (" + rate(top.rate) + ")."
        return ReportInsight("weekday", InsightTone.INFO, ReportText(arabic, english))
    }

    private fun heavyNote(bands: List<ReportBand>): ReportInsight? {
        val heavy = bands.filter { it.id == "6-9" || it.id == "10+" }.sumOf { it.count }
        if (heavy <= 0) return null
        val word = if (heavy == 1) "طالب" else if (heavy <= 10) "طلاب" else "طالباً"
        val arabic = heavy.toString() + " " + word + " غابوا 6 أيام أو أكثر في هذه الفترة."
        val english = heavy.toString() + " student" + (if (heavy == 1) "" else "s") + " missed 6 days or more in this period."
        return ReportInsight("heavy", InsightTone.WARN, ReportText(arabic, english))
    }

    private fun trendNote(buckets: List<ReportBucket>): ReportInsight? {
        if (buckets.size < 4) return null
        val half = buckets.size / 2
        val first = totals(sum(buckets.take(half))).absenceRate ?: return null
        val second = totals(sum(buckets.takeLast(half))).absenceRate ?: return null
        if (abs(second - first) < 1) return null
        val before = rate(first)
        val after = rate(second)
        if (second < first) {
            return ReportInsight("trend", InsightTone.GOOD, ReportText("الغياب في تحسن: من " + before + " في النصف الأول إلى " + after + " في النصف الأخير.", "Absence is improving: " + before + " in the first half, " + after + " in the last."))
        }
        return ReportInsight("trend", InsightTone.WARN, ReportText("الغياب في ازدياد: من " + before + " في النصف الأول إلى " + after + " في النصف الأخير.", "Absence is rising: " + before + " in the first half, " + after + " in the last."))
    }

    // MARK: Everything a screen draws from one report

    fun summarize(report: ReportData): ReportSummary {
        val total = totals(sum(report.days))
        val buckets = bucketDays(report.days, report.range.from, report.range.to)
        val weekdays = weekdayProfile(report.days)
        val recorded = report.bands.sumOf { it.count }
        val none = report.bands.firstOrNull { it.id == "0" }?.count ?: 0
        val notes = insights(total, report.classes, weekdays, buckets, report.bands)
        return ReportSummary(
            totals = total, buckets = buckets, weekdays = weekdays, classes = sortedClasses(report.classes), grades = gradeRows(report.classes),
            studentsRecorded = recorded, studentsWithAbsence = recorded - none,
            schoolDays = report.days.count { it.present + it.late + it.absent > 0 }, notes = notes,
        )
    }

    fun sortStudents(rows: List<ReportStudent>, by: StudentSort = StudentSort.ABSENT): List<ReportStudent> {
        fun rateOf(row: ReportStudent): Double = totals(row).absenceRate ?: -1.0
        fun later(a: ReportStudent, b: ReportStudent): Int = when (by) {
            StudentSort.LATE -> b.late - a.late
            StudentSort.RATE -> {
                val x = rateOf(a)
                val y = rateOf(b)
                if (x == y) 0 else if (y > x) 1 else -1
            }
            else -> b.absent - a.absent
        }
        val collator = strictCollator()
        val numbered = rows.withIndex().toList()
        val sorted = numbered.sortedWith(Comparator { first, second ->
            val a = first.value
            val b = second.value
            if (by == StudentSort.NAME) {
                val before = rollBefore(RollKey(a.grade, a.classroom, a.name), RollKey(b.grade, b.classroom, b.name))
                return@Comparator before?.order() ?: first.index.compareTo(second.index)
            }
            val primary = later(a, b)
            if (primary != 0) return@Comparator if (primary < 0) -1 else 1
            if (a.absent != b.absent) return@Comparator if (a.absent > b.absent) -1 else 1
            val byName = collator.compare(a.name, b.name)
            if (byName != 0) return@Comparator if (byName < 0) -1 else 1
            first.index.compareTo(second.index)
        })
        return sorted.map { it.value }
    }

    // MARK: What the screen asks the route for

    /**
     * The selection sent to the route: chosen students (detailed reports only); else classes (a grade with none chosen counts whole); else
     * grades; else the whole school.
     */
    fun scopeItems(scope: ReportScope, setup: ReportSetup, mode: String): List<Query> {
        if (mode == "detail" && scope.people.isNotEmpty()) {
            return listOf(Query("students", scope.people.joinToString(",") { it.id }))
        }
        if (scope.classes.isNotEmpty()) {
            val keys = mutableListOf<String>()
            for (grade in scope.grades) {
                val chosen = scope.classes.filter { it.startsWith("$grade|") }
                if (chosen.isNotEmpty()) {
                    keys += chosen
                } else {
                    val all = setup.grades.firstOrNull { it.grade == grade }?.classes ?: emptyList()
                    keys += all.map { classKey(grade, it) }
                }
            }
            return listOf(Query("classes", keys.joinToString(",")))
        }
        if (scope.grades.isNotEmpty()) {
            return listOf(Query("grades", scope.grades.joinToString(",")))
        }
        return emptyList()
    }

    fun reportQuery(period: ReportPeriod, mode: String, scope: ReportScope, setup: ReportSetup): List<Query> =
        scopeItems(scope, setup, mode) + listOf(Query("from", period.from), Query("to", period.to), Query("mode", mode))

    /** What the person sees as the selection: «كل المدرسة», the grades, the classes, or the number of chosen students. */
    fun scopeText(scope: ReportScope, mode: String, arabic: Boolean): String {
        if (scope.people.isNotEmpty() && mode == "detail") {
            return if (arabic) scope.people.size.toString() + " طالب محدد" else scope.people.size.toString() + " chosen student(s)"
        }
        if (scope.classes.isNotEmpty()) return scope.classes.joinToString("، ") { it.replace("|", " / ") }
        if (scope.grades.isNotEmpty()) return scope.grades.joinToString("، ")
        return if (arabic) "كل المدرسة" else "The whole school"
    }
}
