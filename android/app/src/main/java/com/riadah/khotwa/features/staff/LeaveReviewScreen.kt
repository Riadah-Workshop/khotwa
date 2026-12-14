package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.MeetingRoom
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffLeave
import com.riadah.khotwa.core.StaffLeaveList
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/** A decision waiting for the person's yes. */
private data class LeaveAsk(val id: String, val decision: String, val name: String)

/**
 * «طلبات استئذان أولياء الأمور»: what parents sent from their app, waiting ones first; approve or decline with a note, and the parent is told.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeaveReviewScreen(store: LeaveReviewStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val notes = remember { mutableStateMapOf<String, String>() }
    var asking by remember { mutableStateOf<LeaveAsk?>(null) }
    var refreshing by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { store.load() }

    val chips = LeaveReviewStore.statuses.map { status ->
        ChipItem(id = status, label = leaveLabel(status, lang), badge = if (status == "pending") store.pending else 0)
    }

    fun answer(ask: LeaveAsk) {
        val note = notes[ask.id] ?: ""
        scope.launch {
            val done = store.decide(ask.id, decision = ask.decision, note = note)
            if (done) notes.remove(ask.id)
        }
    }

    PageFrame(title = lang.t("طلبات استئذان أولياء الأمور", "Leave requests from parents")) {
        Column(Modifier.fillMaxSize()) {
            ChipBar(items = chips, selection = store.filter, onSelect = { value -> scope.launch { store.select(value) } })
            val failure = store.loadError
            val list = store.list
            when {
                failure != null && list == null -> LoadFailure(message = failure, retry = { scope.launch { store.load() } })
                list != null -> PullToRefreshBox(
                    isRefreshing = refreshing,
                    onRefresh = {
                        scope.launch {
                            refreshing = true
                            try {
                                store.load()
                            } finally {
                                refreshing = false
                            }
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    LeaveRequests(
                        store = store,
                        list = list,
                        note = { id -> notes[id] ?: "" },
                        onNote = { id, value -> notes[id] = value.take(LeaveReviewStore.noteLimit) },
                        onAsk = { asking = it },
                    )
                }
                else -> Loading()
            }
        }
    }

    val ask = asking
    if (ask != null) {
        val head = if (ask.decision == "approved") {
            lang.t("الموافقة على استئذان ", "Approve the leave request of ")
        } else {
            lang.t("رفض استئذان ", "Decline the leave request of ")
        }
        val tail = lang.t("؟ سيصل ولي الأمر إشعار بقرارك.", "? The parent will be notified of your answer.")
        ConfirmDialog(
            title = head + ask.name + tail,
            confirmLabel = if (ask.decision == "approved") lang.t("موافقة", "Approve") else lang.t("رفض", "Decline"),
            onConfirm = { answer(ask) },
            onDismiss = { asking = null },
            destructive = ask.decision != "approved",
        )
    }
    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}

private fun leaveLabel(status: String, lang: LanguageStore): String = when (status) {
    "pending" -> lang.t("بانتظار الرد", "Waiting for a reply")
    "approved" -> lang.t("تمت الموافقة", "Approved")
    "declined" -> lang.t("لم تتم الموافقة", "Declined")
    "cancelled" -> lang.t("ألغاه ولي الأمر", "Cancelled by the parent")
    else -> lang.t("الكل", "All")
}

private fun leaveTone(status: String): Tone = when (status) {
    "pending" -> Tone.AMBER
    "approved" -> Tone.GREEN
    "declined" -> Tone.RED
    else -> Tone.SLATE
}

@Composable
private fun LeaveRequests(
    store: LeaveReviewStore,
    list: StaffLeaveList,
    note: (String) -> String,
    onNote: (String, String) -> Unit,
    onAsk: (LeaveAsk) -> Unit,
) {
    val lang = LocalLang.current
    val empty = if (store.filter == "pending") {
        lang.t("لا توجد طلبات بانتظار الرد", "No requests are waiting for an answer")
    } else {
        lang.t("لا توجد طلبات في هذا القسم", "No requests here")
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        val notice = store.notice
        if (notice != null) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(notice, style = Type.subheadline, color = Tone.GREEN.ink)
                }
            }
        }
        if (list.requests.isEmpty()) {
            item { EmptyState(icon = Icons.Rounded.MeetingRoom, title = empty) }
        }
        items(list.requests, key = { it.id }) { request ->
            LeaveCard(store = store, request = request, note = note(request.id), onNote = { onNote(request.id, it) }, onAsk = onAsk)
        }
        item {
            GroupCaption(
                lang.t(
                    "يرسل ولي الأمر الطلب من بوابته مع التاريخ والسبب؛ وافق أو اعتذر وسيصله إشعار بقرارك.",
                    "A parent sends the request from the portal with the date and the reason; approve or decline and the parent is notified.",
                ),
            )
        }
    }
}

@Composable
private fun LeaveCard(store: LeaveReviewStore, request: StaffLeave, note: String, onNote: (String) -> Unit, onAsk: (LeaveAsk) -> Unit) {
    val lang = LocalLang.current
    val context = LocalContext.current
    Column(Modifier.groupCard().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Header: the student, the class, the parent's number, and the status.
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(request.studentName, style = Type.subheadlineBold, color = Brand.text)
                Text(request.grade + " / " + request.classroom, style = Type.footnote, color = Brand.secondary)
                val phone = request.phone
                val dial = StaffFigures.dialable(phone)
                if (phone != null && dial.isNotEmpty()) {
                    Text(
                        phone,
                        style = Type.footnote.copy(textDirection = TextDirection.Ltr),
                        color = Brand.solid,
                        modifier = Modifier.clickable { Share.dial(context, dial) },
                    )
                }
            }
            Pill(text = leaveLabel(request.status, lang), tone = leaveTone(request.status))
        }
        // Facts: the day, when it was sent, and who answered when.
        val day = DateText.medium(request.date, lang.language)
        val sent = DateText.stamp(request.createdAt ?: "", lang.language)
        val decidedAt = request.decidedAt
        val answered = if (decidedAt.isNullOrEmpty()) {
            ""
        } else {
            val whenText = DateText.stamp(decidedAt, lang.language)
            val by = request.decidedBy ?: ""
            if (by.isEmpty()) whenText else "$by • $whenText"
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.CalendarMonth, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(4.dp))
                Text(day, style = Type.footnoteBold, color = Brand.text)
            }
            if (sent.isNotEmpty()) Text(lang.t("أُرسل ", "Sent ") + sent, style = Type.caption, color = Brand.secondary)
            if (answered.isNotEmpty()) Text(answered, style = Type.caption, color = Brand.secondary)
        }
        Text(request.reason, style = Type.subheadline, color = Brand.text)
        if (request.status == "pending") {
            val working = store.busy != null
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                BasicTextField(
                    value = note,
                    onValueChange = onNote,
                    textStyle = Type.subheadline.copy(color = Brand.text),
                    cursorBrush = SolidColor(Brand.solid),
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Brand.page).padding(10.dp),
                    decorationBox = { inner ->
                        if (note.isEmpty()) {
                            Text(lang.t("ملاحظة لولي الأمر (اختيارية)", "Note to the parent (optional)"), style = Type.subheadline, color = Brand.secondary)
                        }
                        inner()
                    },
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    PrimaryButton(
                        text = lang.t("موافقة", "Approve"),
                        onClick = { onAsk(LeaveAsk(request.id, "approved", request.studentName)) },
                        modifier = Modifier.weight(1f),
                        enabled = !working,
                    )
                    SoftButton(
                        text = lang.t("رفض", "Decline"),
                        onClick = { onAsk(LeaveAsk(request.id, "declined", request.studentName)) },
                        tone = Tone.RED,
                        enabled = !working,
                    )
                }
                if (store.busy == request.id) CircularProgressIndicator(color = Brand.solid, modifier = Modifier.size(22.dp))
            }
        } else {
            val saved = request.note
            if (!saved.isNullOrEmpty()) Text(saved, style = Type.footnote, color = Brand.secondary)
        }
    }
}
