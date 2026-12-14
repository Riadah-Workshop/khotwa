package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffCase
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FollowStyle
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

/** A request to open the case form (a new case, or an edit). */
class CaseFormRequest(val draft: CaseDraft) {
    val id: String = UUID.randomUUID().toString()
}

/**
 * The sheets every case screen can open: the case form and the parent notice (offered right after «save and notify»)
 * (the `.caseSheets(store:recorder:form:notice:)` modifier on iOS). Put it anywhere in the screen; it draws only the open sheet.
 */
@Composable
fun CaseSheets(
    store: StaffStore,
    recorder: String,
    form: CaseFormRequest?,
    onFormChange: (CaseFormRequest?) -> Unit,
    notice: CaseRef?,
    onNoticeChange: (CaseRef?) -> Unit,
) {
    val scope = rememberCoroutineScope()
    if (form != null) {
        key(form.id) {
            FullSheet(onDismiss = {
                store.actionError = null
                onFormChange(null)
            }) {
                CaseFormScreen(store = store, draft = form.draft, recorder = recorder, onSaved = { id, notify ->
                    if (notify) {
                        // The form sheet is still closing: wait for it before the next one opens.
                        scope.launch {
                            delay(700)
                            onNoticeChange(CaseRef(id))
                        }
                    }
                })
            }
        }
    }
    if (notice != null) {
        key(notice.id) {
            FullSheet(onDismiss = {
                store.actionError = null
                onNoticeChange(null)
            }) {
                ParentNoticeSheet(store = store, caseID = notice.id)
            }
        }
    }
}

/** The same, for a screen that keeps the two requests in `remember { mutableStateOf(null) }` holders. */
@Composable
fun CaseSheets(store: StaffStore, recorder: String, form: MutableState<CaseFormRequest?>, notice: MutableState<CaseRef?>) {
    CaseSheets(
        store = store,
        recorder = recorder,
        form = form.value,
        onFormChange = { form.value = it },
        notice = notice.value,
        onNoticeChange = { notice.value = it },
    )
}

enum class CaseFilter(val raw: String) {
    ALL("all"),
    FOLLOW("follow"),
    TODAY("today");

    val id: String get() = raw
}

/** «الحالات»: every case of the school, newest first, with the ones that need follow-up one tap away. */
@Composable
fun CasesScreen(store: StaffStore, account: Account) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var shownFilter by remember { mutableStateOf(CaseFilter.ALL) }
    var type by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var form by remember { mutableStateOf<CaseFormRequest?>(null) }
    var notice by remember { mutableStateOf<CaseRef?>(null) }
    val limit = 150
    val data = store.data

    val rows: List<StaffCase> = run {
        val today = DateText.today()
        val words = query.trim().split(" ").filter { it.isNotEmpty() }
        store.allCases.filter { saved ->
            when (shownFilter) {
                CaseFilter.ALL -> Unit
                CaseFilter.FOLLOW -> if (saved.followStatus != "open") return@filter false
                CaseFilter.TODAY -> if (DateText.riyadhDay(saved.occurredAt ?: "") != today) return@filter false
            }
            if (type.isNotEmpty() && saved.type != type) return@filter false
            if (words.isEmpty()) return@filter true
            val haystack = (store.student(saved.studentId)?.name ?: "") + " " + saved.type + " " + (saved.details ?: "")
            words.all { haystack.contains(it, ignoreCase = true) }
        }
    }

    ListScaffold(
        title = lang.t("الحالات", "Cases"),
        actions = {
            IconButton(onClick = { form = CaseFormRequest(CaseDraft.new(schoolStart = store.schoolStart)) }, enabled = data != null) {
                Icon(Icons.Rounded.AddCircle, contentDescription = lang.t("حالة جديدة", "New case"), tint = Brand.solid)
            }
        },
        refresh = { store.load() },
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("اسم الطالب أو نوع الحالة أو التفاصيل", "Student, kind of case or details"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        },
    ) {
        val failure = store.loadError
        if (failure != null && data == null) {
            item { LoadFailure(message = failure, retry = { scope.launch { store.load() } }) }
        } else if (data == null) {
            item { Loading() }
        } else {
            item {
                Column(Modifier.groupCard().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Segmented(
                        options = listOf(
                            CaseFilter.ALL to lang.t("الكل", "All"),
                            CaseFilter.FOLLOW to lang.t("تحتاج متابعة", "Follow-up") + " (${store.followUpCount})",
                            CaseFilter.TODAY to lang.t("اليوم", "Today"),
                        ),
                        selection = shownFilter,
                        onSelect = { shownFilter = it },
                        modifier = Modifier.padding(horizontal = 12.dp),
                    )
                    CaseMenuPicker(
                        label = lang.t("نوع الحالة", "Kind of case"),
                        options = listOf("" to lang.t("كل الأنواع", "All kinds")) + CaseKinds.types.map { it to CaseKinds.typeName(it, lang) },
                        selection = type,
                        onSelect = { type = it },
                    )
                }
            }
            if (rows.isEmpty()) {
                item {
                    EmptyState(
                        icon = if (shownFilter == CaseFilter.FOLLOW) Icons.Rounded.Verified else Icons.Rounded.Search,
                        title = if (shownFilter == CaseFilter.FOLLOW) {
                            lang.t("لا توجد حالات تحتاج متابعة", "Nothing needs follow-up")
                        } else {
                            lang.t("لا توجد حالات", "No cases")
                        },
                    )
                }
            }
            items(rows.take(limit), key = { it.id }) { saved ->
                Row(
                    Modifier.groupCard()
                        .clickable { navigator?.push { CaseDetailView(store = store, caseID = saved.id, recorder = account.name) } }
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.weight(1f)) { CaseListRow(store = store, saved = saved) }
                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
                }
            }
            if (rows.size > limit) {
                item {
                    GroupCaption(
                        lang.t(
                            "يظهر أحدث $limit حالة. استخدم البحث أو التصفية لتضييق القائمة.",
                            "Showing the latest $limit. Use search or the filters to narrow the list.",
                        ),
                    )
                }
            }
        }
    }

    CaseSheets(store = store, recorder = account.name, form = form, onFormChange = { form = it }, notice = notice, onNoticeChange = { notice = it })
}

