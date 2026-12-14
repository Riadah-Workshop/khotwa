package com.riadah.khotwa.features.staff

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/** «رسالة جماعية»: choose students, copy their parents' numbers (siblings once) and a shared text, and send from any messaging app. */
@Composable
fun GroupMessageScreen(staff: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) { if (staff.data == null) staff.load() }

    PageFrame(title = lang.t("رسالة جماعية", "Group message")) {
        val students = staff.data?.students
        val failure = staff.loadError
        when {
            students != null -> GroupMessageForm(students)
            failure != null -> LoadFailure(message = failure, retry = { scope.launch { staff.load() } })
            else -> Loading()
        }
    }
}

@Composable
private fun GroupMessageForm(students: List<StaffStudent>) {
    val lang = LocalLang.current
    val context = LocalContext.current
    var picked by remember { mutableStateOf(setOf<String>()) }
    var grade by remember { mutableStateOf("") }
    var classroom by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var onlyPicked by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var format by remember { mutableStateOf("local") }
    var separator by remember { mutableStateOf("\n") }
    var notice by remember { mutableStateOf("") }
    var showExcluded by remember { mutableStateOf(false) }

    // `.onChange(of: picked)`: a new choice hides the «copied» line.
    fun setPicked(value: Set<String>) {
        if (value != picked) notice = ""
        picked = value
    }

    fun copy(text: String, done: String) {
        if (text.trim().isEmpty()) return
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        clipboard.setPrimaryClip(ClipData.newPlainText("Khotwa", text))
        notice = done
    }

    val result = GroupMessage.recipients(students, picked = picked)
    val numbers = GroupMessage.numbers(result.recipients, format = format, separator = separator)
    val list = GroupMessage.visible(students, grade = grade, classroom = classroom, query = query, onlyPicked = onlyPicked, picked = picked)

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // MARK: Intro
        item {
            Column {
                Text(
                    lang.t(
                        "حدد الطلاب، ثم انسخ أرقام أولياء أمورهم ونص الرسالة لاستخدامهما في تطبيق الرسائل الذي تختاره.",
                        "Select students, then copy their parents’ numbers and the message text for your chosen messaging app.",
                    ),
                    style = Type.subheadline,
                    color = Brand.text,
                    modifier = Modifier.groupCard().padding(16.dp),
                )
                GroupCaption(
                    lang.t(
                        "تُستخدم أرقام أولياء الأمور الأساسية المسجلة في دليل الطلاب، ويظهر الرقم المشترك للإخوة مرة واحدة فقط.",
                        "Uses the primary parent numbers in the student directory. A number shared by siblings appears only once.",
                    ),
                )
            }
        }

        // MARK: Choose students
        item {
            Column {
                GroupCaption(lang.t("اختيار الطلاب", "Select students"))
                Column(Modifier.groupCard().padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                        singleLine = true,
                        placeholder = { Text(lang.t("البحث باسم الطالب…", "Search by student name…")) },
                    )
                    Row(Modifier.fillMaxWidth()) {
                        CaseMenuPicker(
                            label = lang.t("الصف", "Grade"),
                            options = listOf("" to lang.t("كل الصفوف", "All grades")) + NoticeKinds.grades(students).map { it to it },
                            selection = grade,
                            onSelect = { value ->
                                grade = value
                                classroom = ""
                            },
                            modifier = Modifier.weight(1f),
                        )
                        CaseMenuPicker(
                            label = lang.t("الفصل", "Class"),
                            options = listOf("" to lang.t("كل الفصول", "All classes")) + NoticeKinds.classrooms(students, grade = grade).map { it to it },
                            selection = classroom,
                            onSelect = { classroom = it },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SoftButton(
                            text = lang.t("تحديد الطلاب الظاهرين", "Select visible students"),
                            onClick = { setPicked(picked + list.map { it.id }) },
                            tone = Tone.TEAL,
                            enabled = list.isNotEmpty(),
                        )
                        SoftButton(
                            text = lang.t("إلغاء التحديد", "Clear selection"),
                            onClick = { setPicked(emptySet()) },
                            tone = Tone.SLATE,
                            enabled = picked.isNotEmpty(),
                        )
                    }
                    Row(
                        Modifier.fillMaxWidth().clickable { onlyPicked = !onlyPicked }.padding(horizontal = 16.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(lang.t("عرض المحددين فقط", "Show selected only"), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
                        Switch(
                            checked = onlyPicked,
                            onCheckedChange = { onlyPicked = it },
                            colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid),
                        )
                    }
                    val counts = lang.t("الطلاب المحددون", "Selected students") + ": " + result.selected.size + " • " +
                        lang.t("الظاهرون", "Visible students") + ": " + list.size
                    Text(counts, style = Type.footnoteBold, color = Brand.secondary, modifier = Modifier.padding(horizontal = 16.dp))
                    if (list.isEmpty()) {
                        EmptyState(icon = Icons.Rounded.Group, title = lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
                    }
                }
            }
        }
        items(list.take(NoticeKinds.shownMax), key = { it.id }) { student ->
            val on = picked.contains(student.id)
            GroupStudentRow(student = student, on = on, onToggle = { setPicked(if (on) picked - student.id else picked + student.id) })
        }
        if (list.size > NoticeKinds.shownMax) {
            item {
                Text(
                    lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search."),
                    style = Type.footnote,
                    color = Brand.secondary,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        // MARK: Numbers
        item {
            Column {
                GroupCaption(lang.t("الأرقام الجاهزة للنسخ", "Numbers ready to copy"))
                Column(Modifier.groupCard().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    val review = result.missing.size + result.invalid.size
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        SummaryLine(lang.t("أرقام دون تكرار", "Unique numbers"), result.recipients.size)
                        SummaryLine(lang.t("أرقام مشتركة أزيل تكرارها", "Shared number duplicates removed"), result.duplicates)
                        SummaryLine(lang.t("أرقام تحتاج مراجعة", "Numbers needing review"), review)
                    }
                    val excluded = result.missing + result.invalid
                    if (excluded.isNotEmpty()) {
                        Row(
                            Modifier.fillMaxWidth().clickable { showExcluded = !showExcluded }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                lang.t("طلاب لم تدرج أرقامهم في القائمة", "Students whose numbers were excluded"),
                                style = Type.subheadline,
                                color = Brand.solid,
                                modifier = Modifier.weight(1f),
                            )
                            Icon(if (showExcluded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, contentDescription = null, tint = Brand.solid)
                        }
                        if (showExcluded) {
                            for (student in excluded) {
                                val reason = if ((student.phone ?: "").isEmpty()) {
                                    lang.t("رقم غير مسجل", "No number recorded")
                                } else {
                                    lang.t("رقم يحتاج مراجعة", "Number needs review")
                                }
                                val text = student.name + " — " + student.grade + " / " + student.classroom + " — " + reason
                                Text(text, style = Type.footnote, color = Brand.text)
                            }
                        }
                    }
                    RowDivider(start = 0.dp)
                    CaseMenuPicker(
                        label = lang.t("صيغة الأرقام", "Number format"),
                        options = listOf(
                            "local" to lang.t("محلي للأرقام السعودية (05…)", "Local Saudi format (05…)"),
                            "international" to lang.t("دولي مع رمز الدولة (+966…)", "International with country code (+966…)"),
                        ),
                        selection = format,
                        onSelect = { value ->
                            if (value != format) notice = ""
                            format = value
                        },
                    )
                    CaseMenuPicker(
                        label = lang.t("الفاصل بين الأرقام", "Number separator"),
                        options = listOf(
                            "\n" to lang.t("كل رقم في سطر", "One number per line"),
                            ", " to lang.t("فاصلة بين الأرقام", "Comma separated"),
                            "; " to lang.t("فاصلة منقوطة بين الأرقام", "Semicolon separated"),
                        ),
                        selection = separator,
                        onSelect = { value ->
                            if (value != separator) notice = ""
                            separator = value
                        },
                    )
                    val label = lang.t("قائمة الأرقام", "Number list")
                    SelectionContainer {
                        Text(
                            if (numbers.isEmpty()) " " else numbers,
                            style = Type.callout.copy(textDirection = TextDirection.Ltr),
                            color = Brand.text,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 90.dp).semantics { contentDescription = label },
                        )
                    }
                    PrimaryButton(
                        text = lang.t("نسخ جميع الأرقام", "Copy all numbers"),
                        onClick = { copy(numbers, done = lang.t("تم نسخ أرقام أولياء الأمور", "Parent numbers copied")) },
                        enabled = numbers.isNotEmpty(),
                        tone = Tone.TEAL,
                    )
                }
            }
        }

        // MARK: Message
        item {
            Column {
                GroupCaption(lang.t("نص الرسالة الموحدة", "Shared message text"))
                Column(Modifier.groupCard().padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    val label = lang.t("نص الرسالة الموحدة", "Shared message text")
                    OutlinedTextField(
                        value = message,
                        onValueChange = { value ->
                            message = value.take(GroupMessage.messageMax)
                            notice = ""
                        },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 150.dp).padding(horizontal = 12.dp).semantics { contentDescription = label },
                    )
                    Text(
                        message.length.toString() + " / " + GroupMessage.messageMax,
                        style = Type.caption2,
                        color = Brand.secondary,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                    SoftButton(
                        text = lang.t("نسخ نص الرسالة", "Copy message text"),
                        onClick = { copy(message, done = lang.t("تم نسخ نص الرسالة", "Message text copied")) },
                        modifier = Modifier.padding(horizontal = 12.dp),
                        tone = Tone.TEAL,
                        enabled = message.trim().isNotEmpty(),
                    )
                    if (notice.isNotEmpty()) {
                        Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(notice, style = Type.subheadline, color = Tone.GREEN.ink)
                        }
                    }
                }
                GroupCaption(
                    lang.t(
                        "النسخ يجهز القائمة والنص فقط؛ أرسل من تطبيق الرسائل الذي تختاره. لا يسجل خطوة إرسالًا عند النسخ.",
                        "Copying prepares the list and text. Send from your chosen messaging app. Khotwa does not record a send when you copy.",
                    ),
                )
            }
        }
    }
}

@Composable
private fun SummaryLine(title: String, value: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
        Text(value.toString(), style = Type.subheadlineBold, color = Brand.text)
    }
}

@Composable
private fun GroupStudentRow(student: StaffStudent, on: Boolean, onToggle: () -> Unit) {
    val lang = LocalLang.current
    Row(
        Modifier.groupCard().clickable(onClick = onToggle).semantics { selected = on }.padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (on) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
            contentDescription = null,
            tint = if (on) Tone.TEAL.ink else Brand.secondary,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(student.name, style = Type.subheadline, color = Brand.text)
            Text(student.grade + " / " + student.classroom, style = Type.caption, color = Brand.secondary)
            val number = student.phone ?: ""
            val valid = GroupMessage.phone(number).isNotEmpty()
            val ltr = Type.caption.copy(textDirection = TextDirection.Ltr)
            when {
                number.isEmpty() -> Text(lang.t("رقم غير مسجل", "No number recorded"), style = Type.caption, color = Tone.RED.ink)
                valid -> Text(number, style = ltr, color = Brand.secondary)
                else -> Text(number + " — " + lang.t("يحتاج مراجعة", "Needs review"), style = ltr, color = Tone.RED.ink)
            }
        }
    }
}
