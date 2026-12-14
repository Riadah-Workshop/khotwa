package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.ReportClass
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportPerson
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.ListRow
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard

/**
 * What the «المقارنات» tab remembers while the person moves between tabs: the kind of comparison, the classes and the student chosen, and the
 * period compared with (null until the person chooses one, when it is the period before).
 */
class ReportCompareState {
    var kind: CompareKind by mutableStateOf(CompareKind.CLASSES)
    var classes: List<String> by mutableStateOf(emptyList())
    var otherPick: PeriodPick? by mutableStateOf(null)
    var student: ReportPerson? by mutableStateOf(null)
}

/** The query as one text: a key that changes whenever a report has to be asked for again. */
internal fun reportQueryKey(items: List<Query>?): String {
    val found = items ?: return "-"
    return found.joinToString("&") { it.name + "=" + (it.value ?: "") }
}

/** «المقارنات»: a class against another, a period against another, or a student against himself. */
@Composable
fun ReportCompareView(
    store: ReportStore,
    state: ReportCompareState,
    setup: ReportSetup,
    pick: PeriodPick,
    mode: String,
    scope: ReportScope,
    period: ReportPeriod?,
    data: ReportData?,
    summary: ReportSummary?,
) {
    val lang = LocalLang.current
    val arabic = lang.language.isArabic
    var choosingClasses by remember { mutableStateOf(false) }
    var choosingStudent by remember { mutableStateOf(false) }

    // A student against himself needs names, which a brief report never has.
    val kind = if (state.kind == CompareKind.STUDENT && mode == "brief") CompareKind.CLASSES else state.kind
    val second = state.otherPick ?: ReportLogic.defaultOtherPick(pick, setup.today)
    val otherPeriod = ReportLogic.resolve(second, setup.today, setup.calendar)
    val otherItems: List<Query>? =
        if (kind == CompareKind.PERIODS && otherPeriod != null) ReportLogic.reportQuery(otherPeriod, mode, scope, setup) else null

    /** The student's own report for a period: his name only, in a detailed report. */
    fun studentItems(found: ReportPeriod?): List<Query>? {
        val person = state.student
        if (kind != CompareKind.STUDENT || person == null || found == null) return null
        val only = ReportScope(grades = emptyList(), classes = emptyList(), people = listOf(person))
        return ReportLogic.reportQuery(found, "detail", only, setup)
    }

    val nowItems = studentItems(period)
    val beforeItems = studentItems(otherPeriod)
    val requestKey = reportQueryKey(otherItems) + "|" + reportQueryKey(nowItems) + "|" + reportQueryKey(beforeItems)

    LaunchedEffect(requestKey) {
        store.loadSlot(ReportSlotName.OTHER, otherItems)
        store.loadSlot(ReportSlotName.STUDENT_NOW, nowItems)
        store.loadSlot(ReportSlotName.STUDENT_BEFORE, beforeItems)
    }

    val currentPeriodText = period?.let { ReportPeriodNames.text(it, lang) } ?: ""
    val comparisonDetail = lang.t("تُقارَن الفترة الحالية (", "The current period (") + currentPeriodText +
        lang.t(") بهذه الفترة، بالاختيار نفسه من الصفوف والفصول.", ") against this one, with the same grades and classes.")
    val studentDetail = lang.t("تُقارَن فترته الحالية (", "His current period (") + currentPeriodText +
        lang.t(") بفترة المقارنة أدناه.", ") against the comparison period below.")

    fun periodSeries(before: ReportPeriod): List<ReportSeries> =
        ReportLogic.periodSeriesNames(before, period, arabic).mapIndexed { index, name -> ReportSeries(index, name) }

    fun groups(totals: List<ReportTotals>): List<ReportGroup> =
        ReportLogic.measureGroups(totals).mapIndexed { index, entry ->
            ReportGroup(index.toString(), if (arabic) entry.label.ar else entry.label.en, entry.values)
        }

    val kindName: (CompareKind) -> String = { value ->
        when (value) {
            CompareKind.CLASSES -> lang.t("فصل مقابل فصل", "Class against class")
            CompareKind.PERIODS -> lang.t("فترة مقابل فترة", "Period against period")
            CompareKind.STUDENT -> lang.t("الطالب مقابل نفسه", "A student against himself")
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        // Kind
        val choices = if (mode == "detail") listOf(CompareKind.CLASSES, CompareKind.PERIODS, CompareKind.STUDENT) else listOf(CompareKind.CLASSES, CompareKind.PERIODS)
        Row(Modifier.card(), verticalAlignment = Alignment.CenterVertically) {
            Text(lang.t("نوع المقارنة", "Kind of comparison"), style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            ReportMenu(options = choices.map { it to kindName(it) }, selection = kind, onSelect = { state.kind = it })
        }

        when (kind) {
            CompareKind.CLASSES -> {
                if (summary != null && summary.totals.recorded > 0) {
                    val chosenText = if (state.classes.isEmpty()) {
                        lang.t("اختر الفصول", "Choose classes")
                    } else {
                        state.classes.joinToString("، ") { it.replace("|", " / ") }
                    }
                    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        CompareHeading(
                            lang.t("اختر من فصلين إلى أربعة فصول", "Choose two to four classes"),
                            lang.t("الفصول التي لها رصد في الفترة والاختيار الحاليين.", "The classes recorded in the current period and selection."),
                        )
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            Pill(chosenText, tone = Tone.TEAL, modifier = Modifier.weight(1f, fill = false))
                            Spacer(Modifier.width(8.dp))
                            SoftButton(lang.t("اختيار", "Choose"), onClick = { choosingClasses = true }, tone = Tone.TEAL)
                        }
                    }
                    if (state.classes.size >= 2) {
                        val all = summary.classes
                        val chosen = state.classes.mapNotNull { key -> all.firstOrNull { ReportLogic.classKey(it.grade, it.classroom) == key } }
                        if (chosen.isNotEmpty()) {
                            ReportGroupedBars(
                                title = lang.t("الفصول المختارة", "The chosen classes"),
                                note = lang.t("نسبة الحضور والغياب والتأخر لكل فصل في الفترة نفسها.", "Attendance, absence and lateness rates of each class over the same period."),
                                series = chosen.mapIndexed { index, row -> ReportSeries(index, row.grade + " / " + row.classroom) },
                                groups = groups(chosen.map { ReportLogic.totals(it) }),
                            )
                        }
                    } else {
                        ReportNotice(lang.t("اختر فصلين على الأقل لرؤية المقارنة.", "Choose at least two classes to see the comparison."), Tone.BLUE)
                    }
                } else {
                    EmptyState(Icons.Rounded.BarChart, lang.t("لا توجد بيانات في هذه الفترة لمقارنتها.", "There is nothing in this period to compare."))
                }
            }

            CompareKind.PERIODS -> {
                Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CompareHeading(lang.t("فترة المقارنة", "The period to compare with"), comparisonDetail)
                    ReportPeriodPicker(pick = second, onPick = { state.otherPick = it }, setup = setup, title = lang.t("فترة المقارنة", "Comparison period"))
                }
                val slot = store.slot(ReportSlotName.OTHER)
                slot.error?.let { ReportNotice(it, Tone.RED) }
                if (otherPeriod != null) {
                    val loaded = slot.data
                    if (data != null && loaded != null && summary != null) {
                        val earlier = ReportLogic.summarize(loaded)
                        val delta = ReportLogic.compare(earlier.totals, summary.totals)
                        Column(Modifier.alpha(if (slot.loading) 0.5f else 1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(lang.t("كيف تغيّر الغياب؟", "How did absence change?"), style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
                                    DeltaChip(delta)
                                }
                                Text(ReportLogic.periodsSentence(delta, arabic), style = Type.subheadline, color = Brand.secondary)
                            }
                            ReportGroupedBars(
                                title = lang.t("الفترتان معاً", "The two periods together"),
                                note = null,
                                series = periodSeries(otherPeriod),
                                groups = groups(listOf(delta.before, delta.after)),
                            )
                            val byClass = ReportLogic.compareClasses(loaded.classes, data.classes)
                            if (byClass.isNotEmpty()) ClassChanges(byClass)
                        }
                    } else if (slot.error == null && period != null) {
                        CompareLoading()
                    }
                } else {
                    ReportNotice(lang.t("فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.", "The comparison period has not begun, or its dates are not right."), Tone.AMBER)
                }
            }

            CompareKind.STUDENT -> {
                val person = state.student
                Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CompareHeading(lang.t("اختر الطالب", "Choose the student"), null)
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        if (person != null) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(person.name, style = Type.subheadlineBold, color = Brand.text)
                                Text(person.grade + " / " + person.classroom, style = Type.footnote, color = Brand.secondary)
                            }
                        } else {
                            Text(lang.t("لم يُختر طالب بعد", "No student chosen yet"), style = Type.subheadline, color = Brand.secondary, modifier = Modifier.weight(1f))
                        }
                        Spacer(Modifier.width(8.dp))
                        SoftButton(lang.t("ابحث بالاسم", "Search by name"), onClick = { choosingStudent = true }, tone = Tone.TEAL)
                    }
                    Text(studentDetail, style = Type.footnote, color = Brand.secondary)
                    ReportPeriodPicker(pick = second, onPick = { state.otherPick = it }, setup = setup, title = lang.t("فترة المقارنة", "Comparison period"))
                }
                val now = store.slot(ReportSlotName.STUDENT_NOW)
                val then = store.slot(ReportSlotName.STUDENT_BEFORE)
                if (person != null) {
                    if (otherPeriod != null) {
                        val current = now.data
                        val past = then.data
                        val failure = now.error ?: then.error
                        if (current != null && past != null) {
                            val after = ReportLogic.summarize(current).totals
                            val earlier = ReportLogic.summarize(past).totals
                            val delta = ReportLogic.compare(earlier, after)
                            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(person.name, style = Type.headline, color = Brand.text)
                                        Text(person.grade + " / " + person.classroom, style = Type.footnote, color = Brand.secondary)
                                    }
                                    DeltaChip(delta)
                                }
                                Text(ReportLogic.studentSentence(delta, arabic), style = Type.subheadline, color = Brand.secondary)
                            }
                            ReportGroupedBars(
                                title = lang.t("الطالب في الفترتين", "The student in both periods"),
                                note = null,
                                series = periodSeries(otherPeriod),
                                groups = groups(listOf(delta.before, delta.after)),
                            )
                        } else if (failure != null) {
                            ReportNotice(failure, Tone.RED)
                        } else {
                            CompareLoading()
                        }
                    } else {
                        ReportNotice(lang.t("فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.", "The comparison period has not begun, or its dates are not right."), Tone.AMBER)
                    }
                } else {
                    ReportNotice(lang.t("اختر طالباً لرؤية مقارنته بنفسه.", "Choose a student to see him against himself."), Tone.BLUE)
                }
            }
        }
    }

    if (choosingClasses) {
        FullSheet(onDismiss = { choosingClasses = false }) {
            ReportClassChoiceSheet(state = state, classes = summary?.classes ?: emptyList())
        }
    }
    if (choosingStudent) {
        FullSheet(onDismiss = { choosingStudent = false }) {
            ReportStudentChoiceSheet(store = store, state = state)
        }
    }
}

