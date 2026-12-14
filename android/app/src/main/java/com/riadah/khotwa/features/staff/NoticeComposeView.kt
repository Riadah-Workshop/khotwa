package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffNoticeSent
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/** The writing half of «إشعار لأولياء الأمور»: pick the students, the kind, write, send. */
@Composable
fun NoticeComposeView(students: List<StaffStudent>, draft: NoticeDraft, onDraftChange: (NoticeDraft) -> Unit, store: NoticeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val arabic = lang.language.isArabic
    var confirming by remember { mutableStateOf(false) }

    val list = NoticeKinds.shown(students, grade = draft.grade, classroom = draft.classroom, query = draft.query)
    val reachable = NoticeKinds.reachable(students, picked = draft.picked)

    // The draft as it is now, also after a send that took a while (the person may have typed meanwhile).
    val latest by rememberUpdatedState(draft)
    val change by rememberUpdatedState(onDraftChange)

    /** Every change goes through here; a change of the chosen students hides the last result (`.onChange(of: draft.picked)`). */
    fun update(next: NoticeDraft) {
        if (next.picked != latest.picked) store.clearResult()
        change(next)
    }

    fun send() {
        val ready = draft
        scope.launch {
            val done = store.send(studentIDs = ready.ids, category = ready.category, priority = ready.priority, title = ready.title, body = ready.body)
            if (done) update(latest.edited { sentSomething() })
        }
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // MARK: Students
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                GroupCaption(lang.t("الطلاب", "Students") + " (" + draft.picked.size + ")")
                Column(Modifier.groupCard().padding(vertical = 6.dp)) {
                    OutlinedTextField(
                        value = draft.query,
                        onValueChange = { text -> update(draft.edited { query = text }) },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                        singleLine = true,
                        placeholder = { Text(lang.t("بحث بالاسم", "Search by name")) },
                    )
                    Row(Modifier.fillMaxWidth()) {
                        CaseMenuPicker(
                            label = lang.t("الصف", "Grade"),
                            options = listOf("" to lang.t("الكل", "All")) + NoticeKinds.grades(students).map { it to it },
                            selection = draft.grade,
                            onSelect = { value -> update(draft.edited { choose(grade = value) }) },
                            modifier = Modifier.weight(1f),
                        )
                        CaseMenuPicker(
                            label = lang.t("الفصل", "Class"),
                            options = listOf("" to lang.t("الكل", "All")) + NoticeKinds.classrooms(students, grade = draft.grade).map { it to it },
                            selection = draft.classroom,
                            onSelect = { value -> update(draft.edited { classroom = value }) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SoftButton(
                            text = lang.t("تحديد الظاهر (" + list.size + ")", "Select shown (" + list.size + ")"),
                            onClick = { update(draft.edited { pick(list) }) },
                            tone = Tone.TEAL,
                            enabled = list.isNotEmpty(),
                        )
                        SoftButton(
                            text = lang.t("إلغاء التحديد", "Clear"),
                            onClick = { update(draft.edited { clearPicked() }) },
                            tone = Tone.SLATE,
                            enabled = draft.picked.isNotEmpty(),
                        )
                    }
                }
            }
        }
        if (list.isEmpty()) {
            item { EmptyState(icon = Icons.Rounded.Group, title = lang.t("لا يوجد طلاب مطابقون", "No matching students")) }
        } else {
            items(list.take(NoticeKinds.shownMax), key = { "student-" + it.id }) { student ->
                NoticeStudentRow(student = student, on = draft.picked.contains(student.id), onToggle = { update(draft.edited { toggle(student.id) }) })
            }
            if (list.size > NoticeKinds.shownMax) {
                item { GroupCaption(lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search.")) }
            }
        }
        if (draft.tooMany) {
            item {
                NoticeWarning(
                    lang.t(
                        "الحد الأقصى " + NoticeKinds.studentsMax + " طالباً في المرة الواحدة",
                        "At most " + NoticeKinds.studentsMax + " students at a time",
                    ),
                    tone = Tone.RED,
                    block = true,
                )
            }
        } else if (draft.picked.size > reachable) {
            val missing = (draft.picked.size - reachable).toString()
            item {
                NoticeWarning(
                    lang.t(
                        "$missing من الطلاب المحددين ليس لهم رقم جوال صالح لولي الأمر، ولن يصلهم الإشعار.",
                        "$missing selected student(s) have no valid parent mobile number and will not get the notice.",
                    ),
                    tone = Tone.AMBER,
                    block = false,
                )
            }
        }

        // MARK: Kind
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                GroupCaption(lang.t("نوع الإشعار", "Kind of notice"))
                Column(Modifier.groupCard().padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (pair in NoticeKinds.categories.chunked(2)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (category in pair) {
                                val on = draft.category == category
                                val tone = NoticeKinds.tone(category)
                                Box(
                                    Modifier.weight(1f)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(if (on) tone.ink else tone.soft)
                                        .clickable { update(draft.edited { choose(category = category, arabic = arabic) }) }
                                        .padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        NoticeKinds.label(category, arabic),
                                        style = Type.footnote.copy(fontWeight = if (on) FontWeight.Bold else FontWeight.Normal),
                                        color = if (on) Color.White else tone.ink,
                                        textAlign = TextAlign.Center,
                                    )
                                }
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }

        // MARK: Text
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                GroupCaption(lang.t("نص الإشعار", "Message"))
                Column(Modifier.groupCard().padding(vertical = 6.dp)) {
                    Column(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) {
                        OutlinedTextField(
                            value = draft.title,
                            onValueChange = { text -> update(draft.edited { writeTitle(text) }) },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                            placeholder = { Text(lang.t("العنوان", "Title")) },
                        )
                        Text("${draft.title.length} / ${NoticeKinds.titleMax}", style = Type.caption2, color = Brand.secondary)
                    }
                    Column(Modifier.padding(horizontal = 4.dp)) {
                        CaseTextArea(value = draft.body, onValueChange = { text -> update(draft.edited { writeBody(text) }) }, minHeight = 140, limit = NoticeKinds.bodyMax)
                        Text("${draft.body.length} / ${NoticeKinds.bodyMax}", style = Type.caption2, color = Brand.secondary, modifier = Modifier.padding(horizontal = 8.dp))
                    }
                    RowDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Star, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(lang.t("إشعار مهم (يظهر بعلامة مميزة)", "Mark as important (shown with a flag)"), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
                        Switch(checked = draft.important, onCheckedChange = { flag -> update(draft.edited { important = flag }) })
                    }
                }
                GroupCaption(
                    lang.t(
                        "يصل لولي الأمر داخل التطبيق والموقع، ويفتحه ليرى التفاصيل كاملة.",
                        "The parent gets it inside the app and the website and opens it to read everything.",
                    ),
                )
            }
        }

        // MARK: Send
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                PrimaryButton(
                    text = if (store.sending) lang.t("جارٍ الإرسال…", "Sending…") else lang.t("إرسال الإشعار", "Send notice"),
                    onClick = { if (draft.picked.size > 1) confirming = true else send() },
                    enabled = draft.ready && !store.sending,
                    tone = Tone.TEAL,
                )
                if (store.sending) CircularProgressIndicator(color = Tone.TEAL.ink)
            }
        }

        // MARK: Result
        val result = store.result
        if (result != null) {
            item { NoticeResult(result) }
        }
    }

    if (confirming) {
        val count = reachable.toString()
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(lang.t("إرسال إلى " + count + " ولي أمر؟", "Send to " + count + " parent(s)?")) },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    send()
                }) { Text(lang.t("نعم، أرسل", "Yes, send"), color = Brand.solid) }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text(lang.t("رجوع", "Back")) } },
        )
    }
}

