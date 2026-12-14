package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.features.absence.NoorReport
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/** «الغائبون»: the absences of a period (today at first), who was told and who was not, and the «came late» correction. */
@Composable
fun AbsenteesScreen(store: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var from by remember { mutableStateOf(DateText.today()) }
    var to by remember { mutableStateOf(DateText.today()) }
    var pendingOnly by remember { mutableStateOf(false) }
    var noticeFor by remember { mutableStateOf<String?>(null) }
    var lateFor by remember { mutableStateOf<StaffAttendance?>(null) }

    val data = store.data
    if (data == null) {
        AttendanceBusyPage()
    } else {
        val absences = absenteeRows(store, data, from, to, pendingOnly)
        val waiting = absences.count { store.noticeStatus(it) != "sent" }
        AttendanceList {
            item("period") {
                AttendanceSection(footer = absenteesFooter(waiting, lang)) {
                    AttendanceDayRow(lang.t("من تاريخ", "From"), from, { from = it })
                    AttendanceDayRow(lang.t("إلى تاريخ", "To"), to, { to = it })
                    AttendanceSwitchRow(lang.t("لم يتم إشعارهم — يشمل غير المؤكد", "Not notified (includes unconfirmed)"), pendingOnly, { pendingOnly = it })
                    TextButton(onClick = {
                        from = DateText.today()
                        to = DateText.today()
                    }) { Text(lang.t("اليوم", "Today"), color = Brand.solid) }
                }
            }
            if (absences.isEmpty()) {
                item("empty") {
                    AttendanceSection {
                        EmptyState(icon = Icons.Rounded.Verified, title = lang.t("لا توجد سجلات معتمدة تطابق هذا النطاق.", "No approved records match this period."))
                    }
                }
            }
            items(absences, key = { it.rowID }) { record ->
                AbsenceRow(
                    store = store,
                    record = record,
                    onNotice = { noticeFor = record.rowID },
                    onLate = { lateFor = record },
                )
            }
        }
    }

    val late = lateFor
    if (late != null) {
        ConfirmDialog(
            title = lang.t(
                "سيُعد الطالب حاضرًا متأخرًا بدلًا من غائب، مع حفظ التعديل في سجل الحصر.",
                "The student will count as present and late instead of absent, and the change is kept in the round's history.",
            ),
            confirmLabel = lang.t("حضر متأخرًا", "Arrived late"),
            onConfirm = { scope.launch { store.markLate(late) } },
            onDismiss = { lateFor = null },
        )
    }

    val noticeID = noticeFor
    if (noticeID != null) {
        FullSheet(onDismiss = { noticeFor = null }) {
            AbsenceNoticeSheet(store = store, attendanceID = noticeID)
        }
    }

    // While the notice sheet is open, it shows the failure itself.
    if (noticeFor == null) {
        ErrorAlert(
            message = store.actionError,
            onDismiss = { store.actionError = null },
            title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
        )
    }
}

/** The website's report order: newest day first, then grade, class and name. */
private fun absenteeRows(store: StaffStore, data: StaffData, from: String, to: String, pendingOnly: Boolean): List<StaffAttendance> {
    val found = ArrayList<StaffAttendance>()
    for (row in data.attendance) {
        if (row.status != "absent") continue
        if (row.date < from || row.date > to) continue
        if (pendingOnly && store.noticeStatus(row) == "sent") continue
        found.add(row)
    }
    return found.sortedWith(Comparator { a, b ->
        if (a.date != b.date) return@Comparator b.date.compareTo(a.date)
        val ra = NoorReport.gradeRank(a.grade ?: "")
        val rb = NoorReport.gradeRank(b.grade ?: "")
        if (ra != rb) return@Comparator ra.compareTo(rb)
        if (a.classroom != b.classroom) return@Comparator AttendanceLogic.arabicOrder(a.classroom ?: "", b.classroom ?: "")
        AttendanceLogic.arabicOrder(a.name ?: "", b.name ?: "")
    })
}

private fun absenteesFooter(waiting: Int, lang: LanguageStore): String {
    val head = lang.t("غيابات دون تأكيد إشعار في الفترة المحددة: ", "Absences without a confirmed notice in the period: ")
    val tail = lang.t(
        ". فتح واتساب لا يُعدّ إرسالًا؛ أكّد الإرسال بعد إرسال الرسالة فعليًا.",
        ". Opening WhatsApp is not sending; confirm after the message is really sent.",
    )
    return head + waiting + tail
}

@Composable
private fun AbsenceRow(store: StaffStore, record: StaffAttendance, onNotice: () -> Unit, onLate: () -> Unit) {
    val lang = LocalLang.current
    val state = store.noticeStatus(record)
    val (pillText, pillTone) = when (state) {
        "sent" -> lang.t("إرسال مؤكد يدويًا", "Sent (confirmed)") to Tone.GREEN
        "opened" -> lang.t("فُتح واتساب — لم يؤكد الإرسال", "WhatsApp opened, not confirmed") to Tone.AMBER
        else -> lang.t("لم يتم إشعاره", "Not notified") to Tone.RED
    }
    val noNumber = StaffFigures.whatsappNumber(store.student(record.studentId)?.phone) == null
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Brand.radius)).background(Brand.card).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(record.name ?: "", style = Type.subheadlineBold, color = Brand.text)
            Text(
                (record.grade ?: "") + " / " + (record.classroom ?: "") + " • " + DateText.medium(record.date, lang.language),
                style = Type.footnote,
                color = Brand.secondary,
            )
        }
        Pill(text = pillText, tone = pillTone)
        val notes = record.notes
        if (!notes.isNullOrEmpty()) Text(notes, style = Type.footnote, color = Brand.secondary)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state != "sent") {
                SoftButton(
                    text = lang.t("إشعار واتساب", "WhatsApp notice"),
                    onClick = onNotice,
                    tone = Tone.GREEN,
                    enabled = !(noNumber || store.saving),
                )
            }
            if (record.roundId != null) {
                SoftButton(
                    text = lang.t("حضر متأخرًا", "Arrived late"),
                    onClick = onLate,
                    tone = Tone.AMBER,
                    enabled = !store.saving,
                )
            }
        }
        if (noNumber) {
            Text(lang.t("رقم ولي الأمر غير متوفر أو غير صحيح", "The parent's number is missing or not valid"), style = Type.caption, color = Tone.RED.ink)
        }
    }
}
