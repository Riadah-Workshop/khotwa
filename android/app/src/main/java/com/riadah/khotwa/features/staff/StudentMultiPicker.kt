package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type

/**
 * Chooses the students of a group (group case entry, trip consents): filter by grade and class, search by name, tick one by one or all
 * that are shown, up to a limit. Students in `already` are marked with `alreadyNote` and cannot be ticked. A page to push.
 *
 * @param selectLabel the label of the «select the shown students» button.
 * @param footer the line under the buttons («Select up to … students per operation.»).
 * @param picked the chosen students' ids (`@Binding var picked` on iOS); every change comes back through [onPickedChange].
 */
@Composable
fun StudentMultiPicker(
    staff: StaffStore,
    limit: Int,
    already: Set<String> = emptySet(),
    alreadyNote: String = "",
    selectLabel: String,
    footer: String,
    picked: List<String>,
    onPickedChange: (List<String>) -> Unit,
) {
    val lang = LocalLang.current
    // A pushed page keeps the lambda it was pushed with, so `picked` may never change while the page is open: the page keeps its own copy
    // (taken again whenever the caller passes a new list) and reports every change.
    var chosen by remember(picked) { mutableStateOf(picked) }
    val choose: (List<String>) -> Unit = { ids ->
        chosen = ids
        onPickedChange(ids)
    }
    var grade by remember { mutableStateOf("") }
    var classroom by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var onlyPicked by remember { mutableStateOf(false) }

    val students: List<StaffStudent> = staff.data?.students ?: emptyList()
    val found: List<StaffStudent> = BatchCases.visible(students, grade, classroom, query)
    val list: List<StaffStudent> = if (onlyPicked) found.filter { it.id in chosen } else found

    ListScaffold(
        title = lang.t("اختيار الطلاب", "Choose the students"),
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("البحث بالاسم…", "Search by name…"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        },
    ) {
        item("controls") {
            AttendanceSection(footer = footer) {
                // Filters.
                val grades = NoticeKinds.grades(students)
                val classes = NoticeKinds.classrooms(students, grade)
                AttendanceMenuRow(
                    label = lang.t("الصف", "Grade"),
                    value = grade,
                    options = listOf("" to lang.t("كل الصفوف", "All grades")) + grades.map { it to it },
                    onSelect = { value ->
                        grade = value
                        classroom = ""
                    },
                )
                AttendanceMenuRow(
                    label = lang.t("الفصل", "Class"),
                    value = classroom,
                    options = listOf("" to lang.t("كل الفصول", "All classes")) + classes.map { it to it },
                    onSelect = { classroom = it },
                )
                // Buttons.
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SoftButton(
                        text = selectLabel,
                        onClick = { choose(BatchCases.adding(chosen, list, already, limit)) },
                        tone = Tone.TEAL,
                        enabled = !(list.isEmpty() || chosen.size >= limit),
                    )
                    SoftButton(
                        text = lang.t("إلغاء التحديد", "Clear selection"),
                        onClick = { choose(emptyList()) },
                        tone = Tone.SLATE,
                        enabled = chosen.isNotEmpty(),
                    )
                }
                AttendanceSwitchRow(lang.t("عرض المحددين فقط", "Show selected only"), onlyPicked, { onlyPicked = it })
                val count = lang.t("الطلاب المحددون", "Selected students") + ": " + chosen.size + " / " + limit + " • " +
                    lang.t("الظاهرون", "Visible students") + ": " + list.size
                Text(count, style = Type.footnoteBold, color = Brand.secondary)
            }
        }
        if (list.isEmpty()) {
            item("empty") {
                AttendanceSection {
                    EmptyState(icon = Icons.Rounded.Group, title = lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
                }
            }
        } else {
            items(list.take(NoticeKinds.shownMax), key = { it.id }) { student ->
                PickerRow(
                    student = student,
                    on = student.id in chosen,
                    recorded = student.id in already,
                    allowed = BatchCases.canPick(chosen, student.id, already, limit),
                    alreadyNote = alreadyNote,
                    onTap = { choose(BatchCases.toggled(chosen, student.id, already, limit)) },
                )
            }
            if (list.size > NoticeKinds.shownMax) {
                item("more") {
                    Text(
                        lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search."),
                        style = Type.footnote,
                        color = Brand.secondary,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun PickerRow(student: StaffStudent, on: Boolean, recorded: Boolean, allowed: Boolean, alreadyNote: String, onTap: () -> Unit) {
    val place = student.grade + " / " + student.classroom
    val line = if (recorded) "$place • $alreadyNote" else place
    val iconTint = when {
        on -> Tone.TEAL.ink
        recorded -> Tone.AMBER.ink
        else -> Brand.secondary
    }
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Brand.card)
            .clickable(enabled = allowed, onClick = onTap)
            .semantics { selected = on }
            .alpha(if (allowed) 1f else 0.55f)
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            when {
                on -> Icons.Rounded.CheckCircle
                recorded -> Icons.Rounded.Schedule
                else -> Icons.Rounded.RadioButtonUnchecked
            },
            contentDescription = null,
            tint = iconTint,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(student.name, style = Type.subheadline, color = Brand.text)
            Text(line, style = Type.caption, color = if (recorded) Tone.AMBER.ink else Brand.secondary)
        }
    }
}
