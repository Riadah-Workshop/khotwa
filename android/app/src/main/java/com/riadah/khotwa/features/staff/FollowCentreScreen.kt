package com.riadah.khotwa.features.staff

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffAbsenceEvent
import com.riadah.khotwa.core.StaffAbsenceFollow
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Which follow-ups are listed (FollowCentreScreen.Filter on iOS); `raw` is the server's status. */
enum class FollowFilter(val raw: String) { OPEN("open"), DONE("done"), ALL("all") }

/** «مركز متابعة الغياب»: students with three school days in a row or ten absences, their follow-up, and the parent's message. */
@Composable
fun FollowCentreScreen(store: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val navigator = LocalNavigator.current
    val recorder = LocalStaffRecorder.current
    var filter by remember { mutableStateOf(FollowFilter.OPEN) }
    var query by remember { mutableStateOf("") }
    var edit by remember { mutableStateOf<FollowEdit?>(null) }
    var preview by remember { mutableStateOf<FollowRef?>(null) }
    var numberProblem by remember { mutableStateOf<String?>(null) }

    fun openEdit(studentID: String, contact: String?) {
        val follow = store.absenceFollow(of = studentID) ?: return
        edit = FollowEdit(studentID = studentID, status = follow.status, contact = contact ?: follow.contactStatus, notes = follow.notes)
    }

    fun prepare(follow: StaffAbsenceFollow, phone: String) {
        if (store.saving || follow.contactStatus == "sent") return
        if (RepeatedAbsence.phone(phone).isEmpty()) {
            numberProblem = follow.studentId
            return
        }
        numberProblem = null
        preview = FollowRef(id = follow.studentId)
    }

    val data = store.data
    if (data == null) {
        AttendanceBusyPage()
    } else {
        val eligible = RepeatedAbsence.eligibleIDs(data)
        val shown = followRows(store, data, eligible, filter, query)
        val openCount = (data.absenceFollowups ?: emptyList()).count { it.status == "open" && it.studentId in eligible }
        Column(Modifier.fillMaxSize()) {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("البحث عن طالب…", "Search for a student…"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
            AttendanceList(Modifier.weight(1f)) {
                item("head") {
                    AttendanceSection(
                        footer = lang.t(
                            "تفتح متابعة عند ٣ أيام دراسية متتالية أو ١٠ أيام غياب متراكمة. تُحفظ المتابعات السابقة وملاحظاتها في كل المتابعات، ويُؤكد إرسال واتساب يدويًا.",
                            "Follow-up opens at 3 consecutive school days or 10 cumulative absence days. Previous follow-ups and notes remain in All follow-ups. WhatsApp sending is confirmed manually.",
                        ),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(lang.t("مركز متابعة الغياب", "Absence follow-up center"), style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
                            Pill(text = openCount.toString() + lang.t(" متابعة مفتوحة", " open follow-ups"), tone = Tone.AMBER)
                        }
                        AttendanceMenuRow(
                            label = lang.t("حالة المتابعة", "Follow-up status"),
                            value = filter.raw,
                            options = FollowFilter.entries.map { it.raw to followFilterLabel(it, lang) },
                            onSelect = { raw -> filter = FollowFilter.entries.firstOrNull { it.raw == raw } ?: FollowFilter.OPEN },
                        )
                    }
                }
                if (shown.isEmpty()) {
                    item("empty") {
                        AttendanceSection {
                            EmptyState(
                                icon = Icons.Rounded.Verified,
                                title = lang.t(
                                    "لا توجد حالات متابعة مطابقة لمعيار ٣ أيام متتالية أو ١٠ أيام متراكمة.",
                                    "No follow-ups match 3 consecutive or 10 cumulative absence days.",
                                ),
                            )
                        }
                    }
                }
                items(shown, key = { it.studentId }) { follow ->
                    val student = store.student(follow.studentId)
                    FollowCard(
                        store = store,
                        follow = follow,
                        student = student,
                        history = RepeatedAbsence.history(data.absenceEvents ?: emptyList(), follow.studentId),
                        numberProblem = numberProblem == follow.studentId,
                        onOpenStudent = { navigator?.push { StudentDetailView(store = store, studentID = follow.studentId, recorder = recorder) } },
                        onEdit = { openEdit(follow.studentId, null) },
                        onPrepare = { prepare(follow, student?.phone ?: "") },
                    )
                }
            }
        }
    }

    val editing = edit
    if (editing != null) {
        FullSheet(onDismiss = { edit = null }) {
            FollowEditSheet(store = store, draft = editing)
        }
    }

    val showing = preview
    if (showing != null) {
        FullSheet(onDismiss = { preview = null }) {
            FollowWhatsAppSheet(store = store, studentID = showing.id, onUpdate = { contact ->
                // The message sheet closes first; the update form opens once it is gone (as on iOS).
                preview = null
                scope.launch {
                    delay(500)
                    openEdit(showing.id, contact)
                }
            })
        }
    }

    if (edit == null && preview == null) {
        ErrorAlert(
            message = store.actionError,
            onDismiss = { store.actionError = null },
            title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
        )
    }
}

// MARK: The list

private fun followRows(store: StaffStore, data: StaffData, eligible: Set<String>, filter: FollowFilter, query: String): List<StaffAbsenceFollow> {
    val words = query.trim()
    val found = ArrayList<StaffAbsenceFollow>()
    for (follow in data.absenceFollowups ?: emptyList()) {
        if (filter != FollowFilter.ALL && follow.status != filter.raw) continue
        if (filter == FollowFilter.OPEN && follow.studentId !in eligible) continue
        val name = store.student(follow.studentId)?.name ?: ""
        if (words.isNotEmpty() && !name.contains(words)) continue
        found.add(follow)
    }
    return found.sortedByDescending { it.lastAbsent }
}

private fun followFilterLabel(value: FollowFilter, lang: LanguageStore): String = when (value) {
    FollowFilter.OPEN -> lang.t("المتابعات المفتوحة", "Open follow-ups")
    FollowFilter.DONE -> lang.t("المتابعات المغلقة", "Closed follow-ups")
    FollowFilter.ALL -> lang.t("كل المتابعات", "All follow-ups")
}

private fun contactLabel(status: String, lang: LanguageStore): String = when (status) {
    "sent" -> lang.t("إرسال أكده المستخدم", "Sending confirmed by user")
    "opened" -> lang.t("تم فتح واتساب", "WhatsApp opened")
    else -> lang.t("لم يسجل تواصل", "No contact recorded")
}

@Composable
private fun FollowCard(
    store: StaffStore,
    follow: StaffAbsenceFollow,
    student: StaffStudent?,
    history: List<StaffAbsenceEvent>,
    numberProblem: Boolean,
    onOpenStudent: () -> Unit,
    onEdit: () -> Unit,
    onPrepare: () -> Unit,
) {
    val lang = LocalLang.current
    var expanded by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Brand.radius)).background(Brand.card).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Header: the student (opens the student) and the state.
        val isOpen = follow.status == "open"
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                student?.name ?: "",
                style = Type.subheadlineBold,
                color = Brand.solid,
                modifier = Modifier.weight(1f).clickable(onClick = onOpenStudent),
            )
            Pill(
                text = if (isOpen) lang.t("قيد المتابعة", "Open follow-up") else lang.t("مغلقة", "Closed"),
                tone = if (isOpen) Tone.AMBER else Tone.GREEN,
            )
        }

        // Facts.
        var line = (student?.grade ?: "") + " / " + (student?.classroom ?: "")
        line += lang.t(" • إجمالي الغياب: ", " • Total absences: ")
        line += follow.totalCount.toString()
        line += lang.t(" • آخر غياب: ", " • Last absence: ")
        line += follow.lastAbsent
        Text(line, style = Type.footnote, color = Brand.secondary)
        Text(lang.t("التواصل: ", "Contact: ") + contactLabel(follow.contactStatus, lang), style = Type.footnote, color = Brand.text)
        if (follow.notes.isNotEmpty()) Text(follow.notes, style = Type.subheadline, color = Brand.text)

        // Buttons.
        val phone = student?.phone ?: ""
        val canPrepare = phone.isNotEmpty() && follow.contactStatus != "sent"
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (follow.status != "done") {
                SoftButton(text = lang.t("تحديث المتابعة", "Update follow-up"), onClick = onEdit, tone = Tone.GREEN, enabled = !store.saving)
            } else {
                Pill(text = lang.t("تمت المتابعة", "Follow-up completed"), tone = Tone.GREEN)
            }
            if (canPrepare) {
                SoftButton(text = lang.t("تجهيز واتساب", "Prepare WhatsApp message"), onClick = onPrepare, tone = Tone.BLUE, enabled = !store.saving)
            }
        }
        if (numberProblem) {
            Text(
                lang.t("رقم ولي الأمر غير صالح لواتساب. راجعه في ملف الطالب.", "The parent phone number is not valid for WhatsApp. Review it in the student profile."),
                style = Type.footnote,
                color = Tone.RED.ink,
            )
        }

        // The history (DisclosureGroup).
        if (history.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().clickable { expanded = !expanded }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(lang.t("سجل الإجراءات", "Action history"), style = Type.footnote, color = Brand.solid, modifier = Modifier.weight(1f))
                Icon(if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(18.dp))
            }
            if (expanded) {
                for (event in history) {
                    Column(Modifier.padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(event.notes, style = Type.footnote, color = Brand.text)
                        Text((event.actor ?: "") + " • " + DateText.stamp(event.createdAt ?: "", lang.language), style = Type.caption, color = Brand.secondary)
                    }
                }
            }
        }
    }
}

