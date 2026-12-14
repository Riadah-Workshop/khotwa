package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.EventBusy
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.TableChart
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportPerson
import com.riadah.khotwa.core.ReportStudent
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** Lets a full-width row (the chip bar) reach past the page's side padding, as `.padding(.horizontal, -16)` does on iOS. */
private fun Modifier.bleed(amount: Dp): Modifier = this.layout { measurable, constraints ->
    if (!constraints.hasBoundedWidth) {
        val placeable = measurable.measure(constraints)
        return@layout layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
    val extra = (amount * 2).roundToPx()
    val width = constraints.maxWidth + extra
    val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
    layout(constraints.maxWidth, placeable.height) { placeable.place(-amount.roundToPx(), 0) }
}

/**
 * «تقارير الحضور والغياب»: statistics and charts for a week, a month, a term, the school year or any two dates; the whole school, grades,
 * classes or chosen students; detailed (with names) or brief (counts only). The route sends counts; the figures are worked out here as on the
 * website. `store` is made once by the Student Affairs home (`remember { ReportStore() }`) and handed to this page.
 */
@Composable
fun AttendanceReportScreen(store: ReportStore, school: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    var pick by remember { mutableStateOf(PeriodPick()) }
    var mode by remember { mutableStateOf("detail") }
    var scope by remember { mutableStateOf(ReportScope()) }
    var tab by remember { mutableStateOf("overview") }
    var measure by remember { mutableStateOf(RankBy.ABSENCE_RATE) }
    var filter by remember { mutableStateOf("") }
    var showAll by remember { mutableStateOf(false) }
    var choosing by remember { mutableStateOf(false) }
    var sharing by remember { mutableStateOf(false) }
    val compare = remember { ReportCompareState() }
    val tasks = rememberCoroutineScope()
    val studentRows = 60

    val setup = store.setup
    val period: ReportPeriod? = setup?.let { ReportLogic.resolve(pick, it.today, it.calendar) }
    // Changes whenever the report on screen has to be asked for again.
    val requestKey = if (setup == null || period == null) "none" else reportQueryKey(ReportLogic.reportQuery(period, mode, scope, setup))
    val effectiveTab = if (tab == "students" && mode == "brief") "overview" else tab
    val report = store.report
    val summary: ReportSummary? = remember(report) { report?.let { ReportLogic.summarize(it) } }

    LaunchedEffect(Unit) { if (store.setup == null) store.loadSetup() }
    LaunchedEffect(requestKey) {
        val found = store.setup
        val range = found?.let { ReportLogic.resolve(pick, it.today, it.calendar) }
        if (found == null || range == null) {
            store.clearReport()
        } else {
            store.loadReport(ReportLogic.reportQuery(range, mode, scope, found))
        }
    }
    LaunchedEffect(lang.language) { store.rebuildExports() }
    LaunchedEffect(setup?.calendar) {
        // A saved calendar can have fewer terms than the one that was chosen from.
        val found = store.setup
        if (found != null && pick.term > found.calendar.terms.size) {
            pick = pick.copy(term = ReportLogic.currentTerm(found.calendar, found.today))
        }
    }

    fun shareText(found: ReportPeriod, data: ReportData, figures: ReportSummary): String {
        val scopeName = ReportLogic.scopeText(scope, mode, lang.language.isArabic)
        return ReportShare.text(school, found, scopeName, mode == "brief", figures, data, lang)
    }

    ScreenScaffold(
        title = lang.t("تقارير الحضور والغياب", "Attendance and absence reports"),
        spacing = 14,
        contentPadding = PaddingValues(16.dp),
        actions = {
            if (period != null && report != null && summary != null && summary.totals.recorded > 0) {
                Box {
                    IconButton(onClick = { sharing = true }) {
                        Icon(Icons.Rounded.Share, contentDescription = lang.t("مشاركة وتصدير", "Share and export"))
                    }
                    DropdownMenu(expanded = sharing, onDismissRequest = { sharing = false }) {
                        DropdownMenuItem(
                            text = { Text(lang.t("مشاركة التقرير", "Share the report")) },
                            leadingIcon = { Icon(Icons.Rounded.Description, contentDescription = null) },
                            onClick = {
                                sharing = false
                                Share.shareText(context, shareText(period, report, summary))
                            },
                        )
                        for (file in store.exports) {
                            DropdownMenuItem(
                                text = {
                                    Text(if (file.id == "students") lang.t("تصدير الطلاب", "Export students") else lang.t("تصدير الفصول", "Export classes"))
                                },
                                leadingIcon = { Icon(Icons.Rounded.TableChart, contentDescription = null) },
                                onClick = {
                                    sharing = false
                                    Share.shareFile(context, file.data, file.fileName, ReportExportFile.MIME)
                                },
                            )
                        }
                    }
                }
            }
        },
    ) {
        val loaded = store.setup
        val failure = store.loadError
        if (loaded != null) {
            // Controls
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(
                    lang.t("إحصاءات ورسوم بيانية لأي فترة، مع مقارنات بين الفصول والفترات والطلاب.", "Statistics and charts for any period, with comparisons between classes, periods and students."),
                    style = Type.footnote,
                    color = Brand.secondary,
                )
                ReportPeriodPicker(pick = pick, onPick = { pick = it }, setup = loaded, title = lang.t("الفترة", "Period"))
                HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(lang.t("الصفوف", "Grades"), style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
                        SoftButton(lang.t("اختيار", "Choose"), onClick = { choosing = true }, tone = Tone.TEAL)
                    }
                    Pill(ReportLogic.scopeText(scope, mode, lang.language.isArabic), tone = Tone.TEAL)
                }
                HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(lang.t("نوع التقرير", "Kind of report"), style = Type.subheadlineBold, color = Brand.text)
                    Segmented(
                        options = listOf("detail" to lang.t("تفصيلي (بالأسماء)", "Detailed (with names)"), "brief" to lang.t("مختصر (بلا أسماء)", "Brief (no names)")),
                        selection = mode,
                        onSelect = { mode = it },
                    )
                    if (mode == "brief") {
                        Text(
                            lang.t("لا تصل أسماء الطلاب إلى هذه الصفحة إطلاقاً في التقرير المختصر. أعداد ورسوم فقط.", "Student names never reach this page in a brief report. Counts and charts only."),
                            style = Type.footnote,
                            color = Brand.secondary,
                        )
                    }
                }
            }

            // Status
            if (store.refreshing) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(color = Brand.solid, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                    Text(lang.t("جارٍ التحديث…", "Updating…"), style = Type.footnote, color = Brand.secondary)
                }
            }
            store.reportError?.let { ReportBanner(it, Icons.Rounded.Warning, Tone.RED) }
            if (period == null) {
                ReportBanner(lang.t("اختر فترة بدأت بالفعل بتواريخ صحيحة.", "Choose a period that has begun, with valid dates."), Icons.Rounded.EventBusy, Tone.AMBER)
            }

            // Tabs
            val items = mutableListOf(
                ChipItem("overview", lang.t("نظرة عامة", "Overview")),
                ChipItem("compare", lang.t("المقارنات", "Comparisons")),
            )
            if (mode == "detail") items.add(ChipItem("students", lang.t("الطلاب", "Students")))
            items.add(ChipItem("calendar", lang.t("التقويم الدراسي", "School calendar")))
            ChipBar(items = items, selection = tab, onSelect = { tab = it }, modifier = Modifier.bleed(16.dp))

            // Results
            when (effectiveTab) {
                "calendar" -> ReportCalendarView(store = store, setup = loaded)
                "compare" -> Box(Modifier.alpha(if (store.refreshing) 0.5f else 1f)) {
                    ReportCompareView(
                        store = store, state = compare, setup = loaded, pick = pick, mode = mode, scope = scope, period = period,
                        data = report, summary = summary,
                    )
                }
                else -> {
                    if (report != null && summary != null) {
                        Column(Modifier.alpha(if (store.refreshing) 0.5f else 1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            if (summary.totals.recorded == 0) {
                                EmptyState(Icons.Rounded.BarChart, lang.t("لا يوجد حضور أو غياب مرصود في هذه الفترة والاختيار.", "No attendance was recorded in this period and selection."))
                            } else if (effectiveTab == "students") {
                                StudentsTab(
                                    data = report,
                                    filter = filter,
                                    onFilter = {
                                        filter = it
                                        showAll = false
                                    },
                                    showAll = showAll,
                                    onShowAll = { showAll = true },
                                    studentRows = studentRows,
                                    onCompare = { student ->
                                        // «قارنه بنفسه»: opens the comparison of this student in the period against the period before.
                                        compare.student = ReportPerson(student.id, student.name, student.grade, student.classroom)
                                        compare.kind = CompareKind.STUDENT
                                        tab = "compare"
                                    },
                                )
                            } else {
                                Overview(report, summary, measure) { measure = it }
                            }
                        }
                    } else if (store.reportError == null && period != null) {
                        EmptyState(Icons.Rounded.BarChart, lang.t("اختر الفترة لعرض التقرير.", "Choose a period to see the report."))
                    }
                }
            }
        } else if (store.loading) {
            Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Brand.solid)
            }
        } else if (failure != null) {
            LoadFailure(failure) { tasks.launch { store.loadSetup() } }
        }
    }

    if (choosing) {
        FullSheet(onDismiss = { choosing = false }) {
            ReportScopeSheet(store = store, scope = scope, onScope = { scope = it }, mode = mode)
        }
    }
}


