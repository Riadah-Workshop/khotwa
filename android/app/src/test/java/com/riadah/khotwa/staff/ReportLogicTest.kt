package com.riadah.khotwa.staff

import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.ReportBand
import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportClass
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportDay
import com.riadah.khotwa.core.ReportPerson
import com.riadah.khotwa.core.ReportRange
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.core.ReportStudent
import com.riadah.khotwa.core.ReportTerm
import com.riadah.khotwa.core.ReportText
import com.riadah.khotwa.features.staff.BucketUnit
import com.riadah.khotwa.features.staff.InsightTone
import com.riadah.khotwa.features.staff.PeriodKind
import com.riadah.khotwa.features.staff.PeriodPick
import com.riadah.khotwa.features.staff.RankBy
import com.riadah.khotwa.features.staff.ReportCounts
import com.riadah.khotwa.features.staff.ReportLogic
import com.riadah.khotwa.features.staff.ReportPeriod
import com.riadah.khotwa.features.staff.ReportScope
import com.riadah.khotwa.features.staff.ReportShare
import com.riadah.khotwa.features.staff.StudentSort
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The report rules (ios/KhotwaTests/ReportLogicTests.swift). The expected values were produced by the website's lib/attendance-stats.ts. */
class ReportLogicTest {
    private val today = "2026-12-11"

    private val calendar = ReportCalendar(
        year = ReportTerm("2026-08-01", "2027-07-31"),
        terms = listOf(ReportTerm("2026-08-01", "2026-11-15"), ReportTerm("2026-11-16", "2027-03-01"), ReportTerm("2027-03-02", "2027-07-31")),
    )

    /** A number as the notes write it: kept together with its % sign. */
    private fun iso(text: String): String = "\u2066" + text + "\u2069"

    private fun day(date: String, present: Int, late: Int, absent: Int): ReportDay = ReportDay(date, present, late, absent)

    private fun place(grade: String, classroom: String, students: Int, present: Int, late: Int, absent: Int): ReportClass =
        ReportClass(grade, classroom, students, present, late, absent)

    private fun bands(perStudent: List<Int>): List<ReportBand> {
        val table = listOf(
            Triple("0", ReportText("بلا غياب", "None"), 0..0),
            Triple("1-2", ReportText("1–2 يوم", "1–2 days"), 1..2),
            Triple("3-5", ReportText("3–5 أيام", "3–5 days"), 3..5),
            Triple("6-9", ReportText("6–9 أيام", "6–9 days"), 6..9),
            Triple("10+", ReportText("10 أيام فأكثر", "10 days or more"), 10..100000),
        )
        return table.map { entry -> ReportBand(entry.first, entry.second, perStudent.count { it in entry.third }) }
    }

    private fun sample(): ReportData = ReportData(
        range = ReportRange("2026-12-01", "2026-12-14"),
        mode = "detail",
        days = listOf(
            day("2026-12-06", 90, 5, 5), day("2026-12-07", 88, 6, 6), day("2026-12-08", 80, 10, 10), day("2026-12-09", 92, 3, 5),
            day("2026-12-10", 70, 10, 20), day("2026-12-11", 0, 0, 0), day("2026-12-13", 85, 5, 10), day("2026-12-14", 95, 2, 3),
        ),
        classes = listOf(
            place("الصف الثاني", "ب", 30, 200, 10, 30), place("الصف الأول", "أ", 30, 260, 12, 8), place("الصف الأول", "ب", 28, 150, 20, 50),
            place("الصف الثالث", "أ", 5, 10, 0, 2), place("الصف العاشر", "أ", 20, 100, 5, 5),
        ),
        bands = bands(listOf(0, 0, 0, 1, 2, 3, 5, 6, 9, 10, 12, 0)),
        students = null,
    )

    // MARK: Days

    @Test
    fun dayHelpersAgreeWithTheWebsite() {
        assertEquals(listOf(false, true, false, false, false), listOf("2026-02-29", "2024-02-29", "2026-13-01", "2026-1-01", "x").map { ReportLogic.isIsoDay(it) })
        assertEquals(
            listOf("2026-12-06", "2027-01-01", "2026-02-28"),
            listOf(ReportLogic.addDays("2026-12-11", -5), ReportLogic.addDays("2026-12-31", 1), ReportLogic.addDays("2026-03-01", -1)),
        )
        assertEquals("Sunday is 0", listOf(5, 0, 6), listOf("2026-12-11", "2026-12-13", "2026-12-12").map { ReportLogic.weekdayOf(it) })
        assertEquals(31, ReportLogic.spanDays("2026-12-01", "2026-12-31"))
        assertEquals(1, ReportLogic.spanDays("2026-12-01", "2026-12-01"))
    }

