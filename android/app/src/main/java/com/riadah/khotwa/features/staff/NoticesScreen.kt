package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.PageFrame
import kotlinx.coroutines.launch

/** «إشعار لأولياء الأمور»: write a notice to the parents of chosen students, and see what the school sent (read or not, withdraw). */
@Composable
fun NoticesScreen(staff: StaffStore, store: NoticeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var part by rememberSaveable { mutableStateOf("send") }
    var draft by remember { mutableStateOf(NoticeDraft(arabic = true)) }
    var started by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (!started) {
            started = true
            draft = NoticeDraft(arabic = lang.language.isArabic)
        }
        if (staff.data == null) staff.load()
        store.loadSent()
    }

    val chips = listOf(
        ChipItem(id = "send", label = lang.t("إرسال إشعار", "Send a notice"), badge = 0),
        ChipItem(id = "sent", label = lang.t("المرسلة", "Sent"), badge = 0),
    )

    PageFrame(title = lang.t("إشعار لأولياء الأمور", "Notify parents")) {
        Column(Modifier.fillMaxSize()) {
            ChipBar(items = chips, selection = part, onSelect = { part = it })
            Box(Modifier.fillMaxSize()) {
                val students = staff.data?.students
                val failure = staff.loadError
                when {
                    part == "sent" -> SentNoticesView(store = store)
                    students != null -> NoticeComposeView(students = students, draft = draft, onDraftChange = { draft = it }, store = store)
                    failure != null -> LoadFailure(message = failure, retry = { scope.launch { staff.load() } })
                    else -> Loading()
                }
            }
        }
    }

    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}
