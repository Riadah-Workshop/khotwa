package com.riadah.khotwa.features.staff

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Print
import androidx.compose.material.icons.rounded.Share as ShareIcon
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffTrip
import com.riadah.khotwa.core.StaffTripStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ChipBar
import com.riadah.khotwa.ui.ChipItem
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListScaffold
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One trip or activity: its details, each student's answer, the parent's WhatsApp message, and the printable consent forms. */
@Composable
fun TripDetailScreen(store: TripStore, tripID: String, school: String, principal: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf("all") }
    var query by remember { mutableStateOf("") }
    var replying by remember { mutableStateOf<StaffTripStudent?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var pdf by remember { mutableStateOf<ByteArray?>(null) }
    var preparing by remember { mutableStateOf(false) }

    val trip = store.trip(tripID)

    fun message(trip: StaffTrip, row: StaffTripStudent): String = TripLogic.message(trip, row.name, school)

    fun sendMessage(trip: StaffTrip, row: StaffTripStudent) {
        val number = RepeatedAbsence.phone(row.phone ?: "")
        if (number.isEmpty()) {
            store.actionError = lang.t(
                "رقم ولي الأمر غير صالح لواتساب. راجعه في ملف الطالب.",
                "The parent's number is not valid for WhatsApp. Check it in the student's file.",
            )
            return
        }
        Share.whatsApp(context, number, message(trip, row))
    }

    fun copyMessage(trip: StaffTrip, row: StaffTripStudent) {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        clipboard?.setPrimaryClip(ClipData.newPlainText(trip.title, message(trip, row)))
        notice = lang.t("تم نسخ الرسالة", "Message copied")
    }

    fun prepare(trip: StaffTrip, rows: List<StaffTripStudent>) {
        preparing = true
        scope.launch {
            pdf = withContext(Dispatchers.Default) { TripConsentPDF.make(trip, rows, school, principal, lang) }
            preparing = false
        }
    }

    ListScaffold(
        title = lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"),
        refresh = { store.load() },
        header = {
            SearchField(
                value = query,
                onChange = { query = it },
                placeholder = lang.t("البحث باسم الطالب…", "Search by student name…"),
                modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        },
    ) {
        if (trip == null) {
            item { EmptyState(icon = Icons.Rounded.DirectionsBus, title = lang.t("اختر الرحلة أو النشاط", "Choose a trip or activity")) }
            return@ListScaffold
        }
        val all = store.participants(trip.id)
        val counts = TripLogic.counts(all)
        val words = query.trim()
        val shown = all.filter { row ->
            (filter == "all" || (row.response ?: "pending") == filter) && (words.isEmpty() || row.name.contains(words))
        }

        item(key = "header") { TripHeader(trip, lang) }
        item(key = "counts") {
            TileRow { modifier ->
                StatTile(counts.approved.toString(), TripLogic.responseName("approved", lang), modifier, tone = Tone.GREEN)
                StatTile(counts.declined.toString(), TripLogic.responseName("declined", lang), modifier, tone = Tone.RED)
                StatTile(counts.pending.toString(), TripLogic.responseName("pending", lang), modifier, tone = Tone.AMBER)
            }
        }
        item(key = "forms") {
            // Consent forms
            Column {
                Column(Modifier.groupCard()) {
                    val file = pdf
                    if (file != null) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clickable { Share.openFile(context, file, TripConsentPDF.fileName(trip), "application/pdf") }
                                .padding(start = 16.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Rounded.Print, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(12.dp))
                            Text(
                                lang.t("طباعة / حفظ PDF", "Print / Save PDF") + " — " + all.size.toString(),
                                style = Type.body,
                                color = Brand.solid,
                                modifier = Modifier.weight(1f),
                            )
                            IconButton(onClick = { Share.shareFile(context, file, TripConsentPDF.fileName(trip), "application/pdf") }) {
                                Icon(Icons.Rounded.ShareIcon, contentDescription = lang.t("مشاركة", "Share"), tint = Brand.solid)
                            }
                        }
                        RowDivider()
                    }
                    Box(Modifier.fillMaxWidth().padding(14.dp), contentAlignment = Alignment.Center) {
                        if (preparing) {
                            CircularProgressIndicator(color = Brand.solid)
                        } else {
                            SoftButton(
                                text = if (file == null) lang.t("معاينة وطباعة الموافقات", "Preview and print consents") else lang.t("تحديث", "Refresh"),
                                onClick = { prepare(trip, all) },
                                tone = Tone.TEAL,
                                enabled = all.isNotEmpty(),
                            )
                        }
                    }
                }
                GroupCaption(lang.t("نموذج لكل طالب في صفحة A4، يُطبع من قائمة المشاركة.", "One form per student on an A4 page, printed from the share sheet."))
            }
        }
        item(key = "students") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                GroupCaption(lang.t("الطلاب", "Students"))
                ChipBar(
                    items = listOf(
                        ChipItem("all", lang.t("الكل", "All") + " (" + counts.total + ")"),
                        ChipItem("approved", TripLogic.responseName("approved", lang) + " (" + counts.approved + ")"),
                        ChipItem("declined", TripLogic.responseName("declined", lang) + " (" + counts.declined + ")"),
                        ChipItem("pending", TripLogic.responseName("pending", lang) + " (" + counts.pending + ")"),
                    ),
                    selection = filter,
                    onSelect = { filter = it },
                )
                notice?.let { TripNoticeLine(it, Type.footnote) }
                if (shown.isEmpty()) {
                    EmptyState(icon = Icons.Rounded.Group, title = lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
                }
            }
        }
        items(shown, key = { it.id }) { row ->
            TripParticipantRow(
                trip = trip,
                row = row,
                lang = lang,
                onWhatsApp = { sendMessage(trip, row) },
                onCopy = { copyMessage(trip, row) },
                onRecord = {
                    store.actionError = null
                    replying = row
                },
            )
        }
    }

    ErrorAlert(
        message = if (replying == null) store.actionError else null,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )

    val row = replying
    if (row != null) {
        FullSheet(onDismiss = { store.actionError = null; replying = null }) {
            TripReplySheet(store = store, row = row)
        }
    }
}