/** One case in a list: the kind's icon, the student, the kind, the time, the details and the follow-up and notice state. */
@Composable
fun CaseListRow(store: StaffStore, saved: StaffCase) {
    val lang = LocalLang.current
    val tone = CaseKinds.tone(saved.type)
    val name = store.student(saved.studentId)?.name ?: lang.t("طالب مؤرشف", "Archived student")
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(tone.soft), contentAlignment = Alignment.Center) {
            Icon(CaseKinds.icon(saved.type), contentDescription = null, tint = tone.ink, modifier = Modifier.size(18.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, style = Type.subheadlineBold, color = Brand.text)
            Text(CaseKinds.typeName(saved.type, lang), style = Type.footnote, color = tone.ink)
            Text(DateText.stamp(saved.occurredAt ?: "", lang.language), style = Type.caption, color = Brand.secondary)
            val details = saved.details
            if (!details.isNullOrEmpty()) {
                Text(details, style = Type.footnote, color = Brand.secondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FollowStyle.pill(saved.followStatus, lang)?.let { (text, pillTone) -> Pill(text = text, tone = pillTone) }
                if (store.isNotified(saved.id)) Pill(text = lang.t("أُشعر ولي الأمر", "Parent notified"), tone = Tone.GREEN, icon = Icons.Rounded.Check)
            }
        }
    }
}