// MARK: Overview

@Composable
private fun Overview(data: ReportData, figures: ReportSummary, measure: RankBy, onMeasure: (RankBy) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Tiles(figures)
        Notes(figures)
        ReportSplitBar(totals = figures.totals)
        ReportTrend(buckets = figures.buckets)
        WeekdayChart(figures)
        BandsChart(data)
        if (figures.grades.size > 1) GradeBars(figures)
        ClassBars(figures, measure, onMeasure)
    }
}

@Composable
private fun Tiles(figures: ReportSummary) {
    val lang = LocalLang.current
    val totals = figures.totals
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatTile(ReportLogic.rate(totals.attendanceRate), lang.t("نسبة الحضور", "Attendance rate"), Modifier.weight(1f).fillMaxHeight(), Tone.GREEN, Icons.Rounded.CheckCircle)
            StatTile(ReportLogic.rate(totals.absenceRate), lang.t("نسبة الغياب", "Absence rate"), Modifier.weight(1f).fillMaxHeight(), Tone.RED, Icons.Rounded.Cancel)
        }
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatTile(totals.late.toString(), lang.t("حضر متأخراً", "Came late"), Modifier.weight(1f).fillMaxHeight(), Tone.BLUE, Icons.Rounded.Schedule)
            StatTile(figures.studentsWithAbsence.toString(), lang.t("طلاب غابوا مرة على الأقل", "Students absent at least once"), Modifier.weight(1f).fillMaxHeight(), Tone.VIOLET, Icons.Rounded.Group)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StatTile(figures.schoolDays.toString(), lang.t("أيام دراسية مرصودة", "School days recorded"), Modifier.weight(1f), Tone.SLATE, Icons.Rounded.CalendarMonth)
            Spacer(Modifier.weight(1f))
        }
    }
}

