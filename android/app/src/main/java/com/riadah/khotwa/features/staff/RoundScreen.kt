package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.ChatBubbleOutline
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffRound
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/** Where the person asked to go while a draft has unsaved changes (the website asks «save, leave without saving, or stay»). */
private data class PendingMove(val date: String?, val grade: String?, val classroom: String?)

/** «جولة الحصر»: one class on one day. Everybody starts present; mark who is absent or late, add notes, then approve the whole class. */
@Composable
fun RoundScreen(store: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val model = remember { RoundModel().also { fresh -> store.data?.let { fresh.sync(it) } } }

    var reviewing by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf<PendingMove?>(null) }
    var openNotes by remember { mutableStateOf(setOf<String>()) }
    var resetting by remember { mutableStateOf(false) }

    // .onAppear and .onChange(of: store.dataVersion)
    LaunchedEffect(store.dataVersion) { store.data?.let { model.sync(it) } }

    val data = store.data
    if (data == null) {
        AttendanceBusyPage()
    } else {
        val roster = model.roster(data)
        val round = model.round(data)
        val counts = model.counts(roster)
        val changed = model.changedElsewhere(data)
        val outdated = model.isOutdated(data)
        val locked = store.saving || changed || outdated
        val shown = model.visible(roster)

        fun applyMove(move: PendingMove) {
            model.move(date = move.date, grade = move.grade, classroom = move.classroom, data = data)
        }

        fun request(move: PendingMove) {
            if (store.saving) return
            if (model.dirty) pending = move else applyMove(move)
        }

        Column(Modifier.fillMaxSize()) {
            SearchField(
                value = model.search,
                onChange = { model.search = it },
                placeholder = lang.t("البحث داخل الفصل…", "Search in the class…"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
            AttendanceList(Modifier.weight(1f)) {
                item("selection") {
                    SelectionSection(store, model, data, round, onRequest = { request(it) })
                }
                if (changed) {
                    item("changed") {
                        AttendanceSection {
                            Row(verticalAlignment = Alignment.Top) {
                                Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    lang.t("تغير الحصر لدى مستخدم آخر. أعد تحميله قبل التعديل.", "A colleague changed this round. Reload it before editing."),
                                    style = Type.footnote,
                                    color = Tone.RED.ink,
                                )
                            }
                            TextButton(onClick = { if (model.dirty) resetting = true else model.reload(data) }) {
                                Text(lang.t("إعادة تحميل", "Reload"), color = Brand.solid)
                            }
                        }
                    }
                }
                if (outdated) {
                    item("outdated") {
                        AttendanceSection {
                            Row(verticalAlignment = Alignment.Top) {
                                Icon(Icons.Rounded.Sync, contentDescription = null, tint = Tone.AMBER.ink, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    lang.t(
                                        "تغير توزيع الطلاب بين الفصول. حدّث قوائم الفصول لإظهار الطلاب في فصولهم الحالية مع الاحتفاظ برصدهم وملاحظاتهم.",
                                        "Students moved between classes. Update the class lists to show them in their current classes, keeping their marks and notes.",
                                    ),
                                    style = Type.footnote,
                                    color = Tone.AMBER.ink,
                                )
                            }
                            TextButton(
                                onClick = { scope.launch { store.syncRoster() } },
                                enabled = !(store.saving || model.dirty),
                            ) { Text(lang.t("تحديث قوائم الفصول", "Update class lists")) }
                            if (model.dirty) {
                                Text(lang.t("احفظ التعديلات أو أعد تحميل الحصر أولًا.", "Save or reload the round first."), style = Type.footnote, color = Brand.secondary)
                            }
                        }
                    }
                }
                item("summary") {
                    AttendanceSection {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            RoundFigure("${counts.total}", lang.t("طالب", "Students"), Tone.SLATE, Modifier.weight(1f))
                            RoundFigure("${counts.present}", lang.t("حاضر", "Present"), Tone.GREEN, Modifier.weight(1f))
                            RoundFigure("${counts.late}", lang.t("متأخر", "Late"), Tone.AMBER, Modifier.weight(1f))
                            RoundFigure("${counts.absent}", lang.t("غائب", "Absent"), Tone.RED, Modifier.weight(1f))
                        }
                        Text(
                            draftState(model, round, lang),
                            style = Type.footnote,
                            color = if (model.dirty) Tone.AMBER.ink else Brand.secondary,
                        )
                    }
                }
                item("students") {
                    AttendanceSection {
                        AttendanceSwitchRow(lang.t("عرض الغائبين فقط", "Show absent only"), model.absentsOnly, { model.absentsOnly = it })
                        TextButton(onClick = { model.allPresent(data) }, enabled = !(locked || roster.isEmpty())) {
                            Text(lang.t("الكل حاضر في المسودة", "Everybody present in the draft"))
                        }
                        if (roster.isEmpty()) {
                            EmptyState(
                                icon = Icons.Rounded.Groups,
                                title = lang.t("لا يوجد طلاب لهذا الفصل", "No students in this class"),
                                message = lang.t("اختر الصف والفصل أو أضف الطلاب من إدارة الطلاب.", "Choose the grade and class, or add students in student management."),
                            )
                        } else if (shown.isEmpty()) {
                            Text(lang.t("لا توجد بطاقات مطابقة للبحث.", "No students match the search."), style = Type.body, color = Brand.secondary)
                        }
                    }
                }
                items(shown, key = { "student-" + it.id }) { student ->
                    val showNotes = student.id in openNotes || model.notes(student.id).isNotEmpty()
                    StudentMarkRow(
                        student = student,
                        model = model,
                        locked = locked,
                        showNotes = showNotes,
                        onToggleNotes = {
                            openNotes = if (student.id in openNotes) openNotes - student.id else openNotes + student.id
                        },
                    )
                }
                item("save") {
                    val nothingToSave = round?.completed == 1 && !model.dirty
                    AttendanceSection(
                        plain = true,
                        footer = lang.t(
                            "الاعتماد يسجل الفصل كاملًا ويمنع تكرار رصد الطالب في اليوم نفسه.",
                            "Approving records the whole class and prevents marking a student twice in the same day.",
                        ),
                    ) {
                        if (store.saving) {
                            AttendanceSpinner()
                        } else {
                            PrimaryButton(
                                text = if (round != null) lang.t("حفظ تعديل الحصر", "Save changes to the round") else lang.t("اعتماد الحصر", "Approve the round"),
                                onClick = { reviewing = true },
                                enabled = !(locked || roster.isEmpty() || nothingToSave),
                            )
                        }
                    }
                }
            }
        }

        val move = pending
        if (move != null) {
            AlertDialog(
                onDismissRequest = { pending = null },
                title = { Text(lang.t("لديك حصر لم يُحفظ", "You have an unsaved round")) },
                text = { Text(lang.t("الفصل الحالي: ", "Current class: ") + model.grade + " / " + model.classroom + " • " + model.date) },
                confirmButton = {
                    Column(horizontalAlignment = Alignment.End) {
                        TextButton(onClick = {
                            pending = null
                            scope.launch { if (saveRoundDraft(store, model, data)) applyMove(move) }
                        }) { Text(lang.t("اعتماد الحصر والانتقال", "Approve and move on"), color = Brand.solid) }
                        TextButton(onClick = {
                            pending = null
                            applyMove(move)
                        }) { Text(lang.t("انتقال دون حفظ", "Move without saving"), color = Tone.RED.ink) }
                        TextButton(onClick = { pending = null }) { Text(lang.t("البقاء في الفصل", "Stay in the class"), color = Brand.solid) }
                    }
                },
            )
        }
        if (reviewing) {
            ConfirmDialog(
                title = lang.t("مراجعة الحصر قبل الاعتماد", "Review the round before approving"),
                confirmLabel = lang.t("تأكيد اعتماد الحصر", "Confirm and approve"),
                message = reviewText(model, counts, lang),
                onConfirm = { scope.launch { saveRoundDraft(store, model, data) } },
                onDismiss = { reviewing = false },
            )
        }
        if (resetting) {
            ConfirmDialog(
                title = lang.t("إعادة تحميل الحصر", "Reload the round"),
                confirmLabel = lang.t("إعادة تحميل", "Reload"),
                message = lang.t("سيتم استبدال التغييرات غير المحفوظة بالرصد المحفوظ لدى المدرسة.", "Unsaved changes will be replaced by what the school has saved."),
                onConfirm = { model.reload(data) },
                onDismiss = { resetting = false },
            )
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

/** Saves the draft; on success the draft is reloaded from what the server now holds. */
private suspend fun saveRoundDraft(store: StaffStore, model: RoundModel, data: StaffData): Boolean {
    val body = model.payload(data)
    val saved = store.saveRound(body)
    val fresh = store.data
    if (saved && fresh != null) model.reload(fresh)
    return saved
}

private fun reviewText(model: RoundModel, counts: AttendanceLogic.Counts, lang: LanguageStore): String {
    val head = model.grade + " / " + model.classroom + " • " + model.date
    val present = lang.t("حاضر: ", "Present: ") + counts.present
    val absent = lang.t("غائب: ", "Absent: ") + counts.absent
    val late = lang.t("من الحاضرين متأخرون: ", "of whom late: ") + counts.late
    val note = lang.t("سيُحفظ رصد جميع طلاب هذا الفصل.", "Every student of this class will be saved.")
    return head + "\n" + present + " • " + late + " • " + absent + "\n" + note
}

private fun draftState(model: RoundModel, round: StaffRound?, lang: LanguageStore): String {
    if (model.dirty) return lang.t("تغييرات غير محفوظة", "Unsaved changes")
    if (round != null) return lang.t("عرض الرصد المحفوظ", "Showing the saved round")
    return lang.t("مسودة قبل الاعتماد", "Draft before approval")
}

private fun approvalLine(round: StaffRound, at: String, lang: LanguageStore): String {
    val by = round.actor ?: ""
    val time = DateText.stamp(at, lang.language)
    var line = lang.t("آخر اعتماد: ", "Last approved: ") + time
    if (by.isNotEmpty()) line += " • $by"
    line += lang.t(" • النسخة ", " • version ")
    line += round.revision.toString()
    return line
}

// MARK: Choosing the class

@Composable
private fun SelectionSection(store: StaffStore, model: RoundModel, data: StaffData, round: StaffRound?, onRequest: (PendingMove) -> Unit) {
    val lang = LocalLang.current
    val grades = AttendanceLogic.grades(data)
    val classes = AttendanceLogic.classrooms(data, model.grade, model.date)
    AttendanceSection(
        footer = lang.t(
            "اضغط حالة الطالب الغائب لتحديده، واترك بقية الطلاب حاضرين. إذا حضر الطالب بعد رصد غيابه اختر «متأخر». لا يُحفظ الرصد حتى اعتماد الحصر أو حفظ تعديله.",
            "Mark only the students who are absent and leave everybody else present. If a student comes after being marked absent, choose «Late». Nothing is saved until the round is approved.",
        ),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(lang.t("جولة حصر الحضور والغياب", "Attendance round"), style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
            RoundStatusPill(round, lang)
        }
        AttendanceDayRow(
            label = lang.t("التاريخ — توقيت الرياض", "Date (Riyadh)"),
            day = model.date,
            onPick = { day -> if (day != model.date) onRequest(PendingMove(date = day, grade = null, classroom = null)) },
            enabled = !store.saving,
        )
        AttendanceMenuRow(
            label = lang.t("الصف", "Grade"),
            value = model.grade,
            options = grades.map { it to it },
            onSelect = { new -> if (new != model.grade) onRequest(PendingMove(date = null, grade = new, classroom = null)) },
            enabled = !store.saving,
        )
        AttendanceMenuRow(
            label = lang.t("الفصل", "Class"),
            value = model.classroom,
            options = classes.map { it to it },
            onSelect = { new -> if (new != model.classroom) onRequest(PendingMove(date = null, grade = null, classroom = new)) },
            enabled = !store.saving,
        )
        val at = round?.savedAt
        if (round != null && !at.isNullOrEmpty()) {
            Text(approvalLine(round, at, lang), style = Type.footnote, color = Brand.secondary)
        }
    }
}

@Composable
private fun RoundStatusPill(round: StaffRound?, lang: LanguageStore) {
    if (round != null) {
        if (round.completed == 1) {
            Pill(text = lang.t("الحصر معتمد", "Round approved"), tone = Tone.GREEN)
        } else {
            Pill(text = lang.t("حصر جزئي بالباركود", "Partial (barcode)"), tone = Tone.AMBER)
        }
    } else {
        Pill(text = lang.t("لم يعتمد الحصر بعد", "Not approved yet"), tone = Tone.SLATE)
    }
}

// MARK: Students

@Composable
private fun RoundFigure(value: String, label: String, tone: Tone, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.clip(RoundedCornerShape(12.dp)).background(tone.soft).padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(value, style = Type.title3.copy(fontWeight = FontWeight.Bold), color = tone.ink)
        Text(label, style = Type.caption, color = Brand.secondary, maxLines = 1)
    }
}

private fun statusTone(status: String): Tone = when (status) {
    "absent" -> Tone.RED
    "late" -> Tone.AMBER
    else -> Tone.GREEN
}

@Composable
private fun StudentMarkRow(student: RosterEntry, model: RoundModel, locked: Boolean, showNotes: Boolean, onToggleNotes: () -> Unit) {
    val lang = LocalLang.current
    val status = model.status(student.id)
    val tone = statusTone(status)
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Brand.radius)).background(Brand.card).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(tone.soft), contentAlignment = Alignment.Center) {
                Text(student.name.take(1), style = Type.subheadlineBold.copy(fontWeight = FontWeight.Bold), color = tone.ink)
            }
            Spacer(Modifier.width(10.dp))
            Text(student.name, style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
            Box(Modifier.size(36.dp).clip(CircleShape).clickable(onClick = onToggleNotes), contentAlignment = Alignment.Center) {
                Icon(
                    if (showNotes) Icons.Rounded.ChatBubble else Icons.Rounded.ChatBubbleOutline,
                    contentDescription = lang.t("ملاحظة الرصد", "Note"),
                    tint = Brand.secondary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
        Segmented(
            options = listOf(
                "present" to lang.t("حاضر", "Present"),
                "late" to lang.t("متأخر", "Late"),
                "absent" to lang.t("غائب", "Absent"),
            ),
            selection = status,
            onSelect = { if (!locked) model.mark(student.id, it) },
            modifier = Modifier.alpha(if (locked) 0.5f else 1f),
        )
        if (showNotes) {
            OutlinedTextField(
                value = model.notes(student.id),
                onValueChange = { model.setNotes(student.id, it) },
                enabled = !locked,
                placeholder = { Text(lang.t("ملاحظة اختيارية…", "Optional note…"), style = Type.footnote) },
                textStyle = Type.footnote,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}
