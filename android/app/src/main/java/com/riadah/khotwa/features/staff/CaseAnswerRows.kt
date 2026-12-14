package com.riadah.khotwa.features.staff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.ZonedDateTime

/**
 * The boxes a kind of case asks for (its choices, times and short answers), as the rows of a form section.
 * Used by the single-case form and by the group form, so both ask exactly the same things.
 */
@Composable
fun CaseAnswerRows(draft: CaseDraft, onDraftChange: (CaseDraft) -> Unit) {
    val lang = LocalLang.current
    val fields = CaseKinds.fields(draft.type).filter { it.visible(draft.extra) }
    fields.forEachIndexed { index, field ->
        if (index > 0) RowDivider()
        val label = if (lang.language.isArabic) field.ar else field.en
        val shownLabel = if (field.required) "$label *" else label
        val value = draft.extra[field.key] ?: ""
        val answer: (String) -> Unit = { text -> onDraftChange(draft.edited { answer(field.key, text) }) }
        when (val kind = field.kind) {
            is CaseFieldKind.Text -> {
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(shownLabel, style = Type.footnote, color = Brand.secondary)
                    OutlinedTextField(value = value, onValueChange = answer, modifier = Modifier.fillMaxWidth(), singleLine = true)
                }
            }
            is CaseFieldKind.Time -> TimeAnswerRow(title = shownLabel, value = value, onValueChange = answer, optional = !field.required, day = draft.occurredAt)
            is CaseFieldKind.Choice -> {
                val shown = kind.options.filter { it != "لم يوثق بعد" }
                val first = if (field.required) lang.t("اختر", "Choose") else lang.t("لم يوثق بعد", "Not recorded yet")
                val options = listOf("" to first) + shown.map { it to CaseKinds.word(it, lang) }
                CaseMenuPicker(label = shownLabel, options = options, selection = value, onSelect = answer)
            }
        }
    }
}

/** A time-of-day answer («21:30»). Optional ones can be left unset. */
@Composable
fun TimeAnswerRow(title: String, value: String, onValueChange: (String) -> Unit, optional: Boolean, day: Instant) {
    val lang = LocalLang.current
    if (value.isEmpty() && optional) {
        Row(
            Modifier.fillMaxWidth().clickable { onValueChange(DateText.clock(Instant.now())) }.padding(horizontal = 16.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.AddCircleOutline, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(10.dp))
            Text(title, style = Type.body, color = Brand.solid)
        }
        return
    }
    var picking by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        TextButton(onClick = { picking = true }) {
            Text(value.ifEmpty { "--:--" }, style = Type.body, color = Brand.solid)
        }
        if (optional) {
            IconButton(onClick = { onValueChange("") }) {
                Icon(Icons.Rounded.Cancel, contentDescription = lang.t("إزالة", "Remove"), tint = Brand.secondary)
            }
        }
    }
    if (picking) {
        val start = DateText.dateAtClock(value, day.atZone(DateText.riyadh).toLocalDate()) ?: day
        CaseTimePickerDialog(
            initial = start,
            onDismiss = { picking = false },
            onPick = { hour, minute ->
                picking = false
                onValueChange(String.format(java.util.Locale.ROOT, "%02d:%02d", hour, minute))
            },
        )
    }
}

// MARK: Form pieces shared by the case screens (a Form section, a menu picker, a text box, a date-and-time row)

/** A section of an iOS Form: a grey header, the rows on a white card, a grey footer. */
@Composable
internal fun CaseSection(header: String? = null, footer: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (header != null) GroupCaption(header)
        Column(Modifier.groupCard(), content = content)
        if (footer != null) GroupCaption(footer)
    }
}

