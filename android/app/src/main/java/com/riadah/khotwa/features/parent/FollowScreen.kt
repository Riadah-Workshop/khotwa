package com.riadah.khotwa.features.parent

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.AttendanceRow
import com.riadah.khotwa.core.CaseRow
import com.riadah.khotwa.core.Child
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LeaveRequest
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FollowStyle
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LeaveStyle
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch
import java.time.DayOfWeek
import java.time.YearMonth
import java.time.format.TextStyle as DayNameStyle

enum class FollowSection {
    ATTENDANCE, CASES, LEAVE
}

/** «المتابعة»: for the chosen child, the attendance calendar, the school's cases and the leave requests. */
@Composable
fun FollowScreen(store: ParentStore, section: MutableState<FollowSection>) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val showForm = remember { mutableStateOf(false) }

    ScreenScaffold(title = lang.t("المتابعة", "Follow-up"), spacing = 14, refresh = { store.load() }) {
        val message = store.loadError
        val child = store.selected
        when {
            message != null && store.status == null -> LoadFailure(message) { scope.launch { store.load() } }
            store.status == null -> Loading()
            store.children.isEmpty() -> EmptyState(
                icon = Icons.Rounded.FamilyRestroom,
                title = lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"),
            )
            child != null -> {
                ChildSwitcher(store)
                ChildLine(child, store)
                val open = openCases(child)
                Segmented(
                    options = listOf(
                        FollowSection.ATTENDANCE to lang.t("الحضور", "Attendance"),
                        FollowSection.CASES to lang.t("الحالات", "Cases") + (if (open > 0) " ($open)" else ""),
                        FollowSection.LEAVE to lang.t("الاستئذان", "Leave"),
                    ),
                    selection = section.value,
                    onSelect = { section.value = it },
                )
                when (section.value) {
                    FollowSection.ATTENDANCE -> AttendanceSection(child = child)
                    FollowSection.CASES -> CasesSection(child = child)
                    FollowSection.LEAVE -> LeaveSection(store = store, child = child, showForm = showForm)
                }
            }
        }
    }

    if (showForm.value) {
        FullSheet(onDismiss = { store.actionError = null; showForm.value = false }) {
            LeaveFormView(store = store, preselected = store.selected)
        }
    }
}

private fun openCases(child: Child): Int = child.cases.count { it.followStatus == "open" }

@Composable
private fun ChildLine(child: Child, store: ParentStore) {
    val place = child.grade + " • " + child.classroom
    val school = if ((store.status?.schoolCount ?: 1) > 1) " • " + (child.schoolName ?: "") else ""
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Avatar(name = child.name, size = 40.dp)
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(child.name, style = Type.headline, color = Brand.text)
            Text(place + school, style = Type.footnote, color = Brand.secondary)
        }
    }
}

// MARK: Attendance

@Composable
fun AttendanceSection(child: Child) {
    val lang = LocalLang.current
    val month = remember { mutableStateOf(YearMonth.from(DateText.todayDate())) }
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            for ((key, title) in listOf(
                "present" to lang.t("حضور", "Present"),
                "late" to lang.t("تأخر", "Late"),
                "absent" to lang.t("غياب", "Absent"),
            )) {
                StatTile(
                    value = "${child.attendanceCounts[key] ?: 0}",
                    label = title,
                    tone = AttendanceStyle.tone(key),
                    icon = AttendanceStyle.icon(key),
                    modifier = Modifier.weight(1f),
                )
            }
        }
        Box(Modifier.card()) { AttendanceCalendar(rows = child.attendance, month = month) }
        val prefix = month.value.toString() // «2026-12»
        val rows = child.attendance.filter { it.date.startsWith(prefix) }.sortedByDescending { it.date }
        SectionHeader(title = lang.t("سجلات الشهر", "This month's records"), detail = "${rows.size}")
        if (rows.isEmpty()) {
            EmptyState(icon = Icons.Rounded.CalendarMonth, title = lang.t("لا توجد سجلات في هذا الشهر", "No records this month"))
        } else {
            Column(Modifier.card()) {
                rows.forEachIndexed { index, row ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(DateText.long(row.date, lang.language), style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                        Pill(text = AttendanceStyle.label(row.status, lang), tone = AttendanceStyle.tone(row.status), icon = AttendanceStyle.icon(row.status))
                    }
                    if (index < rows.size - 1) HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                }
            }
        }
    }
}

