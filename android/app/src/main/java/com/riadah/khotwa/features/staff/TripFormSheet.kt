package com.riadah.khotwa.features.staff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale

/**
 * A new trip or activity: its details, and the students whose parents are asked to agree. The same rules as the website's form.
 * Shown in a [com.riadah.khotwa.ui.FullSheet]; `onSaved` is called with the new trip's id once it is saved.
 */
@Composable
fun TripFormSheet(store: TripStore, staff: StaffStore, onSaved: (String) -> Unit) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf(TripDraft.new()) }
    var problem by remember { mutableStateOf<String?>(null) }

    // Any change to the trip clears the last «what is missing» line (.onChange(of: draft) on iOS).
    fun change(value: TripDraft) {
        draft = value
        problem = null
    }

    LaunchedEffect(Unit) { store.actionError = null }

    ScreenScaffold(title = lang.t("إضافة نشاط أو رحلة", "Add activity or trip")) {
        // Details
        TripSection(header = lang.t("بيانات النشاط أو الرحلة والموافقات", "Activity or trip details and consents")) {
            TripChoiceRow(
                title = lang.t("نوع النشاط", "Activity type"),
                selected = draft.kind,
                options = TripLogic.kinds.map { it to TripLogic.kindName(it, lang) },
                onSelect = { change(draft.copy(kind = it)) },
            )
            RowDivider()
            TripTextBox(
                label = lang.t("عنوان الرحلة أو النشاط", "Trip or activity title") + " *",
                value = draft.title,
                onChange = { change(draft.copy(title = it.take(TripDraft.titleMax))) },
            )
            RowDivider()
            TripDayRow(
                title = lang.t("التاريخ", "Date") + " *",
                day = draft.eventDate,
                onChange = { change(draft.copy(eventDate = it)) },
            )
            RowDivider()
            TripTextBox(
                label = lang.t("المشرف المسؤول", "Supervising staff member") + " *",
                value = draft.supervisor,
                onChange = { change(draft.copy(supervisor = it.take(TripDraft.titleMax))) },
            )
        }

        // Times
        TripSection(header = lang.t("الأوقات", "Times")) {
            TripTimeRow(lang.t("موعد التجمع", "Meeting time") + " *", draft.meetingTime, { change(draft.copy(meetingTime = it)) }, optional = true)
            RowDivider()
            TripTimeRow(lang.t("موعد الانطلاق", "Departure time") + " *", draft.departureTime, { change(draft.copy(departureTime = it)) }, optional = true)
            RowDivider()
            TripTimeRow(lang.t("موعد العودة", "Return time") + " *", draft.returnTime, { change(draft.copy(returnTime = it)) }, optional = true)
        }

        // Notes
        TripSection(
            header = lang.t("ملاحظات (اختياري)", "Notes (optional)"),
            footer = "${draft.details.length} / ${TripDraft.detailsMax}",
        ) {
            TripTextBox(
                label = null,
                value = draft.details,
                onChange = { change(draft.copy(details = it.take(TripDraft.detailsMax))) },
                minLines = 4,
                singleLine = false,
            )
        }

        // Students
        TripSection(
            header = lang.t("الطلاب", "Students"),
            footer = lang.t(
                "اختر الطلاب، ثم احفظ الموافقات. تأكد من ترتيب أوقات التجمع والانطلاق والعودة.",
                "Select students, then save the consents. Make sure the meeting, departure and return times are in order.",
            ),
        ) {
            val title = draft.studentIds.size.toString() + " / " + TripLogic.studentsMax.toString() + " " + lang.t("طالب", "students")
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable {
                        navigator?.push {
                            StudentMultiPicker(
                                staff = staff,
                                limit = TripLogic.studentsMax,
                                selectLabel = lang.t("تحديد الطلاب الظاهرين", "Select visible students"),
                                footer = lang.t("يمكن اختيار حتى 500 طالب لكل رحلة.", "Up to 500 students can be chosen for a trip."),
                                picked = draft.studentIds,
                                onPickedChange = { change(draft.copy(studentIds = it)) },
                            )
                        }
                    }
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(title, style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
            }
        }

        // Save
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            problem?.let { TripProblemLine(it, Icons.Rounded.Error) }
            if (store.saving) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
            } else {
                PrimaryButton(lang.t("حفظ الموافقات", "Save the consents"), onClick = {
                    val found = draft.problem(lang)
                    problem = found
                    if (found == null) {
                        val ready = draft
                        scope.launch {
                            val id = store.create(ready)
                            if (id != null) {
                                onSaved(id)
                                dismiss?.invoke()
                            }
                        }
                    }
                })
            }
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر حفظ الموافقات", "Could not save the consents"),
    )
}

// MARK: Form rows (shared with TripReplySheet and MovementFormSheet)

