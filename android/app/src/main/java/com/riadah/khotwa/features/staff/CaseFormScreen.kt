package com.riadah.khotwa.features.staff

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * The case form: a new case (any of the nine kinds) or an edit. Opens as a sheet (inside [FullSheet]); the same rules as the website's form.
 * `recorder` is the signed-in person's name, shown at the bottom («recorded by»). `onSaved` is called with the saved case's id; its flag is
 * true when the person chose «save and notify the parent».
 */
@Composable
fun CaseFormScreen(store: StaffStore, draft: CaseDraft, recorder: String, onSaved: (String, Boolean) -> Unit) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf(draft) }
    var problem by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) { store.actionError = null }

    val student: StaffStudent? = store.student(current.studentId)
    val title = when {
        current.isEditing -> lang.t("تعديل الحالة", "Edit case")
        current.type == CaseKinds.incident -> lang.t("تسجيل واقعة", "Record an incident")
        else -> lang.t("حالة جديدة", "New case")
    }

    /** The student changed: a visit takes the guardian's name as the visitor when none is written yet. */
    fun chooseStudent(id: String) {
        current = current.edited {
            studentId = id
            val guardian = store.student(id)?.guardian ?: ""
            if (type == CaseKinds.visit && (extra["visitorName"] ?: "").isEmpty() && guardian.isNotEmpty()) answer("visitorName", guardian)
        }
    }

    fun submit(notify: Boolean) {
        problem = current.problem(lang)
        if (problem != null) return
        val ready = current
        scope.launch {
            val id = store.save(ready)
            if (id != null) {
                onSaved(id, notify)
                dismiss?.invoke()
            }
        }
    }

    ScreenScaffold(title = title) {
        // MARK: Student
        CaseSection(header = lang.t("الطالب", "Student")) {
            val studentRow: @Composable () -> Unit = {
                if (student != null) {
                    Column {
                        Text(student.name, style = Type.headline, color = Brand.text)
                        Text(student.grade + " • " + student.classroom, style = Type.footnote, color = Brand.secondary)
                    }
                } else {
                    Text(lang.t("اختر الطالب", "Choose the student"), style = Type.body, color = Brand.secondary)
                }
            }
            if (current.isEditing) {
                Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) { studentRow() }
            } else {
                Row(
                    Modifier.fillMaxWidth()
                        .clickable {
                            navigator?.push {
                                StudentPicker(store = store, selection = current.studentId, onSelect = { id -> chooseStudent(id) })
                            }
                        }
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.weight(1f)) { studentRow() }
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
                }
            }
            RowDivider()
            CaseDateTimeRow(
                label = lang.t("التاريخ والوقت — توقيت الرياض", "Date and time (Riyadh)"),
                value = current.occurredAt,
                onChange = { moment -> current = current.edited { occurredAt = moment } },
                latest = Instant.now(),
            )
            val note = repeatNote(store, current, lang)
            if (note != null) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, tint = Tone.AMBER.ink, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(note, style = Type.footnote, color = Tone.AMBER.ink)
                }
            }
        }

        // MARK: Kind
        CaseSection(header = lang.t("نوع الحالة", "Kind of case")) {
            CaseMenuPicker(
                label = lang.t("نوع الحالة", "Kind of case"),
                options = CaseKinds.types.map { it to CaseKinds.typeName(it, lang) },
                selection = current.type,
                onSelect = { newType ->
                    if (newType != current.type) {
                        current = current.edited { start(type = newType, schoolStart = store.schoolStart, guardian = student?.guardian ?: "") }
                    }
                },
            )
        }

        // MARK: Answers
        if (CaseKinds.fields(current.type).isNotEmpty()) {
            CaseSection(header = CaseKinds.typeName(current.type, lang)) {
                CaseAnswerRows(draft = current, onDraftChange = { current = it })
            }
        }

        // MARK: Written
        if (!CaseKinds.detailsFromFields(current.type)) {
            CaseSection(header = lang.t("تفاصيل الحالة / الملاحظة *", "Details / note *"), footer = "${current.details.length} / 3000") {
                CaseTextArea(value = current.details, onValueChange = { text -> current = current.edited { details = text } }, minHeight = 100, limit = 3000)
            }
        }
        if (current.type != CaseKinds.violation || current.extra["actionChoice"] == "أخرى") {
            CaseSection(header = lang.t("الإجراء المتخذ *", "Action taken *"), footer = "${current.action.length} / 3000") {
                CaseTextArea(value = current.action, onValueChange = { text -> current = current.edited { action = text } }, minHeight = 80, limit = 3000)
            }
        }

        // MARK: Follow-up
        CaseSection(header = lang.t("المتابعة", "Follow-up")) {
            val options = buildList {
                add("none" to lang.t("لا تحتاج إلى متابعة", "No follow-up needed"))
                add("open" to lang.t("تحتاج إلى متابعة", "Needs follow-up"))
                if (current.isEditing) add("done" to lang.t("متابعة مغلقة", "Follow-up closed"))
            }
            CaseMenuPicker(
                label = lang.t("المتابعة", "Follow-up"),
                options = options,
                selection = current.followStatus,
                onSelect = { status -> current = current.edited { followStatus = status } },
            )
        }

        // MARK: Footer
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val text = problem
            if (text != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Error, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(text, style = Type.footnote, color = Tone.RED.ink)
                }
            }
            if (store.saving) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
            } else {
                PrimaryButton(
                    text = if (current.isEditing) lang.t("حفظ التعديل", "Save changes") else lang.t("حفظ فقط", "Save only"),
                    onClick = { submit(notify = false) },
                )
                if (!current.isEditing && StaffFigures.whatsappNumber(student?.phone) != null) {
                    SoftButton(
                        text = lang.t("حفظ وإشعار ولي الأمر", "Save and notify the parent"),
                        onClick = { submit(notify = true) },
                        modifier = Modifier.fillMaxWidth(),
                        tone = Tone.GREEN,
                    )
                }
            }
            GroupCaption(lang.t("مدخل البيانات: ", "Recorded by: ") + recorder)
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر حفظ الحالة", "Could not save the case"),
    )
}