data class FollowRef(val id: String)

/** What the person is changing in a follow-up. */
data class FollowEdit(
    val studentID: String,
    val status: String,
    val contact: String,
    val notes: String,
) {
    val id: String get() = studentID
}

/** «تحديث متابعة الغياب»: the status, the contact state and the notes that say what was done (required). Shown in a FullSheet. */
@Composable
fun FollowEditSheet(store: StaffStore, draft: FollowEdit) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var value by remember { mutableStateOf(draft) }
    val canSave = value.notes.trim().isNotEmpty() && !store.saving

    DisposableEffect(Unit) { onDispose { store.actionError = null } }

    ScreenScaffold(title = lang.t("تحديث متابعة الغياب", "Update absence follow-up"), spacing = 14) {
        AttendanceSection {
            AttendanceMenuRow(
                label = lang.t("حالة المتابعة", "Follow-up status"),
                value = value.status,
                options = listOf(
                    "open" to lang.t("قيد المتابعة", "Open follow-up"),
                    "done" to lang.t("إغلاق المتابعة", "Close follow-up"),
                ),
                onSelect = { value = value.copy(status = it) },
            )
            AttendanceMenuRow(
                label = lang.t("حالة التواصل", "Contact status"),
                value = value.contact,
                options = listOf(
                    "none" to lang.t("لم يسجل تواصل", "No contact recorded"),
                    "opened" to lang.t("تم فتح واتساب", "WhatsApp opened"),
                    "sent" to lang.t("أؤكد أنني أرسلت الرسالة يدويًا", "Confirm message sent manually"),
                ),
                onSelect = { value = value.copy(contact = it) },
            )
        }
        AttendanceSection(
            header = lang.t("الإجراء والملاحظات *", "Action and notes *"),
            footer = lang.t("وثّق نتيجة التواصل أو إجراء المتابعة…", "Record the contact outcome or follow-up action…"),
        ) {
            OutlinedTextField(
                value = value.notes,
                onValueChange = { value = value.copy(notes = it.take(3000)) },
                modifier = Modifier.fillMaxWidth().heightIn(min = 120.dp),
                textStyle = Type.body,
            )
        }
        AttendanceSection(plain = true) {
            if (store.saving) {
                AttendanceSpinner()
            } else {
                PrimaryButton(
                    text = lang.t("حفظ المتابعة", "Save follow-up"),
                    onClick = {
                        val kind = if (value.contact == "sent") "sent" else "update"
                        val sending = value
                        scope.launch {
                            val saved = store.absenceFollow(sending.studentID, sending.status, sending.contact, sending.notes, kind)
                            if (saved) close?.invoke()
                        }
                    },
                    enabled = canSave,
                )
            }
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

/**
 * «رسالة متابعة الغياب المتكرر»: the website's message (read only), WhatsApp opened with it (recorded once), copy, and on to the update.
 * Shown in a FullSheet.
 */
@Composable
fun FollowWhatsAppSheet(store: StaffStore, studentID: String, onUpdate: (String) -> Unit) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var logged by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }

    DisposableEffect(Unit) { onDispose { store.actionError = null } }

    val student = store.student(studentID)
    val follow = store.absenceFollow(of = studentID)
    val number = RepeatedAbsence.phone(student?.phone ?: "")
    val message = if (follow == null) {
        ""
    } else {
        val school = if (store.schoolName.trim().isEmpty()) AttendanceLogic.fallbackSchool else store.schoolName
        RepeatedAbsence.message(student?.name ?: "", follow.totalCount, follow.lastAbsent, school)
    }

    ScreenScaffold(title = lang.t("رسالة متابعة الغياب المتكرر", "Repeated absence follow-up message"), spacing = 14) {
        AttendanceSection {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(student?.name ?: "", style = Type.headline, color = Brand.text)
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Text("+$number", style = Type.footnote, color = Brand.secondary)
                }
            }
        }
        AttendanceSection(
            header = lang.t("نص الرسالة", "Message text"),
            footer = lang.t(
                "اضغط فتح واتساب، ثم أرسل الرسالة من واتساب. فتح الرابط وحده لا يؤكد الإرسال.",
                "Open WhatsApp, then send the message there. Opening the link does not confirm sending.",
            ),
        ) {
            SelectionContainer { Text(message, style = Type.subheadline, color = Brand.text) }
        }
        if (notice.isNotEmpty()) {
            AttendanceSection { Text(notice, style = Type.footnote, color = Brand.text) }
        }
        AttendanceSection(plain = true) {
            PrimaryButton(
                text = lang.t("فتح واتساب بالرسالة", "Open WhatsApp with message"),
                onClick = {
                    val current = follow
                    if (current != null && RepeatedAbsence.whatsappURL(student?.phone ?: "", message) != null) {
                        val alreadyLogged = logged
                        scope.launch {
                            if (!alreadyLogged) {
                                val recorded = store.absenceFollow(studentID, current.status, "opened", RepeatedAbsence.openedNote, "opened")
                                if (recorded) {
                                    logged = true
                                    notice = lang.t(
                                        "فُتح رابط واتساب وسُجّلت محاولة التواصل. أكّد الإرسال بعد إرساله يدويًا.",
                                        "The WhatsApp link was opened and the contact attempt recorded. Confirm sending after sending manually.",
                                    )
                                } else {
                                    notice = lang.t(
                                        "تعذّر توثيق محاولة التواصل. رابط واتساب ونسخ الرسالة ما زالا متاحين.",
                                        "The contact attempt could not be recorded. You can still open WhatsApp or copy the message.",
                                    )
                                }
                                store.actionError = null
                            }
                            Share.whatsApp(context, number, message)
                        }
                    }
                },
                enabled = !(store.saving || number.isEmpty()),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.align(Alignment.CenterHorizontally)) {
                SoftButton(
                    text = lang.t("نسخ الرسالة", "Copy message"),
                    onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        clipboard?.setPrimaryClip(ClipData.newPlainText("message", message))
                        notice = lang.t("تم نسخ الرسالة. الصقها في محادثة ولي الأمر وأرسلها يدويًا.", "Message copied. Paste it into the parent chat and send it manually.")
                    },
                    tone = Tone.BLUE,
                )
                SoftButton(
                    text = lang.t("تحديث المتابعة", "Update follow-up"),
                    onClick = {
                        val now = follow?.contactStatus ?: "none"
                        val contact = if (now == "sent") "sent" else if (logged) "opened" else now
                        onUpdate(contact)
                    },
                    tone = Tone.GREEN,
                    enabled = !store.saving,
                )
            }
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}
