package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.ReportGradeClasses
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListRow
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.groupCard

/**
 * Which grades, classes or students a report is about. Nothing chosen means the whole school; a grade with no class chosen counts whole.
 * Shown in a FullSheet; `scope` and `onScope` are the binding of iOS.
 */
@Composable
fun ReportScopeSheet(store: ReportStore, scope: ReportScope, onScope: (ReportScope) -> Unit, mode: String) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    var text by remember { mutableStateOf("") }
    val grades: List<ReportGradeClasses> = store.setup?.grades ?: emptyList()
    fun classes(grade: String): List<String> = grades.firstOrNull { it.grade == grade }?.classes ?: emptyList()

    LaunchedEffect(text) { store.search(text) }

    fun toggleGrade(grade: String) {
        if (grade in scope.grades) {
            val left = scope.grades - grade
            val kept = scope.classes.filter { key -> left.any { key.startsWith("$it|") } }
            onScope(scope.copy(grades = left, classes = kept))
        } else if (scope.grades.size < ReportLogic.gradesMax) {
            onScope(scope.copy(grades = scope.grades + grade))
        }
    }

    fun toggleClass(key: String) {
        if (key in scope.classes) {
            onScope(scope.copy(classes = scope.classes - key))
        } else if (scope.classes.size < ReportLogic.classesMax) {
            onScope(scope.copy(classes = scope.classes + key))
        }
    }

    PageFrame(
        title = lang.t("اختيار الصفوف والفصول", "Choose grades and classes"),
        actions = {
            TextButton(onClick = { onScope(ReportScope()) }, enabled = !scope.isWholeSchool) { Text(lang.t("مسح الاختيار", "Clear")) }
            TextButton(onClick = { close?.invoke() }) { Text(lang.t("تم", "Done")) }
        },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            // Grades
            GroupCaption(lang.t("الصفوف", "Grades"))
            Column(Modifier.groupCard()) {
                grades.forEachIndexed { index, entry ->
                    if (index > 0) RowDivider()
                    ReportChoiceRow(entry.grade, chosen = entry.grade in scope.grades) { toggleGrade(entry.grade) }
                }
            }
            GroupCaption(lang.t("بلا اختيار يعني كل المدرسة.", "Nothing chosen means the whole school."))

            // Classes of the chosen grades
            if (scope.grades.isNotEmpty()) {
                GroupCaption(lang.t("الفصول (اتركها فارغة لكل فصول الصف)", "Classes (leave empty for the whole grade)"))
                Column(Modifier.groupCard()) {
                    var first = true
                    for (grade in scope.grades) {
                        for (classroom in classes(grade)) {
                            val key = ReportLogic.classKey(grade, classroom)
                            if (!first) RowDivider()
                            first = false
                            ReportChoiceRow("$grade / $classroom", chosen = key in scope.classes) { toggleClass(key) }
                        }
                    }
                }
            }

            // Students (a detailed report only)
            if (mode == "detail") {
                val results = store.found.filter { found -> scope.people.none { it.id == found.id } }
                GroupCaption(lang.t("أو طلاب محددون", "Or chosen students"))
                SearchField(value = text, onChange = { text = it }, placeholder = lang.t("اكتب حرفين أو أكثر", "Type two letters or more"))
                if (results.isNotEmpty() || scope.people.isNotEmpty()) {
                    Column(Modifier.groupCard()) {
                        results.forEachIndexed { index, person ->
                            if (index > 0) RowDivider()
                            ListRow(
                                title = person.name,
                                subtitle = person.grade + " / " + person.classroom,
                                onClick = {
                                    if (scope.people.size < ReportLogic.studentsMax) onScope(scope.copy(people = scope.people + person))
                                    text = ""
                                },
                            )
                        }
                        scope.people.forEachIndexed { index, person ->
                            if (index > 0 || results.isNotEmpty()) RowDivider()
                            ListRow(
                                title = person.name,
                                subtitle = person.grade + " / " + person.classroom,
                                trailing = {
                                    IconButton(onClick = { onScope(scope.copy(people = scope.people.filter { it.id != person.id })) }) {
                                        Icon(
                                            Icons.Rounded.Cancel,
                                            contentDescription = lang.t("إزالة", "Remove") + " " + person.name,
                                            tint = Brand.secondary,
                                        )
                                    }
                                },
                            )
                        }
                    }
                }
                GroupCaption(lang.t("يُعرض تقرير هؤلاء الطلاب فقط.", "The report is about these students only."))
            }
        }
    }
}

/** A row that is ticked when chosen. */
@Composable
internal fun ReportChoiceRow(title: String, chosen: Boolean, enabled: Boolean = true, action: () -> Unit) {
    ListRow(
        title = title,
        titleColor = if (enabled) null else Brand.secondary,
        onClick = if (enabled) action else null,
        trailing = if (chosen) {
            { Icon(Icons.Rounded.Check, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(20.dp)) }
        } else {
            null
        },
    )
}