private fun noteTone(tone: InsightTone): Tone = when (tone) {
    InsightTone.GOOD -> Tone.GREEN
    InsightTone.WARN -> Tone.AMBER
    InsightTone.INFO -> Tone.BLUE
}

@Composable
private fun Notes(figures: ReportSummary) {
    val lang = LocalLang.current
    if (figures.notes.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionHeader(lang.t("ملاحظات على الأرقام", "Notes on the numbers"))
        for (note in figures.notes) {
            ReportNotice(if (lang.language.isArabic) note.text.ar else note.text.en, noteTone(note.tone))
        }
    }
}

@Composable
private fun WeekdayChart(figures: ReportSummary) {
    val lang = LocalLang.current
    val arabic = lang.language.isArabic
    val columns = figures.weekdays.map { row ->
        val rate = ReportLogic.totals(row).absenceRate ?: 0.0
        ReportColumn(row.weekday.toString(), if (arabic) row.name.ar else row.name.en, rate, ReportLogic.number(rate) + "%")
    }
    val rows = figures.weekdays.map { row ->
        val rate = ReportLogic.totals(row).absenceRate
        val shown = rate?.let { ReportLogic.number(it) + "%" } ?: "—"
        listOf(if (arabic) row.name.ar else row.name.en, shown, row.absent.toString(), row.days.toString())
    }
    ReportColumns(
        title = lang.t("الغياب بحسب أيام الأسبوع", "Absence by day of the week"),
        note = lang.t("نسبة الغياب في كل يوم من أيام الأسبوع.", "Absence rate on each weekday."),
        head = listOf(lang.t("اليوم", "Day"), lang.t("نسبة الغياب %", "Absence %"), lang.t("غائب", "Absent"), lang.t("أيام دراسية", "School days")),
        rows = rows,
        columns = columns,
        color = ReportPalette.absent,
    )
}

@Composable
private fun BandsChart(data: ReportData) {
    val lang = LocalLang.current
    val arabic = lang.language.isArabic
    val everyone = data.bands.sumOf { it.count }
    val columns = data.bands.map { band ->
        ReportColumn(band.id, if (arabic) band.label.ar else band.label.en, band.count.toDouble(), band.count.toString())
    }
    val rows = data.bands.map { band ->
        val share = ReportLogic.percent(band.count, everyone)?.let { ReportLogic.number(it) + "%" } ?: "—"
        listOf(if (arabic) band.label.ar else band.label.en, band.count.toString(), share)
    }
    ReportColumns(
        title = lang.t("الطلاب بحسب عدد أيام الغياب", "Students by days of absence"),
        note = lang.t("كم طالباً لم يغب، وكم غاب قليلاً، وكم غاب كثيراً. أعداد فقط.", "How many students missed none, a few, or many days. Numbers only."),
        head = listOf(lang.t("أيام الغياب", "Days of absence"), lang.t("الطلاب", "Students"), lang.t("النسبة", "Share")),
        rows = rows,
        columns = columns,
        color = ReportPalette.absent,
    )
}

