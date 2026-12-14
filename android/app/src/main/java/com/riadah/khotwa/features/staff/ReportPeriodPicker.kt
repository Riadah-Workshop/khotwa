package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** The names a period picker shows (the static helpers of ReportPeriodPicker on iOS). */
object ReportPeriodNames {
    fun kindName(kind: PeriodKind, lang: LanguageStore): String = when (kind) {
        PeriodKind.WEEK -> lang.t("أسبوع", "Week")
        PeriodKind.MONTH -> lang.t("شهر", "Month")
        PeriodKind.TERM -> lang.t("فصل دراسي", "Term")
        PeriodKind.YEAR -> lang.t("العام الدراسي", "School year")
        PeriodKind.CUSTOM -> lang.t("فترة محددة", "Custom")
    }

    fun text(found: ReportPeriod, lang: LanguageStore): String {
        val range = ReportLogic.formatRange(found.from, found.to)
        return if (lang.language.isArabic) found.label.ar + " · " + range.ar else found.label.en + " · " + range.en
    }
}

/**
 * Choose a period: a kind, then which one (back and forth for weeks and months, a term number, or two dates). Used for the period of a report
 * and for the period it is compared with. `pick` and `onPick` are the binding of iOS.
 */
@Composable
fun ReportPeriodPicker(pick: PeriodPick, onPick: (PeriodPick) -> Unit, setup: ReportSetup, title: String) {
    val lang = LocalLang.current
    val period = ReportLogic.resolve(pick, setup.today, setup.calendar)

    fun setKind(kind: PeriodKind) {
        var next = pick.copy(kind = kind, offset = 0)
        if (kind == PeriodKind.TERM) next = next.copy(term = ReportLogic.currentTerm(setup.calendar, setup.today))
        if (next.from.isEmpty()) next = next.copy(from = setup.today.take(8) + "01")
        if (next.to.isEmpty()) next = next.copy(to = setup.today)
        onPick(next)
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            ReportMenu(
                options = PeriodKind.entries.map { it to ReportPeriodNames.kindName(it, lang) },
                selection = pick.kind,
                onSelect = { setKind(it) },
            )
        }
        if (pick.kind == PeriodKind.WEEK || pick.kind == PeriodKind.MONTH) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SoftButton(
                    lang.t("السابق", "Earlier"),
                    onClick = { onPick(pick.copy(offset = pick.offset - 1)) },
                    tone = Tone.SLATE,
                    icon = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                )
                SoftButton(
                    lang.t("التالي", "Later"),
                    onClick = { onPick(pick.copy(offset = minOf(0, pick.offset + 1))) },
                    tone = Tone.SLATE,
                    icon = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                    enabled = pick.offset < 0,
                )
            }
        }
        if (pick.kind == PeriodKind.TERM) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(lang.t("الفصل", "Term"), style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                ReportMenu(
                    options = setup.calendar.terms.indices.map { (it + 1) to lang.t("الفصل الدراسي ", "Term ") + (it + 1) },
                    selection = pick.term,
                    onSelect = { onPick(pick.copy(term = it)) },
                )
            }
        }
        if (pick.kind == PeriodKind.CUSTOM) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ReportDateField(lang.t("من", "From"), pick.from, { onPick(pick.copy(from = it)) }, latest = setup.today)
                ReportDateField(lang.t("إلى", "To"), pick.to, { onPick(pick.copy(to = it)) }, latest = setup.today)
            }
        }
        if (period != null) {
            Text(ReportPeriodNames.text(period, lang), style = Type.subheadlineBold, color = Brand.text)
        } else {
            Text(
                lang.t("هذه الفترة لم تبدأ بعد، أو أن التواريخ غير صحيحة", "This period has not begun, or the dates are not right"),
                style = Type.footnote,
                color = Tone.AMBER.ink,
            )
        }
    }
}

/** A menu that shows the chosen value and opens the choices (Picker with .menu on iOS). */
@Composable
internal fun <T> ReportMenu(options: List<Pair<T, String>>, selection: T, onSelect: (T) -> Unit, enabled: Boolean = true) {
    var open by remember { mutableStateOf(false) }
    val label = options.firstOrNull { it.first == selection }?.second ?: ""
    Box {
        Row(
            Modifier
                .clip(RoundedCornerShape(8.dp))
                .clickable(enabled = enabled) { open = true }
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Type.subheadline, color = if (enabled) Brand.solid else Brand.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.width(2.dp))
            Icon(Icons.Rounded.ArrowDropDown, contentDescription = null, tint = if (enabled) Brand.solid else Brand.secondary, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((value, text) in options) {
                DropdownMenuItem(
                    text = { Text(text) },
                    onClick = {
                        open = false
                        onSelect(value)
                    },
                    trailingIcon = if (value == selection) {
                        { Icon(Icons.Rounded.Check, contentDescription = null, tint = Brand.solid) }
                    } else {
                        null
                    },
                )
            }
        }
    }
}

private fun dayMillis(date: LocalDate): Long = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

private fun dayOfMillis(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()

/**
 * A date with its label and the system date picker (a compact DatePicker on iOS). `day` is «2026-12-10»; `latest`, when given, is the last day
 * that can be chosen.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ReportDateField(label: String, day: String, onDay: (String) -> Unit, latest: String? = null, enabled: Boolean = true) {
    val lang = LocalLang.current
    var open by remember { mutableStateOf(false) }
    val limit: LocalDate? = latest?.let { DateText.dateFromDay(it) }
    val shown: LocalDate = DateText.dateFromDay(day) ?: limit ?: DateText.todayDate()
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        Text(
            DateText.medium(DateText.day(shown), lang.language),
            style = Type.subheadline,
            color = if (enabled) Brand.text else Brand.secondary,
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(Brand.separator.copy(alpha = 0.25f))
                .clickable(enabled = enabled) { open = true }
                .padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
    if (open) {
        val lastMillis: Long? = limit?.let { dayMillis(it) }
        val state = rememberDatePickerState(
            initialSelectedDateMillis = dayMillis(shown),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean = lastMillis == null || utcTimeMillis <= lastMillis
            },
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    val chosen = state.selectedDateMillis
                    if (chosen != null) onDay(DateText.day(dayOfMillis(chosen)))
                    open = false
                }) { Text(lang.t("تم", "Done")) }
            },
            dismissButton = {
                TextButton(onClick = { open = false }) { Text(lang.t("إلغاء", "Cancel")) }
            },
        ) {
            DatePicker(state = state)
        }
    }
}