    @Test
    fun rangesAreWrittenLikeTheWebsite() {
        assertEquals(ReportText("7 ديسمبر – 13 ديسمبر 2026", "7 December – 13 December 2026"), ReportLogic.formatRange("2026-12-07", "2026-12-13"))
        assertEquals(ReportText("20 ديسمبر 2026 – 5 يناير 2027", "20 December 2026 – 5 January 2027"), ReportLogic.formatRange("2026-12-20", "2027-01-05"))
        assertEquals(ReportText("7 ديسمبر 2026", "7 December 2026"), ReportLogic.formatRange("2026-12-07", "2026-12-07"))
        assertEquals(ReportText("7 ديسمبر", "7 Dec"), ReportLogic.shortDay("2026-12-07"))
    }

    // MARK: Periods

    private fun resolve(kind: PeriodKind, offset: Int = 0, term: Int = 1, from: String = "", to: String = ""): ReportPeriod? =
        ReportLogic.resolve(PeriodPick(kind, offset, term, from, to), today, calendar)

    private fun resolved(kind: PeriodKind, offset: Int = 0, term: Int = 1, from: String = "", to: String = ""): ReportPeriod {
        val period = resolve(kind, offset, term, from, to)
        assertNotNull(period)
        return period ?: error("no period")
    }

    @Test
    fun aWeekStartsOnSundayAndNeverReachesPastToday() {
        val now = resolved(PeriodKind.WEEK)
        assertEquals(listOf("2026-12-06", "2026-12-11"), listOf(now.from, now.to))
        assertEquals(ReportText("6 ديسمبر – 11 ديسمبر 2026", "6 December – 11 December 2026"), now.label)
        val before = resolved(PeriodKind.WEEK, offset = -1)
        assertEquals(listOf("2026-11-29", "2026-12-05"), listOf(before.from, before.to))
    }

    @Test
    fun aMonthIsTheCalendarMonthAndGoesBackAcrossTheYear() {
        val now = resolved(PeriodKind.MONTH)
        assertEquals(listOf("2026-12-01", "2026-12-11"), listOf(now.from, now.to))
        assertEquals(ReportText("ديسمبر 2026", "December 2026"), now.label)
        val before = resolved(PeriodKind.MONTH, offset = -1)
        assertEquals(listOf("2026-11-01", "2026-11-30"), listOf(before.from, before.to))
        val lastYear = resolved(PeriodKind.MONTH, offset = -12)
        assertEquals(listOf("2025-12-01", "2025-12-31", "ديسمبر 2025"), listOf(lastYear.from, lastYear.to, lastYear.label.ar))
    }

    @Test
    fun termsAndTheYearComeFromTheCalendar() {
        val first = resolved(PeriodKind.TERM, term = 1)
        assertEquals(listOf("2026-08-01", "2026-11-15", "الفصل الدراسي 1", "Term 1"), listOf(first.from, first.to, first.label.ar, first.label.en))
        val second = resolved(PeriodKind.TERM, term = 2)
        assertEquals("a term in progress ends today", listOf("2026-11-16", "2026-12-11"), listOf(second.from, second.to))
        assertNull("a term that has not begun", resolve(PeriodKind.TERM, term = 3))
        assertNull("a term the calendar does not have", resolve(PeriodKind.TERM, term = 4))
        assertNull(resolve(PeriodKind.TERM, term = 0))
        val year = resolved(PeriodKind.YEAR)
        assertEquals(listOf("2026-08-01", "2026-12-11", "العام الدراسي"), listOf(year.from, year.to, year.label.ar))
    }

    @Test
    fun customDatesAreCheckedAndCut() {
        val cut = resolved(PeriodKind.CUSTOM, from = "2026-12-01", to = "2026-12-20")
        assertEquals(listOf("2026-12-01", "2026-12-11"), listOf(cut.from, cut.to))
        assertEquals(ReportText("1 ديسمبر – 11 ديسمبر 2026", "1 December – 11 December 2026"), cut.label)
        assertNull("not begun", resolve(PeriodKind.CUSTOM, from = "2026-12-20", to = "2026-12-25"))
        assertNull("more than 400 days", resolve(PeriodKind.CUSTOM, from = "2025-01-01", to = "2026-12-01"))
        assertNull("not a day", resolve(PeriodKind.CUSTOM, from = "2026-02-30", to = "2026-12-01"))
        assertNull("backwards", resolve(PeriodKind.CUSTOM, from = "2026-12-05", to = "2026-12-01"))
    }