@Composable
private fun GradeBars(figures: ReportSummary) {
    val lang = LocalLang.current
    val ranked = ReportLogic.rank(figures.grades, RankBy.ABSENCE_RATE)
    val rows = ranked.map { ReportRankRow(it.row.grade, it.row.grade, it.row, null) }
    ReportRankBars(
        title = lang.t("الصفوف", "Grades"),
        note = lang.t("نسبة الغياب في كل صف.", "Absence rate in each grade."),
        measure = RankBy.ABSENCE_RATE,
        rows = rows,
    )
}

@Composable
private fun ClassBars(figures: ReportSummary, measure: RankBy, onMeasure: (RankBy) -> Unit) {
    val lang = LocalLang.current
    fun measureName(by: RankBy): String = when (by) {
        RankBy.ABSENCE_RATE -> lang.t("نسبة الغياب (الأعلى أولاً)", "Absence rate (highest first)")
        RankBy.LATE_RATE -> lang.t("نسبة التأخر (الأعلى أولاً)", "Late rate (highest first)")
        RankBy.ATTENDANCE_RATE -> lang.t("نسبة الحضور (الأقل أولاً)", "Attendance rate (lowest first)")
    }
    val ranked = ReportLogic.rank(figures.classes, measure)
    val rows = ranked.map { item ->
        ReportRankRow(
            ReportLogic.classKey(item.row.grade, item.row.classroom),
            item.row.grade + " / " + item.row.classroom,
            item.row.counts,
            item.row.students,
        )
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(lang.t("رتّب الفصول بحسب", "Rank classes by"), style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            ReportMenu(
                options = listOf(RankBy.ABSENCE_RATE, RankBy.LATE_RATE, RankBy.ATTENDANCE_RATE).map { it to measureName(it) },
                selection = measure,
                onSelect = onMeasure,
            )
        }
        ReportRankBars(
            title = lang.t("الفصول", "Classes"),
            note = lang.t("كل فصل بنسبة من رُصد فيه.", "Each class as a share of those recorded in it."),
            measure = measure,
            rows = rows,
        )
    }
}

// MARK: Students

@Composable
private fun StudentsTab(
    data: ReportData,
    filter: String,
    onFilter: (String) -> Unit,
    showAll: Boolean,
    onShowAll: () -> Unit,
    studentRows: Int,
    onCompare: (ReportStudent) -> Unit,
) {
    val lang = LocalLang.current
    val all = data.students
    if (all == null) {
        EmptyState(Icons.Rounded.Group, lang.t("لا توجد بيانات.", "No data."))
        return
    }
    val needle = filter.trim()
    val matching = all.filter { needle.isEmpty() || it.name.contains(needle) }
    val list = ReportLogic.sortStudents(matching, StudentSort.ABSENT)
    val shown = if (showAll) list else list.take(studentRows)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionHeader(
            lang.t("الطلاب بحسب أيام الغياب", "Students by days of absence"),
            detail = list.size.toString() + " " + lang.t("طالباً. الأكثر غياباً أولاً.", "student(s), most absent first."),
        )
        SearchField(value = filter, onChange = onFilter, placeholder = lang.t("بحث بالاسم", "Search by name"))
        for (student in shown) StudentCard(student) { onCompare(student) }
        if (list.size > shown.size) {
            SoftButton(lang.t("عرض الكل", "Show all") + " (" + list.size + ")", onClick = onShowAll, tone = Tone.SLATE)
        }
    }
}

@Composable
private fun StudentCard(student: ReportStudent, onCompare: () -> Unit) {
    val lang = LocalLang.current
    val rate = ReportLogic.rate(ReportLogic.totals(student).absenceRate)
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(student.name, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            Text(rate, style = Type.subheadlineBold.copy(fontWeight = FontWeight.Bold).reportDigits(), color = Tone.RED.ink)
        }
        Text(student.grade + " / " + student.classroom, style = Type.footnote, color = Brand.secondary)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill(lang.t("حاضر", "Present") + " " + student.present, tone = Tone.GREEN)
            Pill(lang.t("متأخر", "Late") + " " + student.late, tone = Tone.BLUE)
            Pill(lang.t("غائب", "Absent") + " " + student.absent, tone = Tone.RED)
        }
        SoftButton(lang.t("قارنه بنفسه", "Against himself"), onClick = onCompare, tone = Tone.TEAL, icon = Icons.Rounded.SwapHoriz)
    }
}