/** A Picker row: the label, the chosen value, and a menu of the options (id to shown words). */
@Composable
internal fun CaseMenuPicker(
    label: String,
    options: List<Pair<String, String>>,
    selection: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    val shown = options.firstOrNull { it.first == selection }?.second ?: selection
    Box(modifier) {
        Row(
            Modifier.fillMaxWidth().clickable(enabled = enabled) { open = true }.padding(horizontal = 16.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Text(shown, style = Type.body, color = Brand.secondary, maxLines = 2)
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
                    trailingIcon = if (id == selection) {
                        { Icon(Icons.Rounded.Check, contentDescription = null, tint = Brand.solid) }
                    } else {
                        null
                    },
                )
            }
        }
    }
}

/** A box for longer text (TextEditor), cut at `limit` characters while typing, with an optional placeholder. */
@Composable
internal fun CaseTextArea(value: String, onValueChange: (String) -> Unit, minHeight: Int, limit: Int, placeholder: String? = null) {
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(it.take(limit)) },
        modifier = Modifier.fillMaxWidth().heightIn(min = minHeight.dp).padding(8.dp),
        placeholder = if (placeholder != null) {
            { Text(placeholder, style = Type.subheadline) }
        } else {
            null
        },
        textStyle = Type.body,
        shape = RoundedCornerShape(10.dp),
    )
}

/** A date and time chosen together (DatePicker with `.date` and `.hourAndMinute`), in Riyadh time, never after `latest` when given. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CaseDateTimeRow(label: String, value: Instant, onChange: (Instant) -> Unit, latest: Instant? = null) {
    val lang = LocalLang.current
    var pickingDay by remember { mutableStateOf(false) }
    var pickingTime by remember { mutableStateOf(false) }
    val zoned = value.atZone(DateText.riyadh)
    val clamp: (Instant) -> Instant = { chosen -> if (latest != null && chosen.isAfter(latest)) latest else chosen }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = Type.body, color = Brand.text)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SoftButton(
                DateText.medium(DateText.day(value), lang.language),
                onClick = { pickingDay = true },
                tone = Tone.SLATE,
            )
            SoftButton(DateText.clock(value), onClick = { pickingTime = true }, tone = Tone.SLATE)
        }
    }
    if (pickingDay) {
        val lastDay: LocalDate? = latest?.atZone(DateText.riyadh)?.toLocalDate()
        val state = rememberDatePickerState(
            initialSelectedDateMillis = zoned.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                    if (lastDay == null) return true
                    val day = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()
                    return !day.isAfter(lastDay)
                }
            },
        )
        DatePickerDialog(
            onDismissRequest = { pickingDay = false },
            confirmButton = {
                TextButton(onClick = {
                    val millis = state.selectedDateMillis
                    if (millis != null) {
                        val day = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()
                        val moment = ZonedDateTime.of(day, LocalTime.of(zoned.hour, zoned.minute), DateText.riyadh).toInstant()
                        onChange(clamp(moment))
                    }
                    pickingDay = false
                }) { Text(lang.t("تم", "Done")) }
            },
            dismissButton = { TextButton(onClick = { pickingDay = false }) { Text(lang.t("إلغاء", "Cancel")) } },
        ) {
            DatePicker(state = state)
        }
    }
    if (pickingTime) {
        CaseTimePickerDialog(
            initial = value,
            onDismiss = { pickingTime = false },
            onPick = { hour, minute ->
                pickingTime = false
                val moment = ZonedDateTime.of(zoned.toLocalDate(), LocalTime.of(hour, minute), DateText.riyadh).toInstant()
                onChange(clamp(moment))
            },
        )
    }
}

/** A clock (hour and minute, 24 hours) in a dialog, starting at `initial` in Riyadh time. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CaseTimePickerDialog(initial: Instant, onDismiss: () -> Unit, onPick: (Int, Int) -> Unit) {
    val lang = LocalLang.current
    val zoned = initial.atZone(DateText.riyadh)
    val state = rememberTimePickerState(initialHour = zoned.hour, initialMinute = zoned.minute, is24Hour = true)
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { TextButton(onClick = { onPick(state.hour, state.minute) }) { Text(lang.t("تم", "Done")) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(lang.t("إلغاء", "Cancel")) } },
        text = { TimePicker(state = state) },
    )
}