    @Test
    fun theCurrentTermIsTheOneTodayIsIn() {
        assertEquals("before the first term", 1, ReportLogic.currentTerm(calendar, "2026-07-01"))
        assertEquals(2, ReportLogic.currentTerm(calendar, "2026-12-11"))
        assertEquals("after the last", 3, ReportLogic.currentTerm(calendar, "2028-01-01"))
    }

    // MARK: Totals, trend, weekdays, classes

    @Test
    fun totalsAndRatesAreOfWhatWasRecorded() {
        val found = ReportLogic.totals(ReportLogic.sum(sample().days))
        assertEquals(listOf(600, 41, 59, 700), listOf(found.present, found.late, found.absent, found.recorded))
        assertRate(91.6, found.attendanceRate)
        assertRate(8.4, found.absenceRate)
        assertRate(5.9, found.lateRate)
        val none = ReportLogic.totals(ReportCounts())
        assertNull("never 0 when nothing was recorded", none.attendanceRate)
        assertNull(none.absenceRate)
    }

    @Test
    fun theSummaryIsTheWebsites() {
        val summary = ReportLogic.summarize(sample())
        assertEquals("a day nobody was recorded on is not a school day", 7, summary.buckets.size)
        assertEquals(7, summary.schoolDays)
        assertEquals(12, summary.studentsRecorded)
        assertEquals(8, summary.studentsWithAbsence)
        assertEquals(BucketUnit.DAY, summary.buckets.firstOrNull()?.unit)
        assertEquals("2026-12-14", summary.buckets.map { it.key }.lastOrNull())
        assertEquals(
            "first grade before second, tenth after third",
            listOf("الصف الأول/أ", "الصف الأول/ب", "الصف الثاني/ب", "الصف الثالث/أ", "الصف العاشر/أ"),
            summary.classes.map { it.grade + "/" + it.classroom },
        )
        assertEquals(listOf("الصف الأول", "الصف الثاني", "الصف الثالث", "الصف العاشر"), summary.grades.map { it.grade })
        val first = summary.grades[0]
        assertEquals(listOf(2, 58, 410, 32, 58), listOf(first.classes, first.students, first.present, first.late, first.absent))
    }

    @Test
    fun weekdaysAreSundayFirstWithTheirSchoolDays() {
        val rows = ReportLogic.weekdayProfile(sample().days)
        assertEquals(listOf(0, 1, 2, 3, 4), rows.map { it.weekday })
        assertEquals(listOf(2, 2, 1, 1, 1), rows.map { it.days })
        assertEquals(listOf(175, 10, 15), listOf(rows[0].present, rows[0].late, rows[0].absent))
        assertEquals(ReportText("الخميس", "Thursday"), rows[4].name)
        assertRate(20.0, ReportLogic.totals(rows[4]).absenceRate)
    }

    @Test
    fun classesAreRankedFromTheWorst() {
        val classes = ReportLogic.summarize(sample()).classes
        fun names(by: RankBy): List<String> = ReportLogic.rank(classes, by).map { it.row.grade + "/" + it.row.classroom }
        assertEquals(listOf("الصف الأول/ب", "الصف الثالث/أ", "الصف الثاني/ب", "الصف العاشر/أ", "الصف الأول/أ"), names(RankBy.ABSENCE_RATE))
        assertEquals(
            "attendance: lowest first",
            listOf("الصف الأول/ب", "الصف الثالث/أ", "الصف الثاني/ب", "الصف العاشر/أ", "الصف الأول/أ"),
            names(RankBy.ATTENDANCE_RATE),
        )
        assertEquals(listOf("الصف الأول/ب", "الصف العاشر/أ", "الصف الأول/أ", "الصف الثاني/ب", "الصف الثالث/أ"), names(RankBy.LATE_RATE))
        assertRate(22.7, ReportLogic.rank(classes, RankBy.ABSENCE_RATE).firstOrNull()?.totals?.absenceRate)
    }