// MARK: Parts

@Composable
private fun CompareHeading(title: String, detail: String?) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = Type.headline, color = Brand.text)
        if (detail != null) Text(detail, style = Type.footnote, color = Brand.secondary)
    }
}

@Composable
private fun CompareLoading() {
    val lang = LocalLang.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        CircularProgressIndicator(color = Brand.solid, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
        Text(lang.t("جارٍ التحميل…", "Loading…"), style = Type.footnote, color = Brand.secondary)
    }
}

/** A sentence on a soft background in a tone. */
@Composable
internal fun ReportNotice(text: String, tone: Tone) {
    Text(
        text,
        style = Type.subheadline,
        color = tone.ink,
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(tone.soft).padding(12.dp),
    )
}

@Composable
private fun DeltaChip(delta: ReportDelta) {
    val lang = LocalLang.current
    val tone = when (delta.direction) {
        DeltaDirection.BETTER -> Tone.GREEN
        DeltaDirection.WORSE -> Tone.RED
        else -> Tone.SLATE
    }
    Pill(ReportLogic.deltaChip(delta, lang.language.isArabic), tone = tone)
}

@Composable
private fun ClassChanges(rows: List<ReportClassDelta>) {
    val lang = LocalLang.current
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        CompareHeading(
            lang.t("الفصول: من تحسّن ومن تراجع", "Classes: who improved and who slipped"),
            lang.t("الفصول التي رُصدت في الفترتين، الأسوأ أولاً.", "Classes recorded in both periods, worst first."),
        )
        for (row in rows) {
            val before = ReportLogic.rate(row.delta.before.absenceRate)
            val after = ReportLogic.rate(row.delta.after.absenceRate)
            Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(row.grade + " / " + row.classroom, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
                    DeltaChip(row.delta)
                }
                Text(
                    lang.t("الغياب قبل", "Absence before") + " " + before + " • " + lang.t("الآن", "now") + " " + after,
                    style = Type.footnote,
                    color = Brand.secondary,
                )
            }
        }
    }
}

