package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/**
 * «إشعار ولي الأمر بغياب الطالب»: the website's message (read only), WhatsApp opened with it, and the person's confirmation that it
 * was sent. Shown in a FullSheet.
 */
@Composable
fun AbsenceNoticeSheet(store: StaffStore, attendanceID: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val close = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var confirming by remember { mutableStateOf(false) }

    // The Close button clears a failure the sheet showed.
    DisposableEffect(Unit) { onDispose { store.actionError = null } }

    val record: StaffAttendance? = store.attendanceRecord(attendanceID)
    val message = if (record == null) "" else AttendanceLogic.absenceMessage(record, DateText.today(), store.deputyName, store.schoolName)
    val number: String? = StaffFigures.whatsappNumber(store.student(record?.studentId ?: "")?.phone)

    ScreenScaffold(title = lang.t("إشعار ولي الأمر بغياب الطالب", "Absence notice"), spacing = 14) {
        if (record == null) {
            EmptyState(icon = Icons.Rounded.Description, title = lang.t("سجل الغياب غير موجود", "The absence was not found"))
        } else {
            AttendanceSection {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(record.name ?: "", style = Type.headline, color = Brand.text)
                    Text(
                        DateText.medium(record.date, lang.language) + " • " + (record.grade ?: "") + " / " + (record.classroom ?: ""),
                        style = Type.footnote,
                        color = Brand.secondary,
                    )
                }
            }
            AttendanceSection(
                header = lang.t("نص الرسالة", "Message"),
                footer = lang.t(
                    "أرسل الرسالة من واتساب ثم أكّد إرسالها هنا. يبقى الطالب ضمن غير المُشعَرين حتى تأكيد الإرسال.",
                    "Send the message from WhatsApp, then confirm here. The student stays among those not notified until you confirm.",
                ),
            ) {
                SelectionContainer { Text(message, style = Type.subheadline, color = Brand.text) }
            }
            if (number == null) {
                AttendanceSection {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(lang.t("رقم ولي الأمر غير متوفر أو غير صحيح", "The parent's number is missing or not valid"), style = Type.footnote, color = Tone.RED.ink)
                    }
                }
            }
            AttendanceSection(plain = true) {
                if (store.saving) {
                    AttendanceSpinner()
                } else {
                    PrimaryButton(
                        text = lang.t("فتح واتساب", "Open WhatsApp"),
                        onClick = {
                            val target = number
                            if (target != null) {
                                scope.launch {
                                    val recorded = store.absenceNotice(record, "opened", message)
                                    if (recorded) Share.whatsApp(context, target, message)
                                }
                            }
                        },
                        enabled = number != null,
                    )
                    SoftButton(
                        text = lang.t("أؤكد أنني أرسلت الرسالة", "I confirm I sent the message"),
                        onClick = { confirming = true },
                        tone = Tone.GREEN,
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    )
                }
            }
        }
    }

    if (confirming) {
        ConfirmDialog(
            title = lang.t("هل أرسلت إشعار الغياب بالفعل إلى ولي الأمر؟", "Did you already send the absence notice to the parent?"),
            confirmLabel = lang.t("نعم، أرسلتها", "Yes, I sent it"),
            onConfirm = {
                if (record != null) {
                    scope.launch {
                        val recorded = store.absenceNotice(record, "sent", message)
                        if (recorded) close?.invoke()
                    }
                }
            },
            onDismiss = { confirming = false },
        )
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}
