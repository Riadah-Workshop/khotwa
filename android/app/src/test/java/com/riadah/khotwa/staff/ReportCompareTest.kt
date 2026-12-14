package com.riadah.khotwa.staff

import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportCalendarSaved
import com.riadah.khotwa.core.ReportClass
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportTerm
import com.riadah.khotwa.core.ReportText
import com.riadah.khotwa.features.staff.CalendarDraft
import com.riadah.khotwa.features.staff.CalendarProblem
import com.riadah.khotwa.features.staff.DeltaDirection
import com.riadah.khotwa.features.staff.PeriodKind
import com.riadah.khotwa.features.staff.PeriodPick
import com.riadah.khotwa.features.staff.ReportCounts
import com.riadah.khotwa.features.staff.ReportExport
import com.riadah.khotwa.features.staff.ReportLogic
import com.riadah.khotwa.features.staff.ReportPeriod
import com.riadah.khotwa.features.staff.ReportSeriesPalette
import com.riadah.khotwa.features.staff.approximateCalendarText
import com.riadah.khotwa.features.staff.calendarProblemText
import com.riadah.khotwa.features.staff.checkCalendar
import com.riadah.khotwa.features.staff.compare
import com.riadah.khotwa.features.staff.compareClasses
import com.riadah.khotwa.features.staff.comparedClassesMax
import com.riadah.khotwa.features.staff.defaultOtherPick
import com.riadah.khotwa.features.staff.deltaChip
import com.riadah.khotwa.features.staff.measureGroups
import com.riadah.khotwa.features.staff.periodSeriesNames
import com.riadah.khotwa.features.staff.periodsSentence
import com.riadah.khotwa.features.staff.previousOptions
import com.riadah.khotwa.features.staff.studentSentence
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

/** Comparisons, the school calendar and the Excel files (ios/KhotwaTests/ReportCompareTests.swift). Expected values are the website's. */
class ReportCompareTest {
    private fun counts(present: Int, late: Int, absent: Int): ReportCounts = ReportCounts(present, late, absent)

    private fun place(grade: String, classroom: String, students: Int, present: Int, late: Int, absent: Int): ReportClass =
        ReportClass(grade, classroom, students, present, late, absent)

    private fun iso(text: String): String = "\u2066" + text + "\u2069"

    /** Rates and points as boxed values, so 4 and 4.0 compare as the Swift tests do and null stays null. */
    private fun rates(vararg values: Double?): List<Double?> = values.map { it?.plus(0.0) }

    // MARK: One against another

    @Test
    fun aWorseAndABetterPeriod() {
        val worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        assertRate(-4.0, worse.attendancePoints)
        assertRate(4.0, worse.absencePoints)
        assertRate(1.0, worse.latePoints)
        assertEquals(8, worse.absentDays)
        assertEquals(DeltaDirection.WORSE, worse.direction)
        assertEquals(rates(95.0, 5.0, 5.0), rates(worse.before.attendanceRate, worse.before.absenceRate, worse.before.lateRate))
        assertEquals(rates(91.0, 9.0, 6.0), rates(worse.after.attendanceRate, worse.after.absenceRate, worse.after.lateRate))
        assertEquals(200, worse.before.recorded)

        val better = ReportLogic.compare(counts(170, 12, 18), counts(180, 10, 10))
        assertEquals(rates(4.0, -4.0, -1.0), rates(better.attendancePoints, better.absencePoints, better.latePoints))
        assertEquals(-8, better.absentDays)
        assertEquals(DeltaDirection.BETTER, better.direction)
    }

