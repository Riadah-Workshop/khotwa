package com.riadah.khotwa.features.staff

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.CodeScannerView
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScannerProblem
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/** What the last scan did: the line under the buttons. */
private data class ScanResult(val text: String, val good: Boolean)

/**
 * «مسح الباركود»: a student's card marks that student present (and nobody else; the rest of the class stays «not recorded» until the
 * round is approved).
 */
@Composable
fun ScanScreen(store: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var day by remember { mutableStateOf(DateText.today()) }
    var code by remember { mutableStateOf("") }
    var scanning by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<ScanResult?>(null) }

    suspend fun submit(value: String) {
        val text = value.trim()
        if (text.isEmpty() || store.saving) return
        val answer = store.scan(day, text)
        if (answer != null) {
            val name = answer.name ?: ""
            result = if (answer.duplicate == true) {
                ScanResult(name + " — " + lang.t("مسجّل حاضرًا مسبقًا؛ لم يتكرر التسجيل", "already recorded present; not recorded twice"), good = true)
            } else {
                ScanResult(lang.t("تم تسجيل حضور ", "Marked present: ") + name, good = true)
            }
            code = ""
        } else {
            result = ScanResult(lang.t("لم يتم تسجيل الحضور. راجع رسالة الخطأ وحاول مجددًا.", "Attendance was not recorded. Read the error and try again."), good = false)
        }
    }

    AttendanceList {
        item("day") {
            AttendanceSection(
                footer = lang.t(
                    "امسح بطاقة الطالب بالكاميرا أو اكتب رمز الباركود. يسجّل المسح حضور الطالب وحده؛ بقية الفصل تبقى «لم يُحصر» حتى استكمال الجولة واعتمادها.",
                    "Scan the student's card with the camera or type the code. A scan marks that student present only; the rest of the class stays «not recorded» until the round is approved.",
                ),
            ) {
                AttendanceDayRow(
                    label = lang.t("تاريخ الحضور", "Attendance date"),
                    day = day,
                    onPick = { day = it },
                    enabled = !store.saving,
                )
            }
        }
        item("code") {
            AttendanceSection(plain = true) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    OutlinedTextField(
                        value = code,
                        onValueChange = { code = it },
                        singleLine = true,
                        placeholder = { Text(lang.t("امسح أو أدخل رمز الباركود", "Scan or type the barcode")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { scope.launch { submit(code) } }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                PrimaryButton(
                    text = lang.t("تسجيل الحضور", "Record attendance"),
                    onClick = { scope.launch { submit(code) } },
                    enabled = !(store.saving || code.trim().isEmpty()),
                )
                SoftButton(
                    text = lang.t("تشغيل كاميرا الجوال", "Open the camera"),
                    onClick = { scanning = true },
                    tone = Tone.GREEN,
                    icon = Icons.Rounded.QrCodeScanner,
                    enabled = !store.saving,
                    modifier = Modifier.align(Alignment.CenterHorizontally),
                )
            }
        }
        if (store.saving) {
            item("busy") { AttendanceSection { AttendanceSpinner() } }
        }
        val shown = result
        if (shown != null) {
            item("result") {
                AttendanceSection {
                    val tone = if (shown.good) Tone.GREEN else Tone.RED
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (shown.good) Icons.Rounded.CheckCircle else Icons.Rounded.Error, contentDescription = null, tint = tone.ink, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(shown.text, style = Type.body, color = tone.ink)
                    }
                }
            }
        }
    }

    if (scanning) {
        FullSheet(onDismiss = { scanning = false }) {
            StudentCardScanner(
                title = lang.t("امسح بطاقة الطالب", "Scan the student's card"),
                onCode = { value ->
                    scanning = false
                    scope.launch { submit(value) }
                },
            )
        }
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

/** The scanner as a full-screen sheet (ScannerSheet on iOS): the camera, a frame to aim with, and a way out. */
@Composable
private fun StudentCardScanner(title: String, onCode: (String) -> Unit) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val close = LocalSheetClose.current
    var problem by remember { mutableStateOf<ScannerProblem?>(null) }
    var handled by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        val found = problem
        if (found == null) {
            CodeScannerView(
                onCode = { value ->
                    if (!handled) {
                        handled = true
                        onCode(value)
                    }
                },
                onProblem = { problem = it },
                modifier = Modifier.fillMaxSize(),
                studentCard = true,
            )
            Box(
                Modifier
                    .align(Alignment.Center)
                    .size(250.dp)
                    .border(3.dp, Color.White.copy(alpha = 0.9f), RoundedCornerShape(24.dp)),
            )
        } else {
            Column(
                Modifier.align(Alignment.Center).padding(30.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Icon(Icons.Rounded.CameraAlt, contentDescription = null, tint = Color.White, modifier = Modifier.size(40.dp))
                Text(scannerProblemText(found, lang), color = Color.White, textAlign = TextAlign.Center, style = Type.body)
                if (found == ScannerProblem.DENIED) {
                    SoftButton(
                        text = lang.t("فتح الإعدادات", "Open Settings"),
                        onClick = {
                            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                            runCatching { context.startActivity(intent) }
                        },
                        tone = Tone.GREEN,
                    )
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = Type.headline, color = Color.White, modifier = Modifier.weight(1f))
            Text(
                lang.t("إغلاق", "Close"),
                style = Type.headline,
                color = Color.White,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.2f))
                    .clickable { close?.invoke() }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
    }
}

private fun scannerProblemText(problem: ScannerProblem, lang: LanguageStore): String =
    if (problem == ScannerProblem.DENIED) {
        lang.t(
            "الكاميرا غير مسموحة لتطبيق خطوة. فعّلها من الإعدادات، أو اكتب الرمز يدويًا.",
            "The camera is not allowed for Khotwa. Turn it on in Settings, or type the code by hand.",
        )
    } else {
        lang.t("لا تتوفر كاميرا على هذا الجهاز. اكتب الرمز يدويًا.", "This device has no camera. Type the code by hand.")
    }
