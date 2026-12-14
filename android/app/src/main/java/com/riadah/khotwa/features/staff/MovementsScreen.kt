package com.riadah.khotwa.features.staff

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.PersonAdd
import androidx.compose.material.icons.rounded.School
import androidx.compose.material.icons.rounded.Share as ShareIcon
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.core.SessionPhase
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffMovement
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/**
 * «القبول والنقل»: new admissions and transfers in and out, with a follow-up checklist. An internal record; it does not change the
 * student in the directory.
 */
@Composable
fun MovementsScreen(store: MovementsStore, staff: StaffStore, school: String, responsible: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val navigator = LocalNavigator.current
    val session = LocalSession.current
    var kind by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("all") }
    var query by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<MovementDraft?>(null) }
    var newMenu by remember { mutableStateOf(false) }

    val statusFilter = if (status == "all") "" else status
    // The student file records cases in the signed-in person's name (StudentDetailView's `recorder` on iOS).
    val recorder = (session.phase as? SessionPhase.SignedIn)?.account?.name ?: responsible

    LaunchedEffect(Unit) { store.load() }

    val allRows = store.rows ?: emptyList()
    val chips = buildList<ChipItem<String>> {
        add(ChipItem("all", lang.t("الكل", "All") + " (" + allRows.size + ")"))
        for (value in Movements.statuses) {
            add(ChipItem(value, Movements.statusName(value, lang) + " (" + Movements.count(allRows, value) + ")"))
        }
    }

    ListScaffold(
        title = lang.t("القبول والنقل", "Admissions and transfers"),
        actions = {
            Box {
                IconButton(onClick = { newMenu = true }) {
                    Icon(Icons.Rounded.AddCircle, contentDescription = lang.t("طلب جديد", "New request"), tint = Brand.solid)
                }
                DropdownMenu(expanded = newMenu, onDismissRequest = { newMenu = false }) {
                    for (value in Movements.kinds) {
                        DropdownMenuItem(
                            text = { Text(Movements.kindName(value, lang)) },
                            onClick = {
                                newMenu = false
                                editing = MovementDraft.new(kind = value, responsible = responsible, today = DateText.today())
                            },
                        )
                    }
                }
            }
        },
        refresh = { store.load() },
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("بحث في الطلبات", "Search requests"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
            ChipBar(items = chips, selection = status, onSelect = { status = it })
        },
    ) {
        val rows = store.rows
        val failure = store.loadError
        when {
            failure != null && rows == null -> item { LoadFailure(failure) { scope.launch { store.load() } } }
            rows == null -> item { Loading() }
            else -> {
                val shown = Movements.filtered(rows, kind, statusFilter, query)
                item(key = "intro") {
                    Column {
                        Text(
                            lang.t("متابعة قبول الطلاب الجدد والنقل من المدرسة وإليها.", "Track new admissions and transfers to and from the school."),
                            style = Type.subheadline,
                            color = Brand.text,
                            modifier = Modifier.card(),
                        )
                        GroupCaption(
                            lang.t(
                                "سجل متابعة داخلي؛ الإجراء الرسمي يُستكمل في النظام المعتمد. إكمال الطلب هنا لا يحذف الطالب ولا يغيّر حالته في دليل الطلاب.",
                                "Internal tracking; complete official processing in the approved system. Completing a request here does not delete or change the student in the directory.",
                            ),
                        )
                    }
                }
                item(key = "filter") {
                    Column(Modifier.groupCard()) {
                        TripChoiceRow(
                            title = lang.t("نوع الطلب", "Request type"),
                            selected = kind,
                            options = listOf("" to lang.t("الكل", "All")) + Movements.kinds.map { it to Movements.kindName(it, lang) },
                            onSelect = { kind = it },
                        )
                        RowDivider()
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                shown.size.toString() + " " + lang.t("طلب", "requests"),
                                style = Type.footnote,
                                color = Brand.secondary,
                                modifier = Modifier.weight(1f),
                            )
                            if (shown.isNotEmpty()) {
                                SoftButton(
                                    text = lang.t("مشاركة القائمة المعروضة", "Share filtered list"),
                                    onClick = {
                                        Share.shareText(context, Movements.report(shown, school, DateText.today(), lang))
                                    },
                                    tone = Tone.SLATE,
                                    icon = Icons.Rounded.ShareIcon,
                                )
                            }
                        }
                    }
                }
                item(key = "status") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        store.notice?.let { TripNoticeLine(it, Type.subheadline) }
                        if (shown.isEmpty()) {
                            EmptyState(icon = Icons.Rounded.PersonAdd, title = lang.t("لا توجد طلبات مطابقة.", "No matching requests."))
                        }
                    }
                }
                items(shown, key = { it.id }) { row ->
                    val linked = row.studentId.isNotEmpty() && staff.studentsByID[row.studentId] != null
                    MovementCard(
                        row = row,
                        lang = lang,
                        linked = linked,
                        onEdit = { editing = MovementDraft(row) },
                        onShare = { Share.shareText(context, Movements.report(listOf(row), school, DateText.today(), lang)) },
                        onOpenStudent = {
                            navigator?.push { StudentDetailView(store = staff, studentID = row.studentId, recorder = recorder) }
                        },
                    )
                }
            }
        }
    }

    ErrorAlert(
        message = if (editing == null) store.actionError else null,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )

    val draft = editing
    if (draft != null) {
        // While a save is under way the sheet stays (interactiveDismissDisabled on iOS).
        FullSheet(onDismiss = { if (!store.saving) editing = null }) {
            key(draft.id) { MovementFormSheet(store = store, staff = staff, start = draft) }
        }
    }
}

@Composable
private fun MovementCard(
    row: StaffMovement,
    lang: LanguageStore,
    linked: Boolean,
    onEdit: () -> Unit,
    onShare: () -> Unit,
    onOpenStudent: () -> Unit,
) {
    val place = (row.grade + " " + row.classroom).trim()
    val day = DateText.medium(row.date, lang.language)
    val steps = row.checks.size.toString() + "/4 " + lang.t("خطوات مكتملة", "steps complete")
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(row.name, style = Type.subheadlineBold, color = Brand.text)
                if (place.isNotEmpty()) Text(place, style = Type.footnote, color = Brand.secondary)
            }
            Pill(Movements.statusName(row.status, lang), tone = Movements.tone(row.status))
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(Movements.kindName(row.kind, lang) + " · " + day, style = Type.footnoteBold, color = Brand.text)
            if (row.school.isNotEmpty()) Text(row.school, style = Type.footnote, color = Brand.text)
            Text(steps, style = Type.caption, color = Brand.secondary)
        }
        if (row.notes.isNotEmpty()) Text(row.notes, style = Type.footnote, color = Brand.secondary)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SoftButton(text = lang.t("تعديل ومتابعة", "Edit / follow up"), onClick = onEdit, tone = Tone.BLUE)
            SoftButton(text = lang.t("مشاركة", "Share"), onClick = onShare, tone = Tone.SLATE, icon = Icons.Rounded.ShareIcon)
            if (linked) {
                SoftButton(text = lang.t("ملف الطالب", "Student file"), onClick = onOpenStudent, tone = Tone.TEAL, icon = Icons.Rounded.School)
            }
        }
    }
}