    @Test
    fun aChangeOfExactlyATenthCounts() {
        val up = ReportLogic.compare(counts(900, 50, 50), counts(890, 59, 51))
        assertEquals(rates(-0.1, 0.1, 0.9), rates(up.attendancePoints, up.absencePoints, up.latePoints))
        assertEquals("a tenth of a point is already worse", DeltaDirection.WORSE, up.direction)
        assertRate(94.9, up.after.attendanceRate)
        assertRate(5.9, up.after.lateRate)

        val down = ReportLogic.compare(counts(890, 59, 51), counts(900, 50, 50))
        assertEquals(rates(0.1, -0.1, -0.9), rates(down.attendancePoints, down.absencePoints, down.latePoints))
        assertEquals(DeltaDirection.BETTER, down.direction)
    }

    @Test
    fun noChangeAndLessThanATenthIsSteady() {
        val same = ReportLogic.compare(counts(900, 50, 50), counts(900, 50, 50))
        assertEquals(rates(0.0, 0.0, 0.0), rates(same.attendancePoints, same.absencePoints, same.latePoints))
        assertEquals(0, same.absentDays)
        assertEquals(DeltaDirection.SAME, same.direction)

        val near = ReportLogic.compare(counts(9000, 500, 500), counts(8990, 509, 501))
        assertEquals(rates(0.0, 0.0, 0.1), rates(near.attendancePoints, near.absencePoints, near.latePoints).map { it?.plus(0.0) })
        assertEquals(1, near.absentDays)
        assertEquals(DeltaDirection.SAME, near.direction)
    }

    @Test
    fun nothingRecordedInOnePeriodIsNothingToCompare() {
        val first = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        assertNull(first.attendancePoints)
        assertNull(first.absencePoints)
        assertNull(first.latePoints)
        assertEquals(0, first.absentDays)
        assertEquals(DeltaDirection.UNKNOWN, first.direction)
        assertNull(first.before.attendanceRate)
        assertRate(100.0, first.after.attendanceRate)

        val second = ReportLogic.compare(counts(10, 0, 0), counts(0, 0, 0))
        assertEquals(DeltaDirection.UNKNOWN, second.direction)
        assertNull(second.after.absenceRate)
    }

    @Test
    fun pointsBelowZeroAreRoundedLikeTheWebsite() {
        val better = ReportLogic.compare(counts(80, 13, 7), counts(88, 7, 5))
        assertEquals(rates(2.0, -2.0, -6.0), rates(better.attendancePoints, better.absencePoints, better.latePoints))
        assertEquals(-2, better.absentDays)
        assertRate(13.0, better.before.lateRate)

        val half = ReportLogic.compare(counts(950, 0, 50), counts(955, 0, 45))
        assertEquals(rates(0.5, -0.5, 0.0), rates(half.attendancePoints, half.absencePoints, half.latePoints).map { it?.plus(0.0) })
        assertEquals(DeltaDirection.BETTER, half.direction)
    }

    // MARK: Classes in two periods

    @Test
    fun classesRecordedInBothPeriodsWorstFirst() {
        val before = listOf(
            place("الصف الأول", "أ", 30, 100, 5, 5), place("الصف الأول", "ب", 28, 90, 5, 5), place("الصف الثاني", "ب", 30, 80, 10, 10),
            place("الصف الثالث", "أ", 5, 0, 0, 0), place("الصف الثاني", "أ", 30, 50, 0, 50), place("الصف الثالث", "ب", 20, 100, 0, 0),
            place("الصف الرابع", "أ", 20, 0, 0, 0),
        )
        val after = listOf(
            place("الصف الثاني", "ب", 30, 85, 10, 5), place("الصف الأول", "أ", 30, 90, 5, 15), place("الصف الأول", "ب", 28, 90, 5, 5),
            place("الصف الثالث", "أ", 5, 10, 0, 0), place("الصف الأول", "ج", 20, 10, 0, 0), place("الصف الثاني", "أ", 30, 50, 0, 50),
            place("الصف الثالث", "ب", 20, 95, 0, 5), place("الصف الرابع", "أ", 20, 0, 0, 0),
        )
        val rows = ReportLogic.compareClasses(before, after)
        val names = rows.map { it.grade + " " + it.classroom }
        assertEquals(listOf("الصف الأول أ", "الصف الثالث ب", "الصف الأول ب", "الصف الثاني أ", "الصف الثاني ب", "الصف الثالث أ", "الصف الرابع أ"), names)
        // -0.0 and 0.0 are told apart by Double.equals; the website writes both as 0.
        assertEquals(rates(9.1, 5.0, 0.0, 0.0, -5.0, null, null), rows.map { it.delta.absencePoints?.plus(0.0) })
        assertEquals(
            listOf(DeltaDirection.WORSE, DeltaDirection.WORSE, DeltaDirection.SAME, DeltaDirection.SAME, DeltaDirection.BETTER, DeltaDirection.UNKNOWN, DeltaDirection.UNKNOWN),
            rows.map { it.delta.direction },
        )
        assertRate(4.5, rows[0].delta.before.absenceRate)
        assertRate(13.6, rows[0].delta.after.absenceRate)
        assertNull(rows[5].delta.before.absenceRate)
        assertRate(0.0, rows[5].delta.after.absenceRate?.plus(0.0))
        assertNull(rows[6].delta.after.absenceRate)
        assertFalse("a class recorded in only one period is left out", names.contains("الصف الأول ج"))
    }