// MARK: Header

@Composable
private fun TripHeader(trip: StaffTrip, lang: LanguageStore) {
    val arabic = lang.language.isArabic
    val meeting = TripLogic.formatTime(trip.meetingTime, arabic, latinDigits = true)
    val departure = TripLogic.formatTime(trip.departureTime ?: "", arabic, latinDigits = true)
    val back = TripLogic.formatTime(trip.returnTime, arabic, latinDigits = true)
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(trip.title, style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
            Pill(TripLogic.kindName(trip.kind ?: "trip", lang), tone = Tone.TEAL)
            if ((trip.status ?: "open") == "closed") Pill(lang.t("مغلقة", "Closed"), tone = Tone.SLATE)
        }
        TripFact(lang.t("التاريخ", "Date"), DateText.long(trip.eventDate, lang.language))
        TripFact(lang.t("موعد التجمع", "Meeting time"), meeting)
        if (departure.isNotEmpty()) TripFact(lang.t("موعد الانطلاق", "Departure time"), departure)
        TripFact(lang.t("موعد العودة", "Return time"), back)
        TripFact(lang.t("المشرف المسؤول", "Supervising staff member"), trip.supervisor)
        val place = trip.destination
        if (!place.isNullOrEmpty()) TripFact(lang.t("الوجهة", "Destination"), place)
        val details = trip.details
        if (!details.isNullOrEmpty()) Text(details, style = Type.footnote, color = Brand.secondary)
    }
}

@Composable
private fun TripFact(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Type.footnote, color = Brand.secondary, modifier = Modifier.weight(1f))
        Text(value, style = Type.subheadline, color = Brand.text)
    }
}

// MARK: Students

private fun tripResponseTone(response: String): Tone = when (response) {
    "approved" -> Tone.GREEN
    "declined" -> Tone.RED
    else -> Tone.AMBER
}

