package com.riadah.khotwa.features.staff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Share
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
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * «التسجيل الجماعي»: write one case once (late, early leave, a note…) and record it for many students in one go.
 * Same rules as the website's batch form; the group is reviewed before it is saved.
 */
@Composable
fun BatchCasesScreen(staff: StaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) { if (staff.data == null) staff.load() }

    if (staff.data != null) {
        BatchCasesForm(staff)
    } else {
        PageFrame(title = lang.t("التسجيل الجماعي", "Group case entry")) {
            val failure = staff.loadError
            if (failure != null) {
                LoadFailure(message = failure, retry = { scope.launch { staff.load() } })
            } else {
                Loading()
            }
        }
    }
}

@Composable
private fun BatchCasesForm(staff: StaffStore) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val navigator = LocalNavigator.current
    var draft by remember { mutableStateOf(BatchCaseDraft.new(schoolStart = staff.schoolStart)) }
    var problem by remember { mutableStateOf<String?>(null) }
    var reviewing by remember { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<BatchOutcome?>(null) }
    // What the last saved group was, kept for the shared list.
    var savedType by remember { mutableStateOf("") }
    var savedDay by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { staff.actionError = null }

    // `.onChange(of: draft)`: any change hides the last problem line.
    fun update(next: BatchCaseDraft) {
        if (next != draft) problem = null
        draft = next
    }

    fun chosenNames(): List<String> = draft.studentIds.mapNotNull { staff.student(it)?.name }

    fun review() {
        problem = draft.problem(lang)
        if (problem != null) return
        staff.actionError = null
        reviewing = true
    }

    fun saved(done: BatchOutcome) {
        savedType = draft.type
        savedDay = draft.day
        outcome = done
        update(draft.edited { finish() })
    }

    ScreenScaffold(title = lang.t("التسجيل الجماعي", "Group case entry")) {
        // MARK: Intro
        Text(
            lang.t(
                "اختر الطلاب؛ تُطبّق البيانات المشتركة على الطلاب المحددين، ويُحفظ لكل طالب سجل مستقل.",
                "Select students to apply shared details. Each receives a separate record.",
            ),
            style = Type.subheadline,
            color = Brand.text,
            modifier = Modifier.groupCard().padding(16.dp),
        )

        // MARK: Result
        val done = outcome
        if (done != null) {
            Column(Modifier.groupCard().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(BatchCases.resultLine(saved = done.saved.size, skipped = done.skipped, lang = lang), style = Type.subheadlineBold, color = Tone.GREEN.ink)
                }
                if (done.skippedNames.isNotEmpty()) {
                    Text(done.skippedNames.joinToString("، "), style = Type.footnote, color = Brand.secondary)
                }
                if (done.saved.isNotEmpty()) {
                    SoftButton(
                        text = lang.t("مشاركة قائمة الطلاب", "Share the list of students"),
                        onClick = {
                            val students = done.saved.mapNotNull { staff.student(it.studentId) }
                            Share.shareText(context, BatchCases.listText(type = savedType, day = savedDay, students = students, lang = lang))
                        },
                        tone = Tone.GREEN,
                        icon = Icons.Rounded.Share,
                    )
                }
            }
        }

        // MARK: Shared details
        CaseSection(header = lang.t("البيانات المشتركة", "Shared details")) {
            CaseDateTimeRow(
                label = lang.t("التاريخ والوقت — الرياض *", "Date and time — Riyadh *"),
                value = draft.shared.occurredAt,
                onChange = { moment -> update(draft.edited { move(to = moment) }) },
                latest = Instant.now(),
            )
            RowDivider()
            CaseMenuPicker(
                label = lang.t("نوع الحالة *", "Kind of case *"),
                options = BatchCases.types.map { it to CaseKinds.typeName(it, lang) },
                selection = draft.type,
                onSelect = { type -> update(draft.edited { start(type = type, schoolStart = staff.schoolStart) }) },
            )
            RowDivider()
            CaseMenuPicker(
                label = lang.t("المتابعة", "Follow-up"),
                options = listOf(
                    "none" to lang.t("لا تحتاج إلى متابعة", "No follow-up needed"),
                    "open" to lang.t("تحتاج إلى متابعة", "Needs follow-up"),
                ),
                selection = draft.shared.followStatus,
                onSelect = { status -> update(draft.edited { shared.followStatus = status }) },
            )
        }

        // MARK: Answers
        if (CaseKinds.fields(draft.type).isNotEmpty()) {
            CaseSection(header = CaseKinds.typeName(draft.type, lang)) {
                CaseAnswerRows(draft = draft.shared, onDraftChange = { next -> update(draft.edited { shared = next }) })
            }
        }

        // MARK: Written
        if (!CaseKinds.detailsFromFields(draft.type)) {
            CaseSection(header = lang.t("تفاصيل الحالة للمجموعة *", "Shared case details *"), footer = "${draft.shared.details.length} / 3000") {
                CaseTextArea(
                    value = draft.shared.details,
                    onValueChange = { text -> update(draft.edited { shared.details = text }) },
                    minHeight = 90,
                    limit = 3000,
                )
            }
        }
        if (draft.type != CaseKinds.violation || draft.shared.extra["actionChoice"] == "أخرى") {
            CaseSection(header = lang.t("الإجراء المتخذ *", "Action taken *"), footer = "${draft.shared.action.length} / 3000") {
                CaseTextArea(
                    value = draft.shared.action,
                    onValueChange = { text -> update(draft.edited { shared.action = text }) },
                    minHeight = 70,
                    limit = 3000,
                )
            }
        }

        // MARK: Students
        CaseSection(header = lang.t("الطلاب", "Students")) {
            val names = chosenNames()
            val title = draft.studentIds.size.toString() + " " + lang.t("طالب محدد", "students chosen")
            // The first names of the group, «and N more» after the third.
            val first = names.take(3).joinToString("، ")
            val preview = if (names.size > 3) {
                first + " " + lang.t("و", "and") + " " + (names.size - 3) + " " + lang.t("آخرين", "more")
            } else {
                first
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable {
                        navigator?.push {
                            StudentMultiPicker(
                                staff,
                                BatchCases.studentsMax,
                                BatchCases.alreadyLate(staff.allCases, type = draft.type, day = draft.day),
                                lang.t("مسجل بالتأخر اليوم المحدد", "Lateness already recorded on this date"),
                                lang.t("تحديد الطلاب المعروضين غير المسجلين", "Select displayed students not yet recorded"),
                                lang.t("يمكن تحديد حتى 200 طالب في العملية الواحدة.", "Select up to 200 students per operation."),
                                draft.studentIds,
                                { ids -> update(draft.edited { studentIds = ids }) },
                            )
                        }
                    }
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(title, style = Type.headline, color = Brand.text)
                    if (preview.isEmpty()) {
                        Text(lang.t("اختر الطلاب", "Choose the students"), style = Type.footnote, color = Brand.secondary)
                    } else {
                        Text(preview, style = Type.footnote, color = Brand.secondary, maxLines = 2)
                    }
                }
                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
            }
        }

        // MARK: Footer
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val text = problem
            if (text != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Error, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(text, style = Type.footnote, color = Tone.RED.ink)
                }
            }
            PrimaryButton(
                text = lang.t("مراجعة وحفظ المجموعة", "Review and save the group"),
                onClick = { review() },
                enabled = !staff.saving,
            )
        }
    }

    if (reviewing) {
        // `.interactiveDismissDisabled(staff.saving)`: Close and Back do nothing while the group is being saved.
        FullSheet(onDismiss = {
            if (!staff.saving) {
                staff.actionError = null
                reviewing = false
            }
        }) {
            BatchReviewSheet(staff = staff, draft = draft, names = chosenNames(), onSaved = { result -> saved(result) })
        }
    }
}
