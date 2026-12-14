package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch
import java.time.LocalDate

/** The four parts of «الحصر» (AttendanceHome.Part on iOS). */
enum class AttendancePart { ROUND, ABSENTEES, SCAN, FOLLOW }

/** «الحصر»: the class round, the absentees of a period, the barcode scan and the repeated-absence follow-up, behind one row of choices. */
@Composable
fun AttendanceHome(store: StaffStore, recorder: String) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var part by rememberSaveable { mutableStateOf(AttendancePart.ROUND) }

    PageFrame(title = lang.t("الحصر", "Attendance")) {
        CompositionLocalProvider(LocalStaffRecorder provides recorder) {
            Column(Modifier.fillMaxSize()) {
                ChipBar(
                    items = AttendancePart.entries.map { ChipItem(it, attendancePartLabel(it, lang)) },
                    selection = part,
                    onSelect = { part = it },
                )
                val message = store.loadError
                if (message != null && store.data == null) {
                    LoadFailure(message) { scope.launch { store.load() } }
                } else {
                    Box(Modifier.weight(1f).fillMaxWidth()) {
                        when (part) {
                            AttendancePart.ROUND -> RoundScreen(store)
                            AttendancePart.ABSENTEES -> AbsenteesScreen(store)
                            AttendancePart.SCAN -> ScanScreen(store)
                            AttendancePart.FOLLOW -> FollowCentreScreen(store)
                        }
                    }
                }
            }
        }
    }
}

private fun attendancePartLabel(value: AttendancePart, lang: LanguageStore): String = when (value) {
    AttendancePart.ROUND -> lang.t("جولة الحصر", "Round")
    AttendancePart.ABSENTEES -> lang.t("الغائبون", "Absentees")
    AttendancePart.SCAN -> lang.t("مسح الباركود", "Scan")
    AttendancePart.FOLLOW -> lang.t("متابعة الغياب", "Follow-up")
}

// MARK: Pieces shared by the attendance screens (the rows of an inset-grouped List on iOS)

/** The scrolling list of an attendance part (List(.insetGrouped)). */
@Composable
internal fun AttendanceList(modifier: Modifier = Modifier, content: LazyListScope.() -> Unit) {
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        content = content,
    )
}

/** One Section of a List: an optional caption above, the rows in a white card, an optional grey note under it. */
@Composable
internal fun AttendanceSection(
    header: String? = null,
    footer: String? = null,
    plain: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth()) {
        if (header != null) GroupCaption(header)
        val inner = if (plain) Modifier.fillMaxWidth() else Modifier.groupCard().padding(horizontal = 16.dp, vertical = 12.dp)
        Column(inner, verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
        if (footer != null) GroupCaption(footer)
    }
}

/** A spinner in its own row («HStack { Spacer(); ProgressView(); Spacer() }»). */
@Composable
internal fun AttendanceSpinner() {
    Box(Modifier.fillMaxWidth().padding(vertical = 6.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = Brand.solid, modifier = Modifier.size(28.dp))
    }
}

/** The whole page busy (ProgressView in the middle). */
@Composable
internal fun AttendanceBusyPage() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = Brand.solid)
    }
}

/** A labelled switch row (Toggle). */
@Composable
internal fun AttendanceSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(10.dp))
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            enabled = enabled,
            colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid, checkedThumbColor = Color.White),
        )
    }
}

/** A labelled choice from a short list (Picker with the menu style): the chosen value, and a menu of the others on a tap. */
@Composable
internal fun AttendanceMenuRow(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    val shown = options.firstOrNull { it.first == value }?.second ?: value
    Box(Modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(enabled = enabled && options.isNotEmpty()) { open = true }
                .alpha(if (enabled) 1f else 0.5f)
                .padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(10.dp))
            Text(shown, style = Type.body, color = Brand.secondary, maxLines = 1)
            Icon(Icons.Rounded.ArrowDropDown, contentDescription = null, tint = Brand.secondary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((id, text) in options) {
                DropdownMenuItem(
                    text = { Text(text) },
                    onClick = {
                        open = false
                        onSelect(id)
                    },
                    leadingIcon = if (id == value) ({ Icon(Icons.Rounded.Check, contentDescription = null) }) else null,
                )
            }
        }
    }
}

private const val dayMillis = 86_400_000L

/**
 * A school day chosen with the calendar (a compact DatePicker in Riyadh time, `in: ...Date()`): the day is shown, a tap opens the
 * calendar, and days after today cannot be picked.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AttendanceDayRow(label: String, day: String, onPick: (String) -> Unit, enabled: Boolean = true) {
    val lang = LocalLang.current
    var open by remember { mutableStateOf(false) }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled) { open = true }
            .alpha(if (enabled) 1f else 0.5f)
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(10.dp))
        Text(
            DateText.medium(day, lang.language),
            style = Type.subheadlineBold,
            color = Brand.solid,
            modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Brand.page).padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
    if (open) {
        val today = DateText.todayDate()
        val start = (DateText.dateFromDay(day) ?: today).toEpochDay() * dayMillis
        val limit = remember(today) {
            object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean = Math.floorDiv(utcTimeMillis, dayMillis) <= today.toEpochDay()
                override fun isSelectableYear(year: Int): Boolean = year <= today.year
            }
        }
        val state = rememberDatePickerState(initialSelectedDateMillis = start, selectableDates = limit)
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    val picked = state.selectedDateMillis
                    open = false
                    if (picked != null) onPick(DateText.day(LocalDate.ofEpochDay(Math.floorDiv(picked, dayMillis))))
                }) { Text(lang.t("حسنًا", "OK")) }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text(lang.t("إلغاء", "Cancel")) } },
        ) {
            DatePicker(state = state)
        }
    }
}