@Composable
private fun TripParticipantRow(
    trip: StaffTrip,
    row: StaffTripStudent,
    lang: LanguageStore,
    onWhatsApp: () -> Unit,
    onCopy: () -> Unit,
    onRecord: () -> Unit,
) {
    val response = row.response ?: "pending"
    val place = row.grade + " / " + row.classroom
    var menu by remember { mutableStateOf(false) }
    Row(Modifier.card(padding = 14.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(row.name, style = Type.subheadlineBold, color = Brand.text)
            Text(place, style = Type.footnote, color = Brand.secondary)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Pill(TripLogic.responseName(response, lang), tone = tripResponseTone(response))
                val source = TripLogic.sourceName(row.source ?: "", lang)
                if (source.isNotEmpty()) Pill(source, tone = Tone.SLATE)
            }
            val notes = row.notes
            if (!notes.isNullOrEmpty()) Text(notes, style = Type.caption, color = Brand.secondary)
        }
        Box {
            IconButton(onClick = { menu = true }) {
                Icon(Icons.Rounded.MoreHoriz, contentDescription = lang.t("الإجراءات", "Actions"), tint = Brand.solid)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(
                    text = { Text(lang.t("فتح واتساب بالرسالة", "Open WhatsApp with message")) },
                    onClick = { menu = false; onWhatsApp() },
                    leadingIcon = { Icon(Icons.Rounded.ChatBubble, contentDescription = null) },
                )
                DropdownMenuItem(
                    text = { Text(lang.t("نسخ الرسالة", "Copy message")) },
                    onClick = { menu = false; onCopy() },
                    leadingIcon = { Icon(Icons.Rounded.ContentCopy, contentDescription = null) },
                )
                if (TripLogic.acceptsAnswers(trip)) {
                    DropdownMenuItem(
                        text = { Text(lang.t("تسجيل الرد المستلم", "Record received response")) },
                        onClick = { menu = false; onRecord() },
                        leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
                    )
                }
            }
        }
    }
}

/** «تسجيل الرد المستلم»: what the parent answered and how the answer came. Shown in a FullSheet. */
@Composable
fun TripReplySheet(store: TripStore, row: StaffTripStudent) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var reply by remember(row.id) { mutableStateOf(TripReplyDraft(row)) }
    var problem by remember { mutableStateOf<String?>(null) }

    fun change(value: TripReplyDraft) {
        reply = value
        problem = null
    }

    ScreenScaffold(title = lang.t("تسجيل الرد المستلم", "Record received response")) {
        TripSection(header = row.name) {
            TripChoiceRow(
                title = lang.t("الاستجابة", "Response"),
                selected = reply.response,
                options = TripLogic.responses.map { it to TripLogic.responseName(it, lang) },
                onSelect = { change(reply.copy(response = it)) },
            )
            RowDivider()
            TripChoiceRow(
                title = lang.t("مصدر الرد", "Response source"),
                selected = reply.source,
                options = listOf("" to lang.t("اختر", "Choose")) + TripLogic.sources.map { it to TripLogic.sourceName(it, lang) },
                onSelect = { change(reply.copy(source = it)) },
                enabled = reply.response != "pending",
            )
        }
        TripSection(header = lang.t("ملاحظات", "Notes"), footer = "${reply.notes.length} / 3000") {
            TripTextBox(
                label = null,
                value = reply.notes,
                onChange = { change(reply.copy(notes = it.take(3000))) },
                minLines = 4,
                singleLine = false,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            problem?.let { TripProblemLine(it, Icons.Rounded.Error) }
            if (store.saving) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
            } else {
                PrimaryButton(lang.t("حفظ الرد", "Save response"), onClick = {
                    val found = reply.problem(lang)
                    problem = found
                    if (found == null) {
                        val ready = reply
                        scope.launch { if (store.record(row, ready)) dismiss?.invoke() }
                    }
                })
            }
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر حفظ الرد", "Could not save the response"),
    )
}