/** A month as a grid of days, each marked with the day's status. Weeks start on Sunday, as in Saudi schools. */
@Composable
fun AttendanceCalendar(rows: List<AttendanceRow>, month: MutableState<YearMonth>) {
    val lang = LocalLang.current
    val statusByDay = remember(rows) {
        val map = HashMap<String, String>()
        for (row in rows) map[row.date.take(10)] = row.status
        map
    }
    // The calendar may go back to the first month that has a record, and forward to this month.
    val earliest = remember(rows) {
        val first = rows.map { it.date.take(10) }.minOrNull() ?: DateText.today()
        YearMonth.from(DateText.dateFromDay(first) ?: DateText.todayDate())
    }
    val latest = YearMonth.from(DateText.todayDate())
    fun canStep(by: Long): Boolean {
        val target = month.value.plusMonths(by)
        return if (by < 0) target >= earliest else target <= latest
    }
    fun step(by: Long) {
        if (canStep(by)) month.value = month.value.plusMonths(by)
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { step(-1) }, enabled = canStep(-1)) {
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, contentDescription = lang.t("الشهر السابق", "Previous month"))
            }
            Text(
                DateText.format(month.value.atDay(1), "MMMM yyyy", lang.language),
                style = Type.headline,
                color = Brand.text,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = { step(1) }, enabled = canStep(1)) {
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = lang.t("الشهر التالي", "Next month"))
            }
        }
        val weekdays = listOf(
            DayOfWeek.SUNDAY, DayOfWeek.MONDAY, DayOfWeek.TUESDAY, DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY, DayOfWeek.SATURDAY,
        )
        // Leading blanks for the weekday of the 1st, then one entry per day: «2026-12-10».
        val first = month.value.atDay(1)
        val blanks = first.dayOfWeek.value % 7
        val prefix = month.value.toString() + "-"
        val cells: List<String?> = List(blanks) { null } +
            (1..month.value.lengthOfMonth()).map { day -> prefix + (if (day < 10) "0" else "") + day }
        val today = DateText.today()
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (day in weekdays) {
                    Text(
                        day.getDisplayName(DayNameStyle.NARROW, lang.language.locale),
                        style = Type.caption2.copy(fontWeight = FontWeight.SemiBold),
                        color = Brand.secondary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            for (week in cells.chunked(7)) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (index in 0 until 7) {
                        val day = week.getOrNull(index)
                        if (day == null) {
                            Spacer(Modifier.weight(1f).height(38.dp))
                        } else {
                            DayCell(day, statusByDay[day], day == today, Modifier.weight(1f))
                        }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Legend("present", lang.t("حاضر", "Present"))
            Legend("late", lang.t("متأخر", "Late"))
            Legend("absent", lang.t("غائب", "Absent"))
        }
    }
}

@Composable
private fun DayCell(day: String, status: String?, isToday: Boolean, modifier: Modifier) {
    val lang = LocalLang.current
    val tone = status?.let { AttendanceStyle.tone(it) }
    val shape = RoundedCornerShape(10.dp)
    val spoken = DateText.long(day, lang.language) + (if (status != null) ", " + AttendanceStyle.label(status, lang) else "")
    Box(
        modifier = modifier
            .heightIn(min = 38.dp)
            .clip(shape)
            .background(tone?.soft ?: Color.Transparent)
            .border(2.dp, if (isToday) Brand.solid else Color.Transparent, shape)
            .clearAndSetSemantics { contentDescription = spoken },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            (day.takeLast(2).toIntOrNull() ?: 0).toString(),
            style = if (status == null) Type.subheadline else Type.subheadlineBold,
            color = tone?.ink ?: Brand.text,
        )
    }
}

@Composable
private fun Legend(key: String, title: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Box(Modifier.size(9.dp).clip(CircleShape).background(AttendanceStyle.tone(key).ink))
        Text(title, style = Type.caption, color = Brand.secondary)
    }
}

// MARK: Cases