    // MARK: The period to compare with

    @Test
    fun thePeriodBefore() {
        assertEquals(-3, ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.WEEK, offset = -2))?.offset)
        assertEquals(-1, ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.MONTH))?.offset)
        assertEquals(2, ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.TERM, term = 3))?.term)
        assertNull(ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.TERM, term = 1)))
        assertNull(ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.YEAR)))
        assertNull(ReportLogic.previousOptions(PeriodPick(kind = PeriodKind.CUSTOM, from = "2026-12-01", to = "2026-12-05")))
    }

    @Test
    fun theDefaultPeriodToCompareWith() {
        val month = ReportLogic.defaultOtherPick(PeriodPick(kind = PeriodKind.MONTH), "2026-12-11")
        assertEquals(PeriodKind.MONTH, month.kind)
        assertEquals(-1, month.offset)

        val year = ReportLogic.defaultOtherPick(PeriodPick(kind = PeriodKind.YEAR), "2026-12-11")
        assertEquals("a school year has nothing before it: two dates instead", PeriodKind.CUSTOM, year.kind)
        assertEquals(listOf("2026-12-01", "2026-12-11"), listOf(year.from, year.to))

        val kept = ReportLogic.defaultOtherPick(PeriodPick(kind = PeriodKind.TERM, term = 1, from = "2026-10-01", to = "2026-10-31"), "2026-12-11")
        assertEquals(PeriodKind.CUSTOM, kept.kind)
        assertEquals("dates already chosen are kept", listOf("2026-10-01", "2026-10-31"), listOf(kept.from, kept.to))
    }

    // MARK: What the person reads

    @Test
    fun theChipBesideAComparison() {
        val worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        assertEquals("▲ تراجع " + iso("+4"), ReportLogic.deltaChip(worse, true))
        assertEquals("▲ Worse " + iso("+4"), ReportLogic.deltaChip(worse, false))
        val better = ReportLogic.compare(counts(170, 12, 18), counts(180, 10, 10))
        assertEquals("▼ تحسّن " + iso("-4"), ReportLogic.deltaChip(better, true))
        assertEquals("▼ Better " + iso("-4"), ReportLogic.deltaChip(better, false))
        val same = ReportLogic.compare(counts(900, 50, 50), counts(900, 50, 50))
        assertEquals("＝ مستقر " + iso("0"), ReportLogic.deltaChip(same, true))
        assertEquals("＝ Steady " + iso("0"), ReportLogic.deltaChip(same, false))
        val nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        assertEquals("— لا توجد بيانات للمقارنة", ReportLogic.deltaChip(nothing, true))
        assertEquals("— Nothing to compare", ReportLogic.deltaChip(nothing, false))
    }

    @Test
    fun theSentenceUnderAPeriodComparison() {
        val worse = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        assertEquals("نسبة الغياب من " + iso("5%") + " إلى " + iso("9%") + "، وأيام الغياب من 10 إلى 18.", ReportLogic.periodsSentence(worse, true))
        assertEquals("Absence went from 5% to 9%, and days of absence from 10 to 18.", ReportLogic.periodsSentence(worse, false))
        val nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        assertEquals("لا توجد بيانات كافية في إحدى الفترتين.", ReportLogic.periodsSentence(nothing, true))
        assertEquals("One of the two periods has no records.", ReportLogic.periodsSentence(nothing, false))
    }

    @Test
    fun theSentenceUnderAStudentAgainstHimself() {
        val delta = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        assertEquals("أيام الغياب: 10 ثم 18. أيام التأخر: 10 ثم 12.", ReportLogic.studentSentence(delta, true))
        assertEquals("Days absent: 10, then 18. Days late: 10, then 12.", ReportLogic.studentSentence(delta, false))
        val nothing = ReportLogic.compare(counts(0, 0, 0), counts(10, 0, 0))
        assertEquals("لا يوجد رصد لهذا الطالب في إحدى الفترتين.", ReportLogic.studentSentence(nothing, true))
        assertEquals("This student has no records in one of the two periods.", ReportLogic.studentSentence(nothing, false))
    }

    @Test
    fun theThreeMeasuresOfAChart() {
        val delta = ReportLogic.compare(counts(180, 10, 10), counts(170, 12, 18))
        val groups = ReportLogic.measureGroups(listOf(delta.before, delta.after))
        assertEquals(listOf("Attendance", "Absence", "Late"), groups.map { it.label.en })
        assertEquals(listOf("الحضور", "الغياب", "التأخر"), groups.map { it.label.ar })
        assertEquals(rates(95.0, 91.0), groups[0].values)
        assertEquals(rates(5.0, 9.0), groups[1].values.map { it?.plus(0.0) })
        assertEquals(rates(5.0, 6.0), groups[2].values)
        val none = ReportLogic.measureGroups(listOf(ReportLogic.totals(counts(0, 0, 0))))
        assertEquals("nothing recorded is a gap, never a zero", rates(null), none[1].values)
    }

    @Test
    fun theNamesOfTwoPeriods() {
        val before = ReportPeriod(PeriodKind.MONTH, "2026-11-01", "2026-11-30", ReportText("نوفمبر 2026", "November 2026"))
        val now = ReportPeriod(PeriodKind.MONTH, "2026-12-01", "2026-12-11", ReportText("ديسمبر 2026", "December 2026"))
        assertEquals(listOf("السابقة: نوفمبر 2026", "الحالية: ديسمبر 2026"), ReportLogic.periodSeriesNames(before, now, true))
        assertEquals(listOf("Before: November 2026", "Now: December 2026"), ReportLogic.periodSeriesNames(before, now, false))
        assertEquals(listOf("Before: November 2026", "Now: "), ReportLogic.periodSeriesNames(before, null, false))
    }

    @Test
    fun atMostFourClassesAreCompared() {
        assertEquals(4, ReportLogic.comparedClassesMax)
        assertEquals(4, ReportSeriesPalette.colors.size)
    }

    // MARK: The school calendar

    private val year = ReportTerm("2026-08-01", "2027-07-31")
    private val goodTerms = listOf(ReportTerm("2026-08-01", "2026-11-15"), ReportTerm("2026-11-16", "2027-03-01"), ReportTerm("2027-03-02", "2027-07-31"))

    private fun problem(year: ReportTerm, terms: List<ReportTerm>): CalendarProblem? = ReportLogic.checkCalendar(ReportCalendar(year, terms))

    @Test
    fun aGoodCalendarIsAccepted() {
        assertNull(problem(year, goodTerms))
        assertNull("one term is enough", problem(year, listOf(ReportTerm("2026-08-01", "2027-07-31"))))
        assertNull("terms that follow each other day by day", problem(year, listOf(ReportTerm("2026-08-01", "2026-11-15"), ReportTerm("2026-11-16", "2027-03-01"))))
        assertNull("exactly 400 days", problem(ReportTerm("2026-01-01", "2027-02-04"), listOf(ReportTerm("2026-02-01", "2026-03-01"))))
    }

    @Test
    fun theNumberOfTermsAndTheShapeOfTheDays() {
        assertEquals(CalendarProblem.SHAPE, problem(year, emptyList()))
        val months = listOf(8, 9, 10, 11, 12)
        val terms = months.map { ReportTerm(String.format(Locale.ROOT, "2026-%02d-01", it), String.format(Locale.ROOT, "2026-%02d-20", it)) }
        assertNull("four terms", problem(year, terms.take(4)))
        assertEquals("five terms", CalendarProblem.SHAPE, problem(year, terms))
        assertEquals("a day that does not exist", CalendarProblem.SHAPE, problem(ReportTerm("2026-02-30", "2027-07-31"), goodTerms))
        assertEquals("the shape is checked before the dates", CalendarProblem.SHAPE, problem(ReportTerm("2027-07-31", "2026-08-01"), emptyList()))
    }

    @Test
    fun theDatesTheLengthAndTheTermsInsideTheYear() {
        assertEquals(CalendarProblem.DATES, problem(ReportTerm("2027-07-31", "2026-08-01"), goodTerms))
        assertEquals(CalendarProblem.DATES, problem(year, listOf(ReportTerm("2026-11-15", "2026-08-01"))))
        assertEquals(CalendarProblem.LONG, problem(ReportTerm("2026-01-01", "2027-03-01"), listOf(ReportTerm("2026-02-01", "2026-03-01"))))
        assertEquals(CalendarProblem.OUTSIDE, problem(year, listOf(ReportTerm("2026-07-31", "2026-11-15"))))
        assertEquals(CalendarProblem.OUTSIDE, problem(year, listOf(ReportTerm("2026-08-01", "2027-08-01"))))
    }

    @Test
    fun termsThatOverlapOrRunBackwards() {
        assertEquals(
            "the second begins the day the first ends",
            CalendarProblem.ORDER,
            problem(year, listOf(ReportTerm("2026-08-01", "2026-11-15"), ReportTerm("2026-11-15", "2027-03-01"))),
        )
        assertEquals(CalendarProblem.ORDER, problem(year, listOf(ReportTerm("2026-11-16", "2027-03-01"), ReportTerm("2026-08-01", "2026-11-15"))))
    }

    @Test
    fun everyProblemHasAWordingInBothLanguages() {
        val seen = mutableSetOf<String>()
        for (item in listOf(CalendarProblem.SHAPE, CalendarProblem.DATES, CalendarProblem.LONG, CalendarProblem.OUTSIDE, CalendarProblem.ORDER)) {
            val arabic = ReportLogic.calendarProblemText(item, true)
            val english = ReportLogic.calendarProblemText(item, false)
            assertFalse(arabic.isEmpty())
            assertFalse(english.isEmpty())
            seen.add(arabic)
        }
        assertEquals("each reason reads differently", 5, seen.size)
        assertEquals("the route's own words for a calendar that is not right", "التقويم الدراسي غير صحيح", ReportLogic.calendarProblemText(CalendarProblem.SHAPE, true))
        assertNotEquals(ReportLogic.approximateCalendarText(true, true), ReportLogic.approximateCalendarText(false, true))
        assertNotEquals(ReportLogic.approximateCalendarText(true, false), ReportLogic.approximateCalendarText(false, false))
    }

    @Test
    fun theDraftOfACalendarKeepsEverythingUntilItIsEdited() {
        val calendar = ReportCalendar(year, goodTerms)
        var draft = CalendarDraft(calendar)
        assertEquals(calendar, draft.calendar)
        draft = draft.copy(terms = draft.terms.toMutableList().also { it[1] = it[1].copy(from = "2026-11-20") })
        assertNotEquals(calendar, draft.calendar)
        assertEquals(ReportTerm("2026-11-20", "2027-03-01"), draft.calendar.terms[1])
        assertEquals("the number of terms stays", 3, draft.calendar.terms.size)
        assertEquals(year, draft.calendar.year)
    }

    @Test
    fun whatTheRouteAnswersAfterASave() {
        val json = """{"ok":true,"calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2027-07-31"}]},"custom":true,"stale":false}"""
        val saved = KhotwaJson.decodeFromString(ReportCalendarSaved.serializer(), json)
        assertTrue(saved.ok)
        assertTrue(saved.custom)
        assertFalse(saved.stale)
        assertEquals(1, saved.calendar.terms.size)
    }

    // MARK: The Excel files

    private fun decode(json: String): ReportData = KhotwaJson.decodeFromString(ReportData.serializer(), json)

    @Test
    fun theClassesAndStudentsSheetsOfADetailedReport() {
        val report = decode(ReportFixtures.reportDetail)
        val arabic = ReportExport.sheets(report, true)
        assertEquals(listOf("الفصول", "الطلاب"), arabic.map { it.name })
        assertEquals(
            listOf(
                listOf("الصف", "الفصل", "الطلاب", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"),
                listOf("الصف الأول", "ب", "28", "78", "6", "6", "93.3", "6.7"),
                listOf("الصف الأول", "أ", "30", "100", "5", "5", "95.5", "4.5"),
            ),
            arabic[0].rows,
        )
        assertEquals(
            listOf(
                listOf("الاسم", "الصف", "الفصل", "حاضر", "متأخر", "غائب", "نسبة الحضور %", "نسبة الغياب %"),
                listOf("سارة أحمد", "الصف الأول", "أ", "8", "1", "3", "75", "25"),
                listOf("منى خالد", "الصف الأول", "ب", "10", "0", "0", "100", "0"),
            ),
            arabic[1].rows,
        )
        val english = ReportExport.sheets(report, false)
        assertEquals(listOf("Classes", "Students"), english.map { it.name })
        assertEquals(listOf("Grade", "Class", "Students", "Present", "Late", "Absent", "Attendance %", "Absence %"), english[0].rows[0])
        assertEquals(listOf("Name", "Grade", "Class", "Present", "Late", "Absent", "Attendance %", "Absence %"), english[1].rows[0])
        assertEquals("only the headings change with the language", arabic[0].rows.drop(1), english[0].rows.drop(1))
    }

    @Test
    fun aBriefReportHasOnlyTheClassesSheet() {
        val sheets = ReportExport.sheets(decode(ReportFixtures.reportBrief), true)
        assertEquals(1, sheets.size)
        assertEquals(listOf("الصف الأول", "أ", "30", "90", "5", "5", "95", "5"), sheets[0].rows[1])
    }

    @Test
    fun aClassWithNothingRecordedHasEmptyRates() {
        val json = """{"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"brief","days":[],"classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":0,"late":0,"absent":0}],"bands":[]}"""
        val sheets = ReportExport.sheets(decode(json), false)
        assertEquals(listOf("الصف الأول", "أ", "30", "0", "0", "0", "", ""), sheets[0].rows[1])
    }

    @Test
    fun theNamesOfTheFiles() {
        val detail = decode(ReportFixtures.reportDetail)
        assertEquals("attendance-detail-2026-12-01_2026-12-11-classes.xlsx", ReportExport.fileName(detail.range, detail.mode, false))
        assertEquals("attendance-detail-2026-12-01_2026-12-11-students.xlsx", ReportExport.fileName(detail.range, detail.mode, true))
        assertEquals("attendance-summary-2026-12-01_2026-12-11-classes.xlsx", ReportExport.fileName(detail.range, "brief", false))
    }
}
