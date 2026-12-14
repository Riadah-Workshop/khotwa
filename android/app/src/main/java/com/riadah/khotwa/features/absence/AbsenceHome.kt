package com.riadah.khotwa.features.absence

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Checklist
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.RollClass
import com.riadah.khotwa.core.RollDay
import com.riadah.khotwa.core.RollStudent
import com.riadah.khotwa.core.RollWindow
import com.riadah.khotwa.features.common.AccountScreen
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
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
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TabItem
import com.riadah.khotwa.ui.TabsScaffold
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * The absence officer's app: «حصر اليوم» (today's classes, each student marked present, late or absent until the school's cut-off),
 * «التقرير» (the Noor absence list as an Excel file) and «حسابي». The list refreshes every minute so the 10:00 lock and a colleague's marks show.
 */
@Composable
fun AbsenceHome(account: Account) {
    val lang = LocalLang.current
    val store = remember { AbsenceStore() }
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        store.load()
        // Every minute while the app is open (the website does the same), but never in the middle of saving a mark.
        while (isActive) {
            delay(60_000)
            if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) store.refresh()
        }
    }

    // Back in the foreground: a quiet refresh (scenePhase becoming active on iOS). The first resume is the opening itself.
    DisposableEffect(lifecycleOwner) {
        var seenFirst = false
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                if (seenFirst) scope.launch { store.refresh() }
                seenFirst = true
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    TabsScaffold(
        tabs = listOf(
            TabItem("roll", lang.t("حصر اليوم", "Today's roll"), Icons.Rounded.Checklist) { RollScreen(store) },
            TabItem("report", lang.t("التقرير", "Report"), Icons.Rounded.Description) { AbsenceReportScreen(store) },
            TabItem("account", lang.t("حسابي", "Account"), Icons.Rounded.AccountCircle) { AccountScreen(account) },
        ),
    )
}

/** A student found by name, with the class they are in. */
private class RollHit(val entry: RollClass, val student: RollStudent) {
    val id: String get() = student.id
}

@Composable
fun RollScreen(store: AbsenceStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var search by rememberSaveable { mutableStateOf("") }
    val query = NoorReport.norm(search)

    ScreenScaffold(title = lang.t("حصر اليوم", "Today's roll"), refresh = { store.load() }, spacing = 14) {
        SearchField(search, { search = it }, lang.t("ابحث عن طالب بالاسم", "Find a student by name"))
        val day = store.day
        val message = store.loadError
        if (message != null && day == null) {
            LoadFailure(message) { scope.launch { store.load() } }
        } else if (day != null) {
            if (query.isEmpty()) RollOverview(store, day) else RollResults(store, day, query)
        } else {
            Loading()
        }
    }

    // Marks made from the search results; a class screen on top of this one has its own alert.
    ErrorAlert(
        message = if (store.actionError != null && query.isNotEmpty()) store.actionError else null,
        onDismiss = {
            store.actionError = null
            scope.launch { store.load() }
        },
        title = lang.t("تعذر حفظ التسجيل", "Could not save"),
    )
}

@Composable
private fun RollResults(store: AbsenceStore, day: RollDay, query: String) {
    val lang = LocalLang.current
    val hits = day.classes.flatMap { entry ->
        entry.students.filter { NoorReport.norm(it.name).contains(query) }.map { RollHit(entry, it) }
    }
    if (hits.isEmpty()) {
        EmptyState(icon = Icons.Rounded.Search, title = lang.t("لا يوجد طالب بهذا الاسم", "No student has that name"))
    } else {
        WindowBanner(day.window)
        for (hit in hits) {
            Box(Modifier.card()) { MarkRow(store, hit.student, hit.entry, showClass = true) }
        }
    }
}

@Composable
private fun RollOverview(store: AbsenceStore, day: RollDay) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    val school = day.school ?: ""
    Text(
        DateText.long(day.day, lang.language) + if (school.isEmpty()) "" else " • $school",
        style = Type.subheadline,
        color = Brand.secondary,
    )

    WindowBanner(day.window)

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TileRow { modifier ->
            StatTile("${day.counts.unmarked}", lang.t("لم يُسجَّلوا", "Not recorded"), modifier, Tone.SLATE, Icons.Rounded.RadioButtonUnchecked)
            StatTile("${day.counts.present}", lang.t("حاضرون", "Present"), modifier, Tone.GREEN, Icons.Rounded.CheckCircle)
        }
        TileRow { modifier ->
            StatTile("${day.counts.late}", lang.t("متأخرون", "Late"), modifier, Tone.AMBER, Icons.Rounded.Schedule)
            StatTile("${day.counts.absent}", lang.t("غائبون", "Absent"), modifier, Tone.RED, Icons.Rounded.Cancel)
        }
    }

    SectionHeader(title = lang.t("الفصول", "Classes"), detail = "${day.classes.size}")
    if (day.classes.isEmpty()) {
        EmptyState(icon = Icons.Rounded.Inbox, title = lang.t("لا توجد فصول لهذا اليوم", "No classes for today"))
    } else {
        for (entry in day.classes) {
            ClassRowCard(entry) { navigator?.push { ClassRollView(store, entry.id) } }
        }
    }
}

@Composable
private fun WindowBanner(window: RollWindow) {
    val lang = LocalLang.current
    val tone = if (window.open) Tone.BLUE else Tone.AMBER
    val closes = window.closesAt ?: "10:00"
    val minutes = window.minutesLeft
    val text = if (window.open) {
        if (minutes != null) {
            lang.t("التعديل متاح حتى الساعة $closes • بقي $minutes دقيقة", "You can edit until $closes • $minutes min left")
        } else {
            lang.t("التعديل متاح حتى الساعة $closes", "You can edit until $closes")
        }
    } else {
        lang.t("انتهى وقت التعديل. يعدّل وكيل شؤون الطلاب الحالات بعد ذلك.", "Editing time is over. Student Affairs changes marks after this.")
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(tone.soft).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (window.open) Icons.Rounded.Timer else Icons.Rounded.Lock, contentDescription = null, tint = tone.ink, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(text, style = Type.subheadline, color = tone.ink)
    }
}

