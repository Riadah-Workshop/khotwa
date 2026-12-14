package com.riadah.khotwa.features.inbox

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Business
import androidx.compose.material.icons.rounded.Campaign
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Drafts
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.automirrored.rounded.Announcement
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/**
 * «الرسائل»: the account's notifications, newest first. The same screen in every role that has an inbox.
 *
 * `leading`: something for the start of the bar (the staff app's cafeteria and account menu); nothing in the other apps.
 * On Android it is placed among the bar's buttons, before «Mark all as read», since the bar's start holds Back.
 * `embedded`: shown inside another screen's navigation (the staff app's «More»). Android pages always sit in the app's own stack,
 * so the screen looks the same either way; the parameter is kept so callers match iOS.
 */
@Composable
fun InboxScreen(store: InboxStore, leading: (@Composable () -> Unit)? = null, embedded: Boolean = false) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var unreadOnly by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(store) {
        if (store.list == null) store.load()
    }

    val shown = if (unreadOnly) store.items.filter { !it.read } else store.items

    ScreenScaffold(
        title = lang.t("الرسائل", "Messages"),
        actions = {
            if (leading != null) leading()
            IconButton(
                onClick = { scope.launch { store.markAllRead() } },
                enabled = store.unread != 0,
            ) {
                Icon(Icons.Rounded.Drafts, contentDescription = lang.t("تعليم الكل كمقروء", "Mark all as read"))
            }
        },
        refresh = { store.load() },
        spacing = 12,
    ) {
        val loadError = store.loadError
        if (loadError != null && store.list == null) {
            LoadFailure(message = loadError) { scope.launch { store.load() } }
        } else if (store.list == null) {
            Loading(Modifier.padding(top = 60.dp))
        } else {
            Segmented(
                options = listOf(
                    false to lang.t("الكل", "All"),
                    true to (lang.t("غير المقروءة", "Unread") + (if (store.unread > 0) " (${store.unread})" else "")),
                ),
                selection = unreadOnly,
                onSelect = { unreadOnly = it },
            )
            if (shown.isEmpty()) {
                EmptyState(
                    icon = if (unreadOnly) Icons.Rounded.CheckCircle else Icons.Rounded.Inbox,
                    title = if (unreadOnly) lang.t("لا توجد رسائل غير مقروءة", "Nothing unread") else lang.t("لا توجد رسائل بعد", "No messages yet"),
                    message = lang.t("رسائل المدرسة وإعلانات الإدارة تظهر هنا.", "Messages from the school and announcements from the administration appear here."),
                )
            } else {
                for (item in shown) {
                    Box(Modifier.clip(RoundedCornerShape(Brand.radius)).clickable { scope.launch { store.open(item) } }) {
                        InboxRow(item = item)
                    }
                }
            }
        }
    }

    store.opened?.let { item ->
        FullSheet(onDismiss = { store.opened = null }) { InboxDetailView(item = item) }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

@Composable
fun InboxRow(item: InboxItem) {
    val lang = LocalLang.current
    val tone = InboxStyle.tone(item)
    Row(Modifier.card(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        Box(
            Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(tone.soft),
            contentAlignment = Alignment.Center,
        ) {
            Icon(InboxStyle.icon(item), contentDescription = null, tint = tone.ink, modifier = Modifier.size(22.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    item.title,
                    style = if (item.read) Type.subheadline else Type.subheadline.copy(fontWeight = FontWeight.Bold),
                    color = Brand.text,
                    maxLines = 2,
                    modifier = Modifier.weight(1f),
                )
                if (!item.read) {
                    Spacer(Modifier.width(6.dp))
                    Box(Modifier.size(9.dp).clip(CircleShape).background(Tone.BLUE.ink))
                }
            }
            val preview = item.preview
            if (!preview.isNullOrEmpty()) {
                Text(preview, style = Type.footnote, color = Brand.secondary, maxLines = 2)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val student = item.studentName
                if (!student.isNullOrEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Person, contentDescription = null, tint = Brand.secondary, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text(student, style = Type.caption, color = Brand.secondary, maxLines = 1)
                    }
                }
                Spacer(Modifier.weight(1f))
                Text(InboxStyle.`when`(item.createdAt, lang), style = Type.caption, color = Brand.secondary)
            }
        }
    }
}

@Composable
fun InboxDetailView(item: InboxFull) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    PageFrame(
        title = lang.t("الرسالة", "Message"),
        actions = { TextButton(onClick = { close?.invoke() }) { Text(lang.t("تم", "Done"), style = Type.headline) } },
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            val priority = InboxStyle.priorityPill(item.priority, lang)
            val category = InboxStyle.categoryLabel(item.category, lang)
            if (priority != null || category != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (priority != null) Pill(text = priority.first, tone = priority.second, icon = Icons.Rounded.Error)
                    if (category != null) Pill(text = category, tone = Tone.BLUE)
                }
            }
            Text(item.title, style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text)
            val school = item.schoolName
            val student = item.studentName
            if (!school.isNullOrEmpty() || !student.isNullOrEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (!school.isNullOrEmpty()) DetailLabel(school, Icons.Rounded.Business)
                    if (!student.isNullOrEmpty()) DetailLabel(student, Icons.Rounded.Person)
                }
            }
            Text(InboxStyle.`when`(item.createdAt, lang), style = Type.footnote, color = Brand.secondary)
            HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
            SelectionContainer {
                Text(item.body, style = Type.body, color = Brand.text, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

@Composable
private fun DetailLabel(text: String, icon: ImageVector) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics { contentDescription = text }) {
        Icon(icon, contentDescription = null, tint = Brand.secondary, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(4.dp))
        Text(text, style = Type.footnote, color = Brand.secondary)
    }
}

object InboxStyle {
    fun icon(item: InboxItem): ImageVector {
        if (item.priority == "important") return Icons.AutoMirrored.Rounded.Announcement
        return if (item.kind == "announcement") Icons.Rounded.Campaign else Icons.Rounded.Email
    }

    fun tone(item: InboxItem): Tone {
        if (item.priority == "important") return Tone.AMBER
        return if (item.kind == "announcement") Tone.VIOLET else Tone.BLUE
    }

    fun priorityPill(priority: String?, lang: LanguageStore): Pair<String, Tone>? =
        if (priority == "important") lang.t("مهم", "Important") to Tone.AMBER else null

    /** The kinds the server writes (lib/notifications.ts): about a student, and the administration's announcements. */
    fun categoryLabel(category: String?, lang: LanguageStore): String? = when (category ?: "") {
        "attendance" -> lang.t("الحضور", "Attendance")
        "late" -> lang.t("التأخر", "Late arrival")
        "exit" -> lang.t("الخروج", "Early exit")
        "behavior" -> lang.t("السلوك", "Behaviour")
        "academic" -> lang.t("التحصيل", "Academic")
        "health" -> lang.t("الصحة", "Health")
        "meeting" -> lang.t("اجتماع", "Meeting")
        "activity" -> lang.t("نشاط", "Activity")
        "commend" -> lang.t("تشجيع", "Praise")
        "general" -> lang.t("عام", "General")
        "announcement" -> lang.t("إعلان", "Announcement")
        "alert" -> lang.t("تنبيه", "Alert")
        "event" -> lang.t("فعالية", "Event")
        "update" -> lang.t("تحديث", "Update")
        "ad" -> lang.t("إعلان", "Notice")
        else -> null
    }

    /** The day the message was sent, in the person's language. */
    fun `when`(iso: String, lang: LanguageStore): String = DateText.medium(DateText.riyadhDay(iso), lang.language)
}
