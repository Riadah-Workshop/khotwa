package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/**
 * «إضافة طالب» / «تعديل بيانات الطالب»: name, grade, class, guardian, the guardian's number and notes. Shown in a FullSheet; the caller
 * keeps it open while `store.saving` (interactiveDismissDisabled on iOS).
 */
@Composable
fun StudentFormSheet(store: StaffStore, start: StudentDraft) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf(start) }
    var problem by remember { mutableStateOf<String?>(null) }

    val title = if (draft.id == null) lang.t("إضافة طالب", "Add student") else lang.t("تعديل بيانات الطالب", "Edit student details")

    fun save() {
        val found = StudentDirectory.problem(draft, arabic = lang.language.isArabic)
        problem = found
        if (found != null) return
        val sending = draft
        scope.launch {
            if (store.saveStudent(sending)) close?.invoke()
        }
    }

    ScreenScaffold(
        title = title,
        spacing = 14,
        actions = {
            TextButton(onClick = { save() }, enabled = !store.saving) {
                Text(if (store.saving) lang.t("جارٍ الحفظ…", "Saving…") else lang.t("حفظ الطالب", "Save student"), color = Brand.solid)
            }
        },
    ) {
        AttendanceSection {
            OutlinedTextField(
                value = draft.name,
                onValueChange = { draft = draft.copy(name = it) },
                label = { Text(lang.t("اسم الطالب *", "Student name *")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = draft.grade,
                onValueChange = { draft = draft.copy(grade = it) },
                label = { Text(lang.t("الصف *", "Grade *")) },
                placeholder = { Text(lang.t("مثال: السادس", "Example: Grade 6")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = draft.classroom,
                onValueChange = { draft = draft.copy(classroom = it) },
                label = { Text(lang.t("الفصل *", "Class *")) },
                placeholder = { Text(lang.t("مثال: أ", "Example: A")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        AttendanceSection(header = lang.t("رقم ولي الأمر", "Parent phone number")) {
            OutlinedTextField(
                value = draft.guardian,
                onValueChange = { draft = draft.copy(guardian = it) },
                label = { Text(lang.t("اسم ولي الأمر", "Parent / Guardian name")) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                OutlinedTextField(
                    value = draft.phone,
                    onValueChange = { draft = draft.copy(phone = it) },
                    placeholder = { Text("05xxxxxxxx") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        AttendanceSection {
            OutlinedTextField(
                value = draft.notes,
                onValueChange = { draft = draft.copy(notes = it.take(StudentDirectory.notesMax)) },
                label = { Text(lang.t("ملاحظات", "Notes")) },
                minLines = 3,
                maxLines = 8,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        val text = problem
        if (text != null) {
            AttendanceSection {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(text, style = Type.footnote, color = Tone.RED.ink)
                }
            }
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}
