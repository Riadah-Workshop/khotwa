package com.riadah.khotwa.features.staff

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.StaffCase
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/** The WhatsApp text for a parent, and the link that opens it (the website's wording, `messageFor` in the dashboard). */
object CaseMessage {
    fun text(saved: StaffCase, student: StaffStudent, school: String): String {
        val lines = ArrayList<String>()
        lines.add("ولي أمر الطالب " + student.name + "، السلام عليكم.")
        if (school.isNotEmpty()) lines.add(school)
        lines.add("نوع الحالة: " + saved.type)
        lines.add("التاريخ: " + DateText.stamp(saved.occurredAt ?: "", AppLanguage.AR))
        lines.add("التفاصيل: " + (saved.details ?: ""))
        val summary = CaseKinds.summary(saved.type, CaseKinds.values(fromJSON = saved.extra))
        if (summary.isNotEmpty()) lines.add(summary)
        lines.add("الإجراء: " + (saved.action ?: ""))
        lines.add("مع تحيات شؤون الطلاب.")
        return lines.joinToString("\n")
    }

    private const val UNRESERVED = "-_.!~*'()"
    private val HEX = "0123456789ABCDEF".toCharArray()

    /** Like JavaScript's encodeURIComponent (the website builds the same link). */
    fun encode(text: String): String {
        val out = StringBuilder()
        for (byte in text.toByteArray(Charsets.UTF_8)) {
            val value = byte.toInt() and 0xFF
            val char = value.toChar()
            val plain = value < 0x80 && (char in 'a'..'z' || char in 'A'..'Z' || char in '0'..'9' || UNRESERVED.indexOf(char) >= 0)
            if (plain) {
                out.append(char)
            } else {
                out.append('%').append(HEX[value shr 4]).append(HEX[value and 0x0F])
            }
        }
        return out.toString()
    }

    /** The wa.me address with the text (a URL on iOS; here the address, opened with [openWhatsAppLink]). */
    fun whatsappURL(number: String, text: String): String? = "https://wa.me/" + number + "?text=" + encode(text)
}

/** Opens a wa.me address: WhatsApp when it is on the phone, otherwise the browser. Nothing happens when nothing can open it. */
internal fun openWhatsAppLink(context: Context, url: String) {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
    if (context !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
        context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        // Nothing on the phone opens it; the sheet stays as it was.
    }
}

/** Which case a sheet or a page is about. */
data class CaseRef(val id: String)

/** «إشعار ولي الأمر»: the message is shown and can be changed; WhatsApp opens with it, and the person confirms once it is sent. */
@Composable
fun ParentNoticeSheet(store: StaffStore, caseID: String) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val dismiss = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf("") }
    var prepared by remember { mutableStateOf(false) }
    var confirming by remember { mutableStateOf(false) }

    val saved: StaffCase? = store.savedCase(caseID)
    val student: StaffStudent? = saved?.let { store.student(it.studentId) }
    val number: String? = StaffFigures.whatsappNumber(student?.phone)

    LaunchedEffect(saved != null && student != null) {
        if (!prepared && saved != null && student != null) {
            prepared = true
            message = CaseMessage.text(saved, student, store.schoolName)
        }
    }

    fun openWhatsApp() {
        val to = number ?: return
        if (message.trim().isEmpty()) return
        val text = message
        scope.launch {
            if (!store.contact(caseID, status = "opened", message = text)) return@launch
            CaseMessage.whatsappURL(to, text)?.let { openWhatsAppLink(context, it) }
        }
    }

    fun confirmSent() {
        val text = message
        scope.launch {
            if (store.contact(caseID, status = "sent", message = text)) dismiss?.invoke()
        }
    }

    ScreenScaffold(title = lang.t("إشعار ولي الأمر", "Notify the parent")) {
        if (student != null) {
            Column(Modifier.fillMaxWidth().padding(4.dp)) {
                Text(student.name, style = Type.headline, color = Brand.text)
                Text(student.phone ?: "", style = Type.footnote.copy(textDirection = TextDirection.Ltr), color = Brand.secondary)
            }
        }
        CaseSection(
            header = lang.t("نص الرسالة", "Message"),
            footer = lang.t(
                "فتح واتساب يجهّز الرسالة. أرسلها من واتساب، ثم أكّد الإرسال هنا لتوثيقه.",
                "Opening WhatsApp prepares the message. Send it from WhatsApp, then confirm here so it is recorded.",
            ),
        ) {
            CaseTextArea(value = message, onValueChange = { message = it }, minHeight = 200, limit = 3000)
        }
        if (number == null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    lang.t(
                        "رقم ولي الأمر غير صالح. حدّثه في إدارة الطلاب بالموقع.",
                        "The parent's number is not valid. Update it in student management on the website.",
                    ),
                    style = Type.footnote,
                    color = Tone.RED.ink,
                )
            }
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (store.saving) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
            } else {
                PrimaryButton(
                    text = lang.t("فتح واتساب", "Open WhatsApp"),
                    onClick = { openWhatsApp() },
                    enabled = number != null && message.trim().isNotEmpty(),
                )
                SoftButton(
                    text = lang.t("تم الإرسال", "I sent it"),
                    onClick = { confirming = true },
                    modifier = Modifier.fillMaxWidth(),
                    tone = Tone.GREEN,
                    enabled = message.trim().isNotEmpty(),
                )
            }
        }
    }

    if (confirming) {
        ConfirmDialog(
            title = lang.t("هل أرسلت الرسالة بالفعل إلى ولي الأمر؟", "Did you already send the message to the parent?"),
            confirmLabel = lang.t("متابعة", "Yes, I sent it"),
            onConfirm = { confirmSent() },
            onDismiss = { confirming = false },
        )
    }
    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}

/** «تحديث المتابعة»: the result is written, then the follow-up is closed or kept open. */
@Composable
fun FollowSheet(store: StaffStore, caseID: String) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val scope = rememberCoroutineScope()
    var outcome by remember { mutableStateOf("") }
    var prepared by remember { mutableStateOf(false) }
    val saved: StaffCase? = store.savedCase(caseID)

    LaunchedEffect(Unit) {
        if (!prepared) {
            prepared = true
            outcome = saved?.outcome ?: ""
        }
    }

    fun save(status: String) {
        val text = outcome
        scope.launch {
            if (store.follow(caseID, status = status, outcome = text)) dismiss?.invoke()
        }
    }

    ScreenScaffold(title = lang.t("تحديث المتابعة", "Update follow-up")) {
        if (saved != null) {
            Column(Modifier.fillMaxWidth().padding(4.dp)) {
                Text(store.student(saved.studentId)?.name ?: "", style = Type.headline, color = Brand.text)
                Text(CaseKinds.typeName(saved.type, lang), style = Type.footnote, color = Brand.secondary)
            }
        }
        CaseSection(header = lang.t("الإجراء / نتيجة المتابعة *", "Action / result of the follow-up *"), footer = "${outcome.length} / 3000") {
            CaseTextArea(value = outcome, onValueChange = { outcome = it }, minHeight = 140, limit = 3000)
        }
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (store.saving) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
            } else {
                PrimaryButton(
                    text = lang.t("توثيق النتيجة وإغلاق", "Record the result and close"),
                    onClick = { save("done") },
                    enabled = outcome.trim().isNotEmpty(),
                )
                SoftButton(
                    text = lang.t("حفظ واستمرار المتابعة", "Save and keep following up"),
                    onClick = { save("open") },
                    modifier = Modifier.fillMaxWidth(),
                    tone = Tone.AMBER,
                    enabled = outcome.trim().isNotEmpty(),
                )
            }
        }
    }
    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}