@Composable
private fun NoticeStudentRow(student: StaffStudent, on: Boolean, onToggle: () -> Unit) {
    val lang = LocalLang.current
    val reachableNumber = NoticeKinds.parentPhone(student.phone).isNotEmpty()
    Row(
        Modifier.groupCard().clickable(onClick = onToggle).padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (on) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
            contentDescription = null,
            tint = if (on) Tone.TEAL.ink else Brand.secondary,
            modifier = Modifier.size(24.dp),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(student.name, style = Type.subheadline, color = Brand.text)
            Text(student.grade + " / " + student.classroom, style = Type.caption, color = Brand.secondary)
            if (!reachableNumber) {
                Text(lang.t("بلا رقم صالح", "no valid number"), style = Type.captionBold, color = Tone.RED.ink)
            }
        }
    }
}

@Composable
private fun NoticeWarning(text: String, tone: Tone, block: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(if (block) Icons.Rounded.Block else Icons.Rounded.Warning, contentDescription = null, tint = tone.ink, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = Type.footnote, color = tone.ink)
    }
}

@Composable
private fun NoticeResult(result: StaffNoticeSent) {
    val lang = LocalLang.current
    val arabic = lang.language.isArabic
    val sent = result.sent > 0
    Column(Modifier.groupCard().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            val tone = if (sent) Tone.GREEN else Tone.AMBER
            Icon(if (sent) Icons.Rounded.CheckCircle else Icons.Rounded.Warning, contentDescription = null, tint = tone.ink, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(
                if (sent) {
                    lang.t("تم إرسال الإشعار إلى " + result.sent + " من أولياء الأمور", "Sent to " + result.sent + " parent(s)")
                } else {
                    lang.t("لم يُرسل أي إشعار", "Nothing was sent")
                },
                style = Type.subheadlineBold,
                color = tone.ink,
            )
        }
        if (result.withoutAccount > 0) {
            val n = result.withoutAccount.toString()
            var text = lang.t(
                "$n منهم ليس لديهم حساب في التطبيق بعد؛ سيرون الإشعار حين ينشئون حسابهم.",
                "$n of them have no app account yet; they will see it once they create one.",
            )
            text += lang.t(" يمكنك إبلاغهم بالرسالة الجماعية.", " You can also tell them with a group message.")
            Text(text, style = Type.footnote, color = Brand.secondary)
        }
        for (entry in result.skipped.take(20)) {
            val name = if ((entry.name ?: "").isEmpty()) entry.studentId else (entry.name ?: "")
            Text(name + ": " + NoticeKinds.skippedReason(entry.reason, arabic), style = Type.footnote, color = Tone.AMBER.ink)
        }
    }
}