@Composable
fun CasesSection(child: Child) {
    val lang = LocalLang.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val rows = child.cases.sortedByDescending { it.date ?: "" }
        if (rows.isEmpty()) {
            EmptyState(
                icon = Icons.Rounded.CheckCircle,
                title = lang.t("لا توجد حالات مسجلة", "No cases recorded"),
                message = lang.t(
                    "ستظهر هنا الملاحظات والحالات التي تسجلها المدرسة على ابنك.",
                    "Notes and cases the school records for your child appear here.",
                ),
            )
        } else {
            for (row in rows) CaseCard(row = row)
        }
    }
}

@Composable
fun CaseCard(row: CaseRow) {
    val lang = LocalLang.current
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(row.type, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            FollowStyle.pill(row.followStatus, lang)?.let { (text, tone) -> Pill(text = text, tone = tone) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val date = row.date
            if (!date.isNullOrEmpty()) {
                IconLabel(DateText.medium(DateText.riyadhDay(date), lang.language), Icons.Rounded.CalendarMonth, style = Type.footnote, color = Brand.secondary, iconSize = 14.dp)
            }
            val arrival = row.arrivalTime
            if (!arrival.isNullOrEmpty()) {
                IconLabel(lang.t("الوصول ", "Arrived ") + arrival, Icons.Rounded.Schedule, style = Type.footnote, color = Brand.secondary, iconSize = 14.dp)
            }
            val exit = row.exitTime
            if (!exit.isNullOrEmpty()) {
                IconLabel(lang.t("الخروج ", "Left ") + exit, Icons.AutoMirrored.Rounded.Logout, style = Type.footnote, color = Brand.secondary, iconSize = 14.dp)
            }
        }
    }
}

// MARK: Leave

/** The leave requests of the chosen child, and the button that opens the new-request form. */
@Composable
fun LeaveSection(store: ParentStore, child: Child, showForm: MutableState<Boolean>) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var toCancel by remember { mutableStateOf<LeaveRequest?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        PrimaryButton(
            text = lang.t("طلب استئذان جديد", "New leave request"),
            onClick = { showForm.value = true },
            tone = Tone.AMBER,
            icon = Icons.Rounded.EventAvailable,
        )
        val rows = (store.leaves?.requests ?: emptyList()).filter {
            it.studentId == child.id && (it.schoolId == null || it.schoolId == child.schoolId)
        }
        when {
            store.leaves == null -> Loading()
            rows.isEmpty() -> EmptyState(
                icon = Icons.Rounded.DateRange,
                title = lang.t("لا توجد طلبات استئذان", "No leave requests"),
                message = lang.t("اطلب استئذانًا قبل يوم الغياب، وسيصلك رد المدرسة هنا.", "Ask for leave before the day; the school's answer appears here."),
            )
            else -> {
                for (request in rows) LeaveRow(request, store) { toCancel = request }
            }
        }
    }

    toCancel?.let { request ->
        ConfirmChoiceDialog(
            title = lang.t("إلغاء طلب الاستئذان؟", "Cancel this leave request?"),
            confirmLabel = lang.t("إلغاء الطلب", "Cancel the request"),
            cancelLabel = lang.t("رجوع", "Back"),
            onConfirm = { scope.launch { store.cancel(request) } },
            onDismiss = { toCancel = null },
        )
    }
    ErrorAlert(
        message = if (!showForm.value) store.actionError else null,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

@Composable
private fun LeaveRow(request: LeaveRequest, store: ParentStore, onCancel: () -> Unit) {
    val lang = LocalLang.current
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconLabel(
                DateText.long(request.date, lang.language),
                Icons.Rounded.CalendarMonth,
                style = Type.subheadlineBold,
                color = Brand.text,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            Pill(text = LeaveStyle.label(request.status, lang), tone = LeaveStyle.tone(request.status), icon = LeaveStyle.icon(request.status))
        }
        Text(request.reason, style = Type.subheadline, color = Brand.secondary)
        val note = request.note
        if (!note.isNullOrEmpty()) {
            IconLabel(note, Icons.Rounded.ChatBubble, style = Type.footnote, color = Tone.BLUE.ink, iconSize = 14.dp)
        }
        if (request.status == "pending") {
            SoftButton(text = lang.t("إلغاء الطلب", "Cancel request"), onClick = onCancel, tone = Tone.RED, enabled = !store.sending)
        }
    }
}
