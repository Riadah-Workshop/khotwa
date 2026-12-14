package com.riadah.khotwa.features.absence

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.IosShare
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** The types the file picker offers: a Noor student file as .xlsx or .csv (and the old .xls, which is refused with a hint). */
private val noorTypes = arrayOf(
    "text/csv",
    "text/comma-separated-values",
    "text/plain",
    "application/csv",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "application/octet-stream",
)

private const val XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/**
 * «التقرير»: the day's absent students (and the late ones when asked) in the layout of the Noor student file, as an Excel file to share.
 * A Noor student file can be chosen to fill the student-number column; it is read here and never sent anywhere.
 */
@Composable
fun AbsenceReportScreen(store: AbsenceStore) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listed = maxOf(0, store.reportRows.size - 1)
    val chooser = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        scope.launch { store.loadNoorFile(context, uri) }
    }

    LaunchedEffect(store.reportKey) { store.rebuildReport() }

    ScreenScaffold(title = lang.t("التقرير", "Report"), refresh = { store.load() }, spacing = 14) {
        val day = store.day
        val message = store.loadError
        if (day != null) {
            Text(DateText.long(day.day, lang.language), style = Type.subheadline, color = Brand.secondary)
            TileRow { modifier ->
                StatTile(day.counts.absent.toString(), lang.t("غائبون", "Absent"), modifier, Tone.RED, Icons.Rounded.Cancel)
                StatTile(day.counts.late.toString(), lang.t("متأخرون", "Late"), modifier, Tone.AMBER, Icons.Rounded.Schedule)
            }

            // The options.
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(lang.t("قائمة الغياب بصيغة نور", "The absence list in the Noor layout"), style = Type.headline, color = Brand.text)
                Text(
                    lang.t(
                        "ملف Excel بأعمدة ملف نور: رقم الطالب، الاسم، رقم الصف، الفصل، ثم الحالة والتاريخ، مرتبًا بالصف والفصل.",
                        "An Excel file with the columns of the Noor student file: student number, name, grade number, class, then status and date, sorted by grade and class.",
                    ),
                    style = Type.footnote,
                    color = Brand.secondary,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        lang.t("أضف أيضًا من حضر متأخرًا للفصول", "Also list those who arrived late to classes"),
                        style = Type.body,
                        color = Brand.text,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Switch(
                        checked = store.includeLate,
                        onCheckedChange = { store.includeLate = it },
                        colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid),
                    )
                }
            }

            // The Noor student file.
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(lang.t("أرقام الطلاب (اختياري)", "Student numbers (optional)"), style = Type.headline, color = Brand.text)
                Text(
                    lang.t(
                        "لا يحتفظ النظام برقم الطالب. اختر ملف طلاب نور (xlsx) ليُكمل العمود من الملف. يُقرأ على جهازك فقط ولا يُرفع.",
                        "The system keeps no student numbers. Choose the Noor student file (xlsx) to fill the column from it. It is read on your device only and never uploaded.",
                    ),
                    style = Type.footnote,
                    color = Brand.secondary,
                )
                val numbers = store.noor
                if (numbers != null) {
                    val students = numbers.rows.toString() + lang.t(" طالبًا في ", " students in ") + store.noorFileName
                    val found = lang.t(" • وُجد رقم ", " • a number for ") + store.matchedNumbers.toString() + lang.t(" من ", " of ") + listed.toString()
                    IconLine(Icons.Rounded.Verified, students + found, Type.subheadline, Tone.GREEN.ink)
                    if (numbers.ambiguous > 0) {
                        Text(
                            lang.t("بعض الأسماء تكررت في الفصل نفسه فتُركت أرقامها فارغة.", "Some names repeat in the same class, so their numbers are left empty."),
                            style = Type.footnote,
                            color = Brand.secondary,
                        )
                    }
                    SoftButton(lang.t("إزالة الملف", "Remove the file"), onClick = { store.clearNoorFile() }, tone = Tone.SLATE)
                } else {
                    SoftButton(
                        lang.t("اختيار ملف نور", "Choose the Noor file"),
                        onClick = { chooser.launch(noorTypes) },
                        tone = Tone.BLUE,
                        icon = Icons.Rounded.UploadFile,
                    )
                }
                store.noorProblem?.let { problem ->
                    IconLine(Icons.Rounded.Warning, problem, Type.footnote, Tone.RED.ink)
                }
            }

            // What the file holds.
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionHeader(title = lang.t("في الملف", "In the file"), detail = listed.toString())
                if (listed == 0) {
                    Text(lang.t("لا يوجد غائبون بعد.", "Nobody is marked absent yet."), style = Type.subheadline, color = Brand.secondary)
                }
                for (row in store.reportRows.drop(1)) {
                    PreviewLine(row)
                }
            }

            val file = store.reportFile
            if (file != null) {
                PrimaryButton(
                    lang.t("مشاركة ملف Excel", "Share the Excel file") + " (" + listed.toString() + ")",
                    onClick = { Share.shareFile(context, file.data, file.name, XLSX_TYPE) },
                    icon = Icons.Rounded.IosShare,
                )
            } else {
                PrimaryButton(lang.t("مشاركة ملف Excel", "Share the Excel file"), onClick = {}, enabled = false, icon = Icons.Rounded.IosShare)
            }
        } else if (message != null) {
            LoadFailure(message) { scope.launch { store.load() } }
        } else {
            Loading()
        }
    }
}

@Composable
private fun IconLine(icon: ImageVector, text: String, style: TextStyle, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, style = style, color = color)
    }
}

@Composable
private fun PreviewLine(row: List<String>) {
    val lang = LocalLang.current
    val name = if (row.size > 1) row[1] else ""
    val place = if (row.size > 5) row[4] + " • " + row[5] else ""
    val late = row.size > 6 && row[6] == NoorReport.lateText
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(name, style = Type.subheadlineBold, color = Brand.text)
            Text(place, style = Type.footnote, color = Brand.secondary)
        }
        Pill(if (late) lang.t("متأخر", "Late") else lang.t("غائب", "Absent"), if (late) Tone.AMBER else Tone.RED)
    }
}