/** One case: what was recorded, the follow-up, the parent notices, and the edit. */
@Composable
fun CaseDetailView(store: StaffStore, caseID: String, recorder: String) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    var form by remember { mutableStateOf<CaseFormRequest?>(null) }
    var notice by remember { mutableStateOf<CaseRef?>(null) }
    var following by remember { mutableStateOf(false) }
    val saved = store.savedCase(caseID)

    ScreenScaffold(
        title = lang.t("تفاصيل الحالة", "Case details"),
        actions = {
            if (saved != null) {
                TextButton(onClick = { form = CaseFormRequest(CaseDraft.editing(saved)) }) { Text(lang.t("تعديل", "Edit"), color = Brand.solid) }
            }
        },
        refresh = { store.reload() },
        spacing = 14,
    ) {
        if (saved == null) {
            EmptyState(icon = Icons.Rounded.Info, title = lang.t("الحالة غير موجودة", "Case not found"))
        } else {
            val tone = CaseKinds.tone(saved.type)
            val student = store.student(saved.studentId)

            // MARK: Header
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(42.dp).clip(CircleShape).background(tone.soft), contentAlignment = Alignment.Center) {
                        Icon(CaseKinds.icon(saved.type), contentDescription = null, tint = tone.ink, modifier = Modifier.size(22.dp))
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(CaseKinds.typeName(saved.type, lang), style = Type.headline, color = Brand.text)
                        Text(DateText.stamp(saved.occurredAt ?: "", lang.language), style = Type.footnote, color = Brand.secondary)
                    }
                }
                if (student != null) {
                    Row(
                        Modifier.fillMaxWidth().clickable {
                            navigator?.push { StudentDetailView(store, student.id, recorder) }
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(student.name, style = Type.subheadlineBold, color = Brand.text)
                            Text(student.grade + " • " + student.classroom, style = Type.footnote, color = Brand.secondary)
                        }
                        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
                    }
                }
                val actor = saved.actor
                if (!actor.isNullOrEmpty()) {
                    Text(lang.t("سجّلها: ", "Recorded by: ") + actor, style = Type.caption, color = Brand.secondary)
                }
            }

            // MARK: Facts
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                for ((label, value) in CaseKinds.rows(saved.type, CaseKinds.values(fromJSON = saved.extra), lang)) {
                    CaseFact(label, value)
                }
                val details = saved.details
                if (!CaseKinds.detailsFromFields(saved.type) && !details.isNullOrEmpty()) CaseFact(lang.t("التفاصيل", "Details"), details)
                val action = saved.action
                if (!action.isNullOrEmpty()) CaseFact(lang.t("الإجراء المتخذ", "Action taken"), action)
            }

            // MARK: Follow-up
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SectionHeader(title = lang.t("المتابعة", "Follow-up"), modifier = Modifier.weight(1f))
                    val pill = FollowStyle.pill(saved.followStatus, lang)
                    if (pill != null) Pill(text = pill.first, tone = pill.second) else Pill(text = lang.t("لا تحتاج متابعة", "No follow-up"), tone = Tone.SLATE)
                }
                val outcome = saved.outcome
                if (!outcome.isNullOrEmpty()) CaseFact(lang.t("نتيجة المتابعة", "Result"), outcome)
                if (saved.followStatus == "open") {
                    PrimaryButton(text = lang.t("تحديث المتابعة", "Update follow-up"), onClick = { following = true }, tone = Tone.AMBER)
                }
            }

            // MARK: Parent notice
            val history = store.contactsByCase[saved.id] ?: emptyList()
            val notified = store.isNotified(saved.id)
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SectionHeader(title = lang.t("إشعار ولي الأمر", "Parent notice"), modifier = Modifier.weight(1f))
                    if (notified) Pill(text = lang.t("تم الإشعار", "Notified"), tone = Tone.GREEN, icon = Icons.Rounded.Check)
                }
                for (contact in history) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (contact.status == "sent") lang.t("تم تأكيد الإرسال", "Sent") else lang.t("فُتح واتساب", "WhatsApp opened"),
                            style = Type.subheadline,
                            color = Brand.text,
                            modifier = Modifier.weight(1f),
                        )
                        Text(DateText.stamp(contact.createdAt ?: "", lang.language), style = Type.caption, color = Brand.secondary)
                    }
                }
                if (history.isEmpty()) {
                    Text(lang.t("لم يُشعر ولي الأمر بعد.", "The parent has not been notified yet."), style = Type.footnote, color = Brand.secondary)
                }
                if (!notified) {
                    if (StaffFigures.whatsappNumber(student?.phone) != null) {
                        SoftButton(text = lang.t("إشعار ولي الأمر", "Notify the parent"), onClick = { notice = CaseRef(saved.id) }, tone = Tone.GREEN)
                    } else {
                        Text(
                            lang.t(
                                "لا يوجد رقم صالح لولي الأمر. حدّثه في إدارة الطلاب بالموقع.",
                                "There is no valid number for the parent. Update it in student management on the website.",
                            ),
                            style = Type.footnote,
                            color = Tone.AMBER.ink,
                        )
                    }
                }
            }
        }
    }

    CaseSheets(store = store, recorder = recorder, form = form, onFormChange = { form = it }, notice = notice, onNoticeChange = { notice = it })
    if (following) {
        FullSheet(onDismiss = {
            store.actionError = null
            following = false
        }) {
            FollowSheet(store = store, caseID = caseID)
        }
    }
}

/** A label over its value. */
@Composable
private fun CaseFact(label: String, value: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = Type.caption, color = Brand.secondary)
        Text(value, style = Type.subheadline, color = Brand.text)
    }
}