    @Test
    fun aClassNobodyWasRecordedInComesLast() {
        val rows = listOf(place("الصف الأول", "أ", 3, 0, 0, 0), place("الصف الأول", "ب", 3, 9, 0, 1))
        assertEquals(listOf("ب", "أ"), ReportLogic.rank(rows, RankBy.ABSENCE_RATE).map { it.row.classroom })
        assertEquals(listOf("ب", "أ"), ReportLogic.rank(rows, RankBy.ATTENDANCE_RATE).map { it.row.classroom })
    }

    @Test
    fun bucketsFollowTheLengthOfThePeriod() {
        val days = mutableListOf<ReportDay>()
        for (index in 0 until 60) {
            val date = ReportLogic.addDays("2026-10-01", index)
            if (ReportLogic.weekdayOf(date) < 5) days.add(day(date, 100 - index % 7, index % 4, index % 9))
        }
        val weeks = ReportLogic.bucketDays(days, "2026-10-01", "2026-11-29")
        assertEquals(BucketUnit.WEEK, weeks.map { it.unit }.firstOrNull())
        assertEquals(10, weeks.size)
        assertEquals("2026-09-27", weeks[0].key)
        assertEquals("2026-10-01", weeks[0].to)
        assertEquals(ReportText("27 سبتمبر", "27 Sep"), weeks[0].label)
        assertEquals(listOf(482, 9, 25), listOf(weeks[1].present, weeks[1].late, weeks[1].absent))
        assertEquals("2026-11-29", weeks[9].key)
        assertEquals(97, weeks[9].present)
        val year = mutableListOf<ReportDay>()
        listOf("2026-08", "2026-09", "2026-10", "2026-11", "2026-12").forEachIndexed { index, month ->
            for (number in listOf("03", "10", "17")) year.add(day("$month-$number", 90, 5, 5 + index))
        }
        val months = ReportLogic.bucketDays(year, "2026-08-01", "2027-01-31")
        assertEquals(BucketUnit.MONTH, months.map { it.unit }.firstOrNull())
        assertEquals(listOf("2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"), months.map { it.key })
        assertEquals(ReportText("أغسطس", "Aug"), months[0].label)
        assertEquals(listOf(15, 18, 21, 24, 27), months.map { it.absent })
    }

    // MARK: Notes

    @Test
    fun theNotesOfTheSampleAreTheWebsites() {
        val notes = ReportLogic.summarize(sample()).notes
        assertEquals(listOf("rate", "class", "weekday", "heavy", "trend"), notes.map { it.id })
        assertEquals(listOf(InsightTone.INFO, InsightTone.WARN, InsightTone.INFO, InsightTone.WARN, InsightTone.WARN), notes.map { it.tone })
        assertEquals(ReportText("نسبة الحضور " + iso("91.6%") + " في هذه الفترة.", "Attendance was " + iso("91.6%") + " in this period."), notes[0].text)
        assertEquals("أعلى نسبة غياب في الصف الأول / ب (" + iso("22.7%") + ")، وأقلها في الصف الأول / أ (" + iso("2.9%") + ").", notes[1].text.ar)
        assertEquals("Highest absence in الصف الأول / ب (" + iso("22.7%") + "), lowest in الصف الأول / أ (" + iso("2.9%") + ").", notes[1].text.en)
        assertEquals(ReportText("أكثر الأيام غياباً: الخميس (" + iso("20%") + ").", "The day with most absence: Thursday (" + iso("20%") + ")."), notes[2].text)
        assertEquals(ReportText("4 طلاب غابوا 6 أيام أو أكثر في هذه الفترة.", "4 students missed 6 days or more in this period."), notes[3].text)
        assertEquals(
            ReportText(
                "الغياب في ازدياد: من " + iso("7%") + " في النصف الأول إلى " + iso("11%") + " في النصف الأخير.",
                "Absence is rising: " + iso("7%") + " in the first half, " + iso("11%") + " in the last.",
            ),
            notes[4].text,
        )
    }

    private fun brief(days: List<ReportDay>, classes: List<ReportClass>, perStudent: List<Int>): ReportData =
        ReportData(ReportRange("2026-12-01", "2026-12-14"), "brief", days, classes, bands(perStudent), null)

