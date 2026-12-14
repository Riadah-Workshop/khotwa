package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffSentNotice
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/** The «sent» half of «إشعار لأولياء الأمور»: what the school sent most recently, who read it, open the text, take one back. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SentNoticesView(store: NoticeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var withdrawing by remember { mutableStateOf<StaffSentNotice?>(null) }
    var refreshing by remember { mutableStateOf(false) }

    val sentList = store.sent
    val failure = store.sentError
    when {
        sentList != null -> {
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    scope.launch {
                        refreshing = true
                        try {
                            store.loadSent()
                        } finally {
                            refreshing = false
                        }
                    }
                },
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (sentList.isEmpty()) {
                        item { EmptyState(icon = Icons.Rounded.Notifications, title = lang.t("لم يُرسل أي إشعار بعد", "Nothing has been sent yet")) }
                    }
                    items(sentList, key = { it.id }) { entry ->
                        SentNoticeRow(store = store, entry = entry, onWithdraw = { withdrawing = entry })
                    }
                    item { GroupCaption(lang.t("آخر ما أرسلته المدرسة، ومن قرأه.", "What the school sent most recently, and who has read it.")) }
                }
            }
        }
        failure != null -> LoadFailure(message = failure, retry = { scope.launch { store.loadSent() } })
        else -> Loading()
    }

    val asked = withdrawing
    if (asked != null) {
        AlertDialog(
            onDismissRequest = { withdrawing = null },
            title = { Text(lang.t("سحب الإشعار من صندوق ولي الأمر؟", "Remove it from the parent's inbox?")) },
            confirmButton = {
                TextButton(onClick = {
                    withdrawing = null
                    scope.launch { store.withdraw(asked.id) }
                }) { Text(lang.t("نعم، اسحب", "Yes, withdraw"), color = Tone.RED.ink) }
            },
            dismissButton = { TextButton(onClick = { withdrawing = null }) { Text(lang.t("رجوع", "Back")) } },
        )
    }
}

@Composable
private fun SentNoticeRow(store: NoticeStore, entry: StaffSentNotice, onWithdraw: () -> Unit) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val opened = store.openedID == entry.id
    Column(Modifier.groupCard().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Head: the title and kind, and where it stands.
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(entry.title, style = Type.subheadlineBold, color = Brand.text)
                Pill(text = NoticeKinds.label(entry.category, lang.language.isArabic), tone = NoticeKinds.tone(entry.category))
            }
            when {
                entry.withdrawn -> Pill(text = lang.t("مسحوب", "Withdrawn"), tone = Tone.SLATE)
                entry.read -> Pill(text = lang.t("قُرئ", "Read"), tone = Tone.GREEN, icon = Icons.Rounded.Check)
                entry.parentHasAccount -> Pill(text = lang.t("لم يُقرأ", "Unread"), tone = Tone.AMBER, icon = Icons.Rounded.VisibilityOff)
                else -> Pill(text = lang.t("بلا حساب في التطبيق", "No app account"), tone = Tone.RED)
            }
        }
        // Facts: the student and when.
        val whenText = DateText.stamp(entry.createdAt, lang.language)
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Person, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(4.dp))
                Text(entry.studentName, style = Type.footnote, color = Brand.text)
            }
            if (whenText.isNotEmpty()) Text(whenText, style = Type.caption, color = Brand.secondary)
        }
        if (opened) {
            SelectionContainer { Text(store.openedBody, style = Type.subheadline, color = Brand.text) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SoftButton(
                text = if (opened) lang.t("إخفاء", "Hide") else lang.t("عرض", "View"),
                onClick = { scope.launch { store.toggle(entry.id) } },
                tone = Tone.SLATE,
            )
            if (!entry.withdrawn) {
                SoftButton(text = lang.t("سحب", "Withdraw"), onClick = onWithdraw, tone = Tone.RED, enabled = store.withdrawing == null)
            }
        }
    }
}
