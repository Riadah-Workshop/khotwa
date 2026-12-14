package com.riadah.khotwa.features.staff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/**
 * «مراجعة التسجيل الجماعي»: what will be written, for whom, before anything is sent. Opens inside a [com.riadah.khotwa.ui.FullSheet]
 * whose dismiss does nothing while the group is being saved.
 *
 * @param names the names of the chosen students, in the order they were chosen.
 * @param onSaved called when the group was saved.
 */
@Composable
fun BatchReviewSheet(staff: StaffStore, draft: BatchCaseDraft, names: List<String>, onSaved: (BatchOutcome) -> Unit) {
    val lang = LocalLang.current
    val dismiss = LocalSheetClose.current
    val scope = rememberCoroutineScope()

    fun cancel() {
        if (staff.saving) return
        staff.actionError = null
        dismiss?.invoke()
    }

    fun confirm() {
        val ready = draft
        scope.launch {
            val outcome = staff.saveBatch(ready)
            if (outcome != null) {
                onSaved(outcome)
                dismiss?.invoke()
            }
        }
    }

    val summaryText = names.size.toString() + " " + lang.t("طالب", "students") + " • " + draft.day + " " + DateText.clock(draft.shared.occurredAt)
    val kindText = lang.t("نوع الحالة", "Kind of case") + ": " + CaseKinds.typeName(draft.type, lang)
    val answersText = CaseKinds.summary(draft.type, CaseKinds.cleaned(draft.type, draft.shared.extra))
    val followText = if (draft.shared.followStatus == "open") {
        lang.t("تحتاج إلى متابعة", "Needs follow-up")
    } else {
        lang.t("لا تحتاج إلى متابعة", "No follow-up needed")
    }

    ScreenScaffold(title = lang.t("مراجعة التسجيل الجماعي", "Review group entry")) {
        // MARK: Summary
        Column(Modifier.groupCard().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(summaryText, style = Type.subheadlineBold, color = Brand.text)
            Text(kindText, style = Type.subheadline, color = Brand.text)
            if (answersText.isNotEmpty()) Text(answersText, style = Type.subheadline, color = Brand.secondary)
            val details = draft.shared.details.trim()
            if (!CaseKinds.detailsFromFields(draft.type) && details.isNotEmpty()) {
                Text(details, style = Type.subheadline, color = Brand.text)
            }
            Text(lang.t("الإجراء", "Action") + ": " + draft.shared.actionText, style = Type.subheadline, color = Brand.text)
            Text(followText, style = Type.footnote, color = Brand.secondary)
        }

        // MARK: Names
        Column {
            GroupCaption(lang.t("الطلاب", "Students"))
            Column(Modifier.groupCard()) {
                names.forEachIndexed { index, name ->
                    if (index > 0) RowDivider()
                    Text(name, style = Type.subheadline, color = Brand.text, modifier = Modifier.padding(horizontal = 16.dp, vertical = 11.dp))
                }
            }
        }

        // MARK: Note
        Text(
            lang.t(
                "سيُحفظ لكل طالب سجل مستقل بالبيانات المشتركة أعلاه. تحقق من تطابق السبب وبيانات المستلم أو الزائر مع جميع الطلاب المحددين قبل التأكيد.",
                "A separate record will be saved for each student using the shared details above. Check that the reason and recipient or visitor details apply to every selected student before confirming.",
            ),
            style = Type.footnote,
            color = Brand.secondary,
            modifier = Modifier.groupCard().padding(16.dp),
        )

        // MARK: Action
        if (staff.saving) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                PrimaryButton(text = lang.t("تأكيد تسجيل المجموعة", "Confirm group entry"), onClick = { confirm() })
                SoftButton(
                    text = lang.t("إلغاء", "Cancel"),
                    onClick = { cancel() },
                    modifier = Modifier.fillMaxWidth(),
                    tone = Tone.SLATE,
                )
            }
        }
    }

    ErrorAlert(
        message = staff.actionError,
        onDismiss = { staff.actionError = null },
        title = lang.t("تعذر تسجيل المجموعة", "Could not save the group entry"),
    )
}