    @Test
    fun notesForAHighAndALowRate() {
        val good = ReportLogic.summarize(brief(listOf(day("2026-12-06", 97, 2, 1)), emptyList(), listOf(0))).notes
        assertEquals(listOf("rate"), good.map { it.id })
        assertEquals(InsightTone.GOOD, good[0].tone)
        assertEquals(
            ReportText("نسبة الحضور " + iso("99%") + " في هذه الفترة، وهي مرتفعة.", "Attendance was " + iso("99%") + " in this period, which is high."),
            good[0].text,
        )
        val bad = ReportLogic.summarize(
            brief(
                listOf(day("2026-12-06", 50, 10, 40), day("2026-12-07", 60, 5, 35)),
                listOf(place("أ", "1", 10, 50, 5, 40), place("أ", "2", 10, 60, 10, 35)),
                listOf(0, 1, 6, 11, 12, 15),
            ),
        ).notes
        assertEquals(listOf("rate", "class", "weekday", "heavy"), bad.map { it.id })
        assertEquals("نسبة الحضور " + iso("62.5%") + " فقط في هذه الفترة، وتحتاج إلى متابعة.", bad[0].text.ar)
        assertEquals("أعلى نسبة غياب في أ / 1 (" + iso("42.1%") + ")، وأقلها في أ / 2 (" + iso("33.3%") + ").", bad[1].text.ar)
        assertEquals("4 طلاب غابوا 6 أيام أو أكثر في هذه الفترة.", bad[3].text.ar)
    }

    @Test
    fun theTrendNoteNeedsFourPeriodsAndAChangeOfAPoint() {
        val rising = mutableListOf<ReportDay>()
        val falling = mutableListOf<ReportDay>()
        for (index in 0 until 6) {
            rising.add(day(ReportLogic.addDays("2026-12-06", index), 100 - index * 3, 0, index * 3))
            falling.add(day(ReportLogic.addDays("2026-12-06", index), 80 + index * 3, 0, 20 - index * 3))
        }
        val up = ReportLogic.summarize(brief(rising, emptyList(), emptyList())).notes
        assertEquals(listOf("rate", "weekday", "trend"), up.map { it.id })
        assertEquals("الغياب في ازدياد: من " + iso("3%") + " في النصف الأول إلى " + iso("12%") + " في النصف الأخير.", up[2].text.ar)
        val down = ReportLogic.summarize(brief(falling, emptyList(), emptyList())).notes
        assertEquals(listOf("rate", "weekday", "trend"), down.map { it.id })
        assertEquals(InsightTone.GOOD, down[2].tone)
        assertEquals("Absence is improving: " + iso("17%") + " in the first half, " + iso("8%") + " in the last.", down[2].text.en)
        assertEquals("نسبة الحضور " + iso("87.5%") + " فقط في هذه الفترة، وتحتاج إلى متابعة.", down[0].text.ar)
        assertTrue("nothing recorded, nothing to say", ReportLogic.summarize(brief(emptyList(), emptyList(), emptyList())).notes.isEmpty())
    }

    // MARK: Students

    @Test
    fun studentsAreSortedTheWebsitesWays() {
        fun student(id: String, name: String, grade: String, classroom: String, present: Int, late: Int, absent: Int): ReportStudent =
            ReportStudent(id, name, grade, classroom, present, late, absent)
        val rows = listOf(
            student("a", "خالد", "الصف الأول", "أ", 10, 1, 2), student("b", "أحمد", "الصف الأول", "أ", 8, 3, 2), student("c", "سارة", "الصف الثاني", "ب", 5, 0, 6),
            student("d", "منى", "الصف الأول", "ب", 0, 0, 0), student("e", "ليلى", "الصف الأول", "ب", 7, 5, 4),
        )
        assertEquals(listOf("c", "e", "b", "a", "d"), ReportLogic.sortStudents(rows, StudentSort.ABSENT).map { it.id })
        assertEquals(listOf("e", "b", "a", "c", "d"), ReportLogic.sortStudents(rows, StudentSort.LATE).map { it.id })
        assertEquals(listOf("c", "e", "b", "a", "d"), ReportLogic.sortStudents(rows, StudentSort.RATE).map { it.id })
        assertEquals(listOf("b", "a", "e", "d", "c"), ReportLogic.sortStudents(rows, StudentSort.NAME).map { it.id })
    }

    // MARK: What is asked for

    private fun loadedSetup(): ReportSetup = KhotwaJson.decodeFromString(ReportSetup.serializer(), ReportFixtures.reportSetup)

    private fun items(scope: ReportScope, mode: String = "detail"): List<String> {
        val period = resolved(PeriodKind.MONTH)
        return ReportLogic.reportQuery(period, mode, scope, loadedSetup()).map { it.name + "=" + (it.value ?: "") }
    }

    @Test
    fun theQueryNamesTheWholeSchoolByAskingForNoSelection() {
        assertEquals(listOf("from=2026-12-01", "to=2026-12-11", "mode=detail"), items(ReportScope()))
        assertEquals("mode=brief", items(ReportScope(), mode = "brief").last())
    }