/** A group of rows with an optional grey caption above and under it (a Form Section on iOS). */
@Composable
internal fun TripSection(header: String? = null, footer: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column {
        if (header != null) GroupCaption(header)
        Column(Modifier.groupCard(), content = content)
        if (footer != null) GroupCaption(footer)
    }
}

/** A title with the chosen option on the trailing side; a tap opens the options (a menu Picker on iOS). */
@Composable
internal fun TripChoiceRow(
    title: String,
    selected: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    val label = options.firstOrNull { it.first == selected }?.second ?: selected
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled) { open = true }
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = Type.body, color = if (enabled) Brand.text else Brand.secondary, modifier = Modifier.weight(1f))
        Box {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(label, style = Type.body, color = if (enabled) Brand.solid else Brand.secondary)
                Icon(Icons.Rounded.ArrowDropDown, contentDescription = null, tint = if (enabled) Brand.solid else Brand.secondary)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                for ((id, name) in options) {
                    DropdownMenuItem(
                        text = { Text(name) },
                        onClick = {
                            open = false
                            onSelect(id)
                        },
                        trailingIcon = { if (id == selected) Icon(Icons.Rounded.Check, contentDescription = null) },
                    )
                }
            }
        }
    }
}

/** A text box inside a group card, with its caption above it when there is one. */
@Composable
internal fun TripTextBox(
    label: String?,
    value: String,
    onChange: (String) -> Unit,
    placeholder: String? = null,
    minLines: Int = 1,
    singleLine: Boolean = true,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (label != null) Text(label, style = Type.footnote, color = Brand.secondary)
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            modifier = Modifier.fillMaxWidth(),
            singleLine = singleLine,
            minLines = minLines,
            maxLines = if (singleLine) 1 else 10,
            placeholder = { if (placeholder != null) Text(placeholder, style = Type.body) },
            textStyle = Type.body.copy(color = Brand.text),
            shape = RoundedCornerShape(10.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Color.Transparent,
                unfocusedContainerColor = Color.Transparent,
                unfocusedBorderColor = Brand.separator,
                focusedBorderColor = Brand.solid,
            ),
        )
    }
}

/** «Fix this first» in red, above the save button. */
@Composable
internal fun TripProblemLine(text: String, icon: ImageVector) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 4.dp)) {
        Icon(icon, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = Type.footnote, color = Tone.RED.ink)
    }
}

private fun tripUtcMillis(day: LocalDate): Long = day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

/** A school day chosen in the calendar (a compact DatePicker on iOS), from 2020-01-01 to 2100-12-31. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TripDayRow(title: String, day: LocalDate, onChange: (LocalDate) -> Unit) {
    val lang = LocalLang.current
    var open by remember { mutableStateOf(false) }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { open = true }
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        Text(DateText.medium(DateText.day(day), lang.language), style = Type.body, color = Brand.solid)
    }
    if (open) {
        val state = rememberDatePickerState(initialSelectedDateMillis = tripUtcMillis(day), yearRange = 2020..2100)
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    open = false
                    state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
                }) { Text(lang.t("تم", "Done")) }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text(lang.t("إلغاء", "Cancel")) } },
        ) {
            DatePicker(state = state)
        }
    }
}

/**
 * A time of day «HH:mm» (TimeAnswerRow on iOS). An optional time that is not set yet shows as «+ title», and a tap sets it to now;
 * once set it opens the clock and can be cleared again.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TripTimeRow(title: String, value: String, onChange: (String) -> Unit, optional: Boolean) {
    val lang = LocalLang.current
    var open by remember { mutableStateOf(false) }
    if (value.isEmpty() && optional) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable { onChange(DateText.clock(Instant.now())) }
                .padding(horizontal = 16.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.AddCircleOutline, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(10.dp))
            Text(title, style = Type.body, color = Brand.solid)
        }
    } else {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
            Text(
                TripLogic.formatTime(value, lang.language.isArabic, latinDigits = true),
                style = Type.body,
                color = Brand.solid,
                modifier = Modifier.clickable { open = true }.padding(horizontal = 8.dp, vertical = 9.dp),
            )
            if (optional) {
                IconButton(onClick = { onChange("") }) {
                    Icon(Icons.Rounded.Cancel, contentDescription = lang.t("إزالة", "Remove"), tint = Brand.secondary)
                }
            }
        }
    }
    if (open) {
        val parts = value.split(":")
        val state = rememberTimePickerState(
            initialHour = parts.getOrNull(0)?.toIntOrNull()?.coerceIn(0, 23) ?: 0,
            initialMinute = parts.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 59) ?: 0,
            is24Hour = false,
        )
        AlertDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    open = false
                    onChange(String.format(Locale.ROOT, "%02d:%02d", state.hour, state.minute))
                }) { Text(lang.t("تم", "Done")) }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text(lang.t("إلغاء", "Cancel")) } },
            title = { Text(title) },
            text = { TimePicker(state = state) },
        )
    }
}