// MARK: Sheets

/** Two to four of the classes recorded in the period, to put side by side. Shown in a FullSheet. */
@Composable
fun ReportClassChoiceSheet(state: ReportCompareState, classes: List<ReportClass>) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current

    fun toggle(key: String) {
        if (key in state.classes) {
            state.classes = state.classes - key
        } else if (state.classes.size < ReportLogic.comparedClassesMax) {
            state.classes = state.classes + key
        }
    }

    PageFrame(
        title = lang.t("الفصول المقارَنة", "Classes to compare"),
        actions = {
            TextButton(onClick = { state.classes = emptyList() }, enabled = state.classes.isNotEmpty()) { Text(lang.t("مسح الاختيار", "Clear")) }
            TextButton(onClick = { close?.invoke() }) { Text(lang.t("تم", "Done")) }
        },
    ) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            Column(Modifier.groupCard()) {
                classes.forEachIndexed { index, row ->
                    val key = ReportLogic.classKey(row.grade, row.classroom)
                    val chosen = key in state.classes
                    val full = state.classes.size >= ReportLogic.comparedClassesMax && !chosen
                    if (index > 0) RowDivider()
                    ReportChoiceRow(row.grade + " / " + row.classroom, chosen = chosen, enabled = !full) { toggle(key) }
                }
            }
        }
    }
}

/** One active student, found by name (two letters at least). Shown in a FullSheet. */
@Composable
fun ReportStudentChoiceSheet(store: ReportStore, state: ReportCompareState) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    var text by remember { mutableStateOf("") }
    LaunchedEffect(text) { store.search(text) }

    PageFrame(
        title = lang.t("ابحث بالاسم", "Search by name"),
        actions = {
            TextButton(onClick = { close?.invoke() }) { Text(lang.t("إلغاء", "Cancel")) }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SearchField(value = text, onChange = { text = it }, placeholder = lang.t("اكتب حرفين أو أكثر", "Type two letters or more"))
            if (store.found.isNotEmpty()) {
                Column(Modifier.groupCard()) {
                    store.found.forEachIndexed { index, person ->
                        if (index > 0) RowDivider()
                        ListRow(
                            title = person.name,
                            subtitle = person.grade + " / " + person.classroom,
                            onClick = {
                                state.student = person
                                close?.invoke()
                            },
                        )
                    }
                }
            }
        }
    }
}