    @Test
    fun gradesClassesAndStudentsAreAskedForInTheWebsitesOrder() {
        assertEquals("grades=الصف الأول,الصف الثاني", items(ReportScope(grades = listOf("الصف الأول", "الصف الثاني"))).first())
        val chosen = ReportScope(grades = listOf("الصف الأول", "الصف الثاني"), classes = listOf("الصف الأول|ب"))
        assertEquals("a grade with no class chosen counts whole", "classes=الصف الأول|ب,الصف الثاني|ب", items(chosen).first())
        val person = ReportPerson("s1", "سارة أحمد", "الصف الأول", "أ")
        val withPeople = ReportScope(grades = listOf("الصف الأول"), classes = emptyList(), people = listOf(person))
        assertEquals("chosen students come first", "students=s1", items(withPeople).first())
        assertEquals("a brief report never takes students", "grades=الصف الأول", items(withPeople, mode = "brief").first())
    }

    @Test
    fun theSelectionIsWrittenForThePerson() {
        assertEquals("كل المدرسة", ReportLogic.scopeText(ReportScope(), "detail", true))
        assertEquals("The whole school", ReportLogic.scopeText(ReportScope(), "detail", false))
        assertEquals("أ، ب", ReportLogic.scopeText(ReportScope(grades = listOf("أ", "ب")), "detail", true))
        assertEquals("أ / ب", ReportLogic.scopeText(ReportScope(grades = listOf("أ"), classes = listOf("أ|ب")), "detail", true))
        val person = ReportPerson("s1", "سارة", "أ", "ب")
        assertEquals("1 طالب محدد", ReportLogic.scopeText(ReportScope(people = listOf(person)), "detail", true))
        assertEquals("كل المدرسة", ReportLogic.scopeText(ReportScope(people = listOf(person)), "brief", true))
    }

    // MARK: What the route sends

    @Test
    fun theRouteAnswersDecode() {
        val setup = loadedSetup()
        assertEquals("2026-12-11", setup.today)
        assertEquals(3, setup.calendar.terms.size)
        assertEquals(listOf("الصف الأول", "الصف الثاني"), setup.grades.map { it.grade })
        assertEquals(400, setup.limits.maxDays)
        val detail = KhotwaJson.decodeFromString(ReportData.serializer(), ReportFixtures.reportDetail)
        assertEquals(2, detail.students?.size)
        assertEquals(listOf(40, 10, 5, 2, 1), detail.bands.map { it.count })
        val brief = KhotwaJson.decodeFromString(ReportData.serializer(), ReportFixtures.reportBrief)
        assertNull("a brief report has no students key", brief.students)
    }

    @Test
    fun theShareTextHasTheFiguresAndNames() {
        val lang = LanguageStore(null, AppLanguage.AR)
        val data = KhotwaJson.decodeFromString(ReportData.serializer(), ReportFixtures.reportDetail)
        val period = resolved(PeriodKind.MONTH)
        val summary = ReportLogic.summarize(data)
        val text = ReportShare.text("مدرسة النور", period, "كل المدرسة", false, summary, data, lang)
        assertTrue(text.startsWith("تقرير الحضور والغياب — مدرسة النور\nديسمبر 2026 · 1 ديسمبر – 11 ديسمبر 2026\nكل المدرسة\n"))
        assertTrue(text.contains("نسبة الحضور: 94.5%"))
        assertTrue(text.contains("سارة أحمد (الصف الأول / أ): غائب 3 • متأخر 1"))
        assertFalse("only students who were absent are listed", text.contains("منى خالد"))
        assertFalse("the isolation marks are for the screen, not for a message", text.contains("\u2066"))
    }

    @Test
    fun aBriefShareTextHasNoNames() {
        val lang = LanguageStore(null, AppLanguage.EN)
        val data = KhotwaJson.decodeFromString(ReportData.serializer(), ReportFixtures.reportDetail)
        val period = resolved(PeriodKind.MONTH)
        val text = ReportShare.text("", period, "The whole school", true, ReportLogic.summarize(data), data, lang)
        assertTrue(text.startsWith("Attendance and absence report\nDecember 2026 · 1 December – 11 December 2026\nThe whole school (brief)\n"))
        assertFalse("a brief report is counts only", text.contains("سارة"))
        assertFalse(text.contains("Students with most absence"))
    }
}
