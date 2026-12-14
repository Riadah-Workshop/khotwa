package com.riadah.khotwa.features.staff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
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
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/**
 * One admission or transfer request: who, which school, the date, the status, the follow-up checklist and notes.
 * Shown in a [com.riadah.khotwa.ui.FullSheet] that stays open while a save is under way.
 */
@Composable
fun MovementFormSheet(store: MovementsStore, staff: StaffStore, start: MovementDraft) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf(start.copy()) }
    var pick by remember { mutableStateOf(if (start.revision > 0) start.name else "") }
    var problem by remember { mutableStateOf<String?>(null) }

    val students: List<StaffStudent> = staff.data?.students ?: emptyList()

    fun link(student: StaffStudent?) {
        draft = draft.copy().also { it.link(student) }
    }

    fun save() {
        scope.launch {
            val found = Movements.problem(draft, lang.language.isArabic)
            problem = found
            if (found != null) return@launch
            if (store.save(draft)) dismiss?.invoke()
        }
    }

    ScreenScaffold(
        title = Movements.kindName(draft.kind, lang),
        actions = {
            TextButton(onClick = { save() }, enabled = !store.saving) {
                Text(if (store.saving) lang.t("جارٍ الحفظ…", "Saving…") else lang.t("حفظ الطلب", "Save request"))
            }
        },
    ) {
        // Student
        val list = Movements.matches(students, pick)
        TripSection(
            header = lang.t("ربط بطالب موجود — ابحث بالاسم", "Link an existing student — search by name"),
            footer = if (draft.studentId.isEmpty() && draft.kind != "outgoing") {
                lang.t(
                    "يمكن حفظ طلبه قبل إضافته للدليل، ثم ربطه بملفه لاحقًا من تعديل الطلب.",
                    "Save the application before adding the student to the directory, then link their file by editing this request.",
                )
            } else {
                null
            },
        ) {
            TripTextBox(label = null, value = pick, onChange = { pick = it }, placeholder = lang.t("اسم الطالب", "Student name"))
            if (draft.kind != "outgoing") {
                RowDivider()
                MovementOptionRow(
                    title = lang.t("طالب جديد غير مسجل في الدليل", "New student not in directory"),
                    detail = null,
                    on = draft.studentId.isEmpty(),
                    action = { link(null) },
                )
            }
            if (draft.studentId.isNotEmpty() && list.none { it.id == draft.studentId }) {
                RowDivider()
                MovementOptionRow(title = draft.name, detail = null, on = true, action = {})
            }
            for (student in list) {
                RowDivider()
                MovementOptionRow(
                    title = student.name,
                    detail = student.grade + " / " + student.classroom,
                    on = draft.studentId == student.id,
                    action = { link(student) },
                )
            }
        }

        // Name, for a student not in the directory
        if (draft.studentId.isEmpty()) {
            TripSection {
                TripTextBox(label = null, value = draft.name, onChange = { draft = draft.copy(name = it) }, placeholder = lang.t("اسم الطالب", "Student name"))
                TripTextBox(label = null, value = draft.grade, onChange = { draft = draft.copy(grade = it) }, placeholder = lang.t("الصف", "Grade"))
                TripTextBox(
                    label = null,
                    value = draft.classroom,
                    onChange = { draft = draft.copy(classroom = it) },
                    placeholder = lang.t("الفصل (اختياري)", "Class (optional)"),
                )
            }
        }

        // Details
        TripSection {
            TripDayRow(
                title = lang.t("تاريخ الطلب", "Request date"),
                day = DateText.dateFromDay(draft.date) ?: DateText.todayDate(),
                onChange = { draft = draft.copy(date = DateText.day(it)) },
            )
            RowDivider()
            if (draft.kind != "admission") {
                TripTextBox(
                    label = null,
                    value = draft.school,
                    onChange = { draft = draft.copy(school = it) },
                    placeholder = Movements.schoolLabel(draft.kind, lang),
                )
            }
            TripTextBox(
                label = null,
                value = draft.responsible,
                onChange = { draft = draft.copy(responsible = it) },
                placeholder = lang.t("المسؤول", "Responsible person"),
            )
            RowDivider()
            TripChoiceRow(
                title = lang.t("الحالة", "Status"),
                selected = draft.status,
                options = Movements.statuses.map { it to Movements.statusName(it, lang) },
                onSelect = { draft = draft.copy(status = it) },
            )
        }

        // Checklist
        TripSection(header = lang.t("قائمة المتابعة", "Follow-up checklist")) {
            Movements.checks.forEachIndexed { index, check ->
                if (index > 0) RowDivider()
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(Movements.checkName(check, lang), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
                    Switch(
                        checked = check in draft.checks,
                        onCheckedChange = { on ->
                            if (on != (check in draft.checks)) draft = draft.copy().also { it.toggle(check) }
                        },
                    )
                }
            }
        }

        // Notes
        TripSection {
            TripTextBox(
                label = null,
                value = draft.notes,
                onChange = { draft = draft.copy(notes = it.take(Movements.notesMax)) },
                placeholder = lang.t("ملاحظات (اختياري)", "Notes (optional)"),
                minLines = 2,
                singleLine = false,
            )
        }

        problem?.let { TripProblemLine(it, Icons.Rounded.Warning) }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

/** A choice with a round tick: «new student», or one directory student to link. */
@Composable
private fun MovementOptionRow(title: String, detail: String?, on: Boolean, action: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = action)
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (on) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
            contentDescription = null,
            tint = if (on) Tone.TEAL.ink else Brand.secondary,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = Type.subheadline, color = Brand.text)
            if (detail != null) Text(detail, style = Type.caption, color = Brand.secondary)
        }
    }
}
