package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** A coloured line with an icon (a Label on a soft background on iOS): a warning, a problem, or «saved». */
@Composable
internal fun ReportBanner(text: String, icon: ImageVector?, tone: Tone) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(tone.soft).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (icon != null) Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(16.dp))
        Text(text, style = Type.footnote, color = tone.ink, modifier = Modifier.weight(1f))
    }
}

/**
 * «التقويم الدراسي»: the school year and its terms, which the term and school-year reports use. The default is an approximation until the
 * school saves its own. Saving changes the reports at once.
 */
@Composable
fun ReportCalendarView(store: ReportStore, setup: ReportSetup) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf<CalendarDraft?>(null) }
    var saved by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val arabic = lang.language.isArabic
    val current = draft ?: CalendarDraft(setup.calendar)

    fun edit(change: (CalendarDraft) -> CalendarDraft) {
        draft = change(draft ?: CalendarDraft(setup.calendar))
        saved = false
        problem = null
    }

    fun save() {
        val calendar = current.calendar
        val wrong = ReportLogic.checkCalendar(calendar)
        if (wrong != null) {
            problem = ReportLogic.calendarProblemText(wrong, arabic)
            saved = false
            return
        }
        scope.launch {
            if (store.saveCalendar(calendar)) {
                draft = null
                saved = true
            }
        }
    }

    fun reset() {
        problem = null
        scope.launch {
            if (store.resetCalendar()) {
                draft = null
                saved = true
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(lang.t("التقويم الدراسي", "The school calendar"), style = Type.headline, color = Brand.text)
            Text(lang.t("تستخدمه تقارير «الفصل الدراسي» و«العام الدراسي».", "Used by the term and school-year reports."), style = Type.footnote, color = Brand.secondary)
        }
        if (!setup.custom) ReportBanner(ReportLogic.approximateCalendarText(setup.stale, arabic), Icons.Rounded.Warning, Tone.AMBER)
        SpanCard(
            title = lang.t("العام الدراسي", "School year"),
            from = current.year.from,
            to = current.year.to,
            onFrom = { value -> edit { it.copy(year = it.year.copy(from = value)) } },
            onTo = { value -> edit { it.copy(year = it.year.copy(to = value)) } },
            enabled = !store.savingCalendar,
        )
        current.terms.forEachIndexed { index, term ->
            SpanCard(
                title = lang.t("الفصل الدراسي ", "Term ") + (index + 1),
                from = term.from,
                to = term.to,
                onFrom = { value ->
                    edit { d -> if (index < d.terms.size) d.copy(terms = d.terms.mapIndexed { i, span -> if (i == index) span.copy(from = value) else span }) else d }
                },
                onTo = { value ->
                    edit { d -> if (index < d.terms.size) d.copy(terms = d.terms.mapIndexed { i, span -> if (i == index) span.copy(to = value) else span }) else d }
                },
                enabled = !store.savingCalendar,
            )
        }
        problem?.let { ReportBanner(it, Icons.Rounded.Warning, Tone.RED) }
        if (saved) {
            ReportBanner(lang.t("تم الحفظ. الفترات الجديدة تظهر الآن في التقارير.", "Saved. The new periods are now in the reports."), Icons.Rounded.CheckCircle, Tone.GREEN)
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            PrimaryButton(
                lang.t("حفظ التقويم", "Save the calendar"),
                onClick = { save() },
                enabled = !store.savingCalendar && draft != null,
                loading = store.savingCalendar,
            )
            SoftButton(
                lang.t("العودة إلى التقويم التقريبي", "Back to the approximate calendar"),
                onClick = { reset() },
                tone = Tone.SLATE,
                enabled = !store.savingCalendar && setup.custom,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    val failure = store.actionError
    if (failure != null) {
        AlertDialog(
            onDismissRequest = { store.actionError = null },
            confirmButton = { TextButton(onClick = { store.actionError = null }) { Text(lang.t("حسناً", "OK")) } },
            title = { Text(lang.t("تعذر الحفظ", "Could not save")) },
            text = { Text(failure) },
        )
    }
}

@Composable
private fun SpanCard(title: String, from: String, to: String, onFrom: (String) -> Unit, onTo: (String) -> Unit, enabled: Boolean) {
    val lang = LocalLang.current
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, style = Type.subheadlineBold, color = Brand.text)
        ReportDateField(lang.t("من", "From"), from, onFrom, enabled = enabled)
        ReportDateField(lang.t("إلى", "To"), to, onTo, enabled = enabled)
    }
}