/** «Earlier records: 3 • last on …» for the kinds the website warns about. */
private fun repeatNote(store: StaffStore, draft: CaseDraft, lang: LanguageStore): String? {
    val watched = listOf(CaseKinds.morningLate, CaseKinds.earlyLeave, CaseKinds.violation, CaseKinds.lessonLate)
    if (draft.studentId.isEmpty() || !watched.contains(draft.type)) return null
    val earlier = (store.casesByStudent[draft.studentId] ?: emptyList()).filter { it.type == draft.type && it.id != draft.editingID }
    val last = earlier.firstOrNull() ?: return null
    val whenText = DateText.stamp(last.occurredAt ?: "", lang.language)
    return lang.t("عدد السجلات السابقة: ${earlier.size} • آخر تسجيل: $whenText", "Earlier records: ${earlier.size} • last on $whenText")
}

/** Finds a student by name, grade or class and hands back the id (pushed from the case form). */
@Composable
fun StudentPicker(store: StaffStore, selection: String, onSelect: (String) -> Unit) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    var query by remember { mutableStateOf("") }
    val limit = 100
    val found = store.search(query)

    ListScaffold(
        title = lang.t("اختر الطالب", "Choose the student"),
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("اسم الطالب أو الصف أو الفصل", "Student name, grade or class"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        },
    ) {
        if (found.isEmpty()) {
            item { EmptyState(icon = Icons.Rounded.Search, title = lang.t("لا توجد نتائج", "No results")) }
        } else {
            item {
                Column(Modifier.groupCard()) {
                    found.take(limit).forEachIndexed { index, student ->
                        if (index > 0) RowDivider()
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable {
                                    onSelect(student.id)
                                    navigator?.pop()
                                }
                                .padding(horizontal = 16.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(student.name, style = Type.body, color = Brand.text)
                                Text(student.grade + " • " + student.classroom, style = Type.footnote, color = Brand.secondary)
                            }
                            if (student.id == selection) Icon(Icons.Rounded.Check, contentDescription = null, tint = Brand.solid)
                        }
                    }
                }
            }
            if (found.size > limit) {
                item {
                    GroupCaption(lang.t("يظهر أول $limit طالب. اكتب أكثر لتضييق البحث.", "Showing the first $limit. Type more to narrow down."))
                }
            }
        }
    }
}