@Composable
private fun ClassRowCard(entry: RollClass, onOpen: () -> Unit) {
    val lang = LocalLang.current
    val total = entry.students.size
    val counts = AbsenceStore.counts(listOf(entry))
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Brand.radius)).background(Brand.card).clickable(onClick = onOpen).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(entry.grade + " • " + entry.classroom, style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
            Text("${entry.marked}/$total", style = Type.subheadlineBold, color = Brand.secondary)
            // Mirrored in Arabic: it points the way the page opens.
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
        }
        LinearProgressIndicator(
            progress = { entry.marked.toFloat() / maxOf(total, 1).toFloat() },
            modifier = Modifier.fillMaxWidth(),
            color = Brand.solid,
            trackColor = Brand.separator.copy(alpha = 0.3f),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (counts.absent > 0) Pill(lang.t("غائب", "Absent") + " ${counts.absent}", Tone.RED)
            if (counts.late > 0) Pill(lang.t("متأخر", "Late") + " ${counts.late}", Tone.AMBER)
            if (counts.unmarked > 0) Pill(lang.t("متبقٍ", "Left") + " ${counts.unmarked}", Tone.SLATE)
            if (counts.unmarked == 0 && total > 0) Pill(lang.t("مكتمل", "Done"), Tone.GREEN, Icons.Rounded.Check)
        }
    }
}

/** One class: every student with three buttons. The server saves the class after each tap and returns it as saved. */
@Composable
fun ClassRollView(store: AbsenceStore, classID: String) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var confirmSettle by remember { mutableStateOf(false) }
    // «all», «open» (not recorded yet) or «marked» (absent or late).
    var filter by rememberSaveable { mutableStateOf("all") }
    val entry = store.rollClass(classID)
    val title = entry?.let { it.grade + " • " + it.classroom } ?: ""

    if (entry == null) {
        ScreenScaffold(title = title) {
            EmptyState(icon = Icons.Rounded.Inbox, title = lang.t("لم يعد هذا الفصل في القائمة", "This class is no longer in the list"))
        }
    } else {
        val shown = when (filter) {
            "open" -> entry.students.filter { it.status == "unmarked" }
            "marked" -> entry.students.filter { it.status == "absent" || it.status == "late" }
            else -> entry.students
        }
        ListScaffold(
            title = title,
            header = {
                Segmented(
                    options = listOf(
                        "all" to lang.t("الكل", "All"),
                        "open" to lang.t("لم يُسجَّل", "Not recorded"),
                        "marked" to lang.t("غياب وتأخر", "Absent or late"),
                    ),
                    selection = filter,
                    onSelect = { filter = it },
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 8.dp),
                )
            },
        ) {
            items(shown, key = { it.id }) { student ->
                Box(Modifier.card()) { MarkRow(store, student, entry, showClass = false) }
            }
            if (store.isOpen) {
                item(key = "settle") {
                    PrimaryButton(
                        text = lang.t("إنهاء الفصل: الباقون حاضرون", "Finish class: the rest are present"),
                        onClick = { confirmSettle = true },
                        enabled = !store.settling && entry.marked != entry.students.size,
                        icon = Icons.Rounded.CheckCircle,
                        modifier = Modifier.padding(top = 12.dp),
                    )
                }
            }
        }
        if (confirmSettle) {
            AlertDialog(
                onDismissRequest = { confirmSettle = false },
                title = { Text(lang.t("تسجيل كل من لم يُسجَّل كحاضر؟", "Mark everyone not recorded as present?")) },
                confirmButton = {
                    TextButton(onClick = {
                        confirmSettle = false
                        scope.launch { store.settle(entry) }
                    }) { Text(lang.t("نعم، أنهِ الفصل", "Yes, finish the class"), color = Brand.solid) }
                },
                dismissButton = { TextButton(onClick = { confirmSettle = false }) { Text(lang.t("رجوع", "Back")) } },
            )
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = {
            store.actionError = null
            scope.launch { store.load() }
        },
        title = lang.t("تعذر حفظ التسجيل", "Could not save"),
    )
}

/** One student with the three marks. The same row in a class and in the search results. */
@Composable
fun MarkRow(store: AbsenceStore, student: RollStudent, entry: RollClass, showClass: Boolean) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(student.name, style = Type.body, color = Brand.text)
                if (showClass) Text(entry.grade + " • " + entry.classroom, style = Type.footnote, color = Brand.secondary)
            }
            if (store.savingID == student.id) {
                CircularProgressIndicator(color = Brand.solid, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val marks = listOf(
                "present" to lang.t("حاضر", "Present"),
                "late" to lang.t("متأخر", "Late"),
                "absent" to lang.t("غائب", "Absent"),
            )
            for ((status, title) in marks) {
                val chosen = student.status == status
                val tone = AttendanceStyle.tone(status)
                val enabled = store.isOpen && store.savingID == null
                Text(
                    title,
                    style = Type.subheadlineBold,
                    color = if (chosen) Color.White else tone.ink,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .weight(1f)
                        .alpha(if (enabled) 1f else 0.5f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (chosen) tone.ink else tone.soft)
                        .clickable(enabled = enabled) { scope.launch { store.mark(student, status, entry) } }
                        .padding(vertical = 9.dp)
                        .semantics { contentDescription = student.name + ": " + title },
                )
            }
        }
    }
}
