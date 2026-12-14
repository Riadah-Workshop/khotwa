package com.riadah.khotwa.ui

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Checklist
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.ui.graphics.vector.ImageVector
import com.riadah.khotwa.core.AppRole
import com.riadah.khotwa.core.LanguageStore

// Words, colours and icons for the statuses the server uses (Features/Common/Style.swift and RoleStyle in ChooseAccountView.swift).

object AttendanceStyle {
    fun label(status: String, lang: LanguageStore): String = when (status) {
        "present" -> lang.t("حاضر", "Present")
        "late" -> lang.t("متأخر", "Late")
        "absent" -> lang.t("غائب", "Absent")
        "unmarked" -> lang.t("لم يُسجَّل", "Not recorded")
        else -> status
    }

    fun tone(status: String): Tone = when (status) {
        "present" -> Tone.GREEN
        "late" -> Tone.AMBER
        "absent" -> Tone.RED
        else -> Tone.SLATE
    }

    fun icon(status: String): ImageVector = when (status) {
        "present" -> Icons.Rounded.CheckCircle
        "late" -> Icons.Rounded.Schedule
        "absent" -> Icons.Rounded.Cancel
        else -> Icons.Rounded.RadioButtonUnchecked
    }
}

object LeaveStyle {
    fun label(status: String, lang: LanguageStore): String = when (status) {
        "pending" -> lang.t("بانتظار الرد", "Waiting for a reply")
        "approved" -> lang.t("تمت الموافقة", "Approved")
        "declined" -> lang.t("مرفوض", "Declined")
        "cancelled" -> lang.t("ملغي", "Cancelled")
        else -> status
    }

    fun tone(status: String): Tone = when (status) {
        "pending" -> Tone.AMBER
        "approved" -> Tone.GREEN
        "declined" -> Tone.RED
        else -> Tone.SLATE
    }

    fun icon(status: String): ImageVector = when (status) {
        "pending" -> Icons.Rounded.HourglassTop
        "approved" -> Icons.Rounded.Check
        "declined" -> Icons.Rounded.Close
        else -> Icons.Rounded.Remove
    }
}

object FollowStyle {
    /** The follow-up state of a case: only the two states a parent needs are named; anything else shows nothing. */
    fun pill(status: String?, lang: LanguageStore): Pair<String, Tone>? = when (status ?: "") {
        "open" -> lang.t("قيد المتابعة", "Being followed up") to Tone.AMBER
        "closed", "done" -> lang.t("مغلقة", "Closed") to Tone.GREEN
        else -> null
    }
}

/** The colour and icon of each kind of account. */
object RoleStyle {
    fun icon(role: AppRole): ImageVector = when (role) {
        AppRole.PARENT -> Icons.Rounded.FamilyRestroom
        AppRole.MANAGER -> Icons.Rounded.BarChart
        AppRole.DEPUTY -> Icons.Rounded.Badge
        AppRole.ABSENCE_OFFICER -> Icons.Rounded.Checklist
        AppRole.FUSHATI_ADMIN, AppRole.FUSHATI_AGENT -> Icons.Rounded.LocalCafe
        AppRole.MAIN_ADMIN -> Icons.Rounded.Settings
        AppRole.UNKNOWN -> Icons.Rounded.Person
    }

    fun tone(role: AppRole): Tone = when (role) {
        AppRole.PARENT -> Tone.TEAL
        AppRole.MANAGER -> Tone.BLUE
        AppRole.DEPUTY -> Tone.GREEN
        AppRole.ABSENCE_OFFICER -> Tone.RED
        AppRole.FUSHATI_ADMIN, AppRole.FUSHATI_AGENT -> Tone.AMBER
        AppRole.MAIN_ADMIN -> Tone.VIOLET
        AppRole.UNKNOWN -> Tone.SLATE
    }

    fun label(role: AppRole, lang: LanguageStore): String = when (role) {
        AppRole.PARENT -> lang.t("ولي أمر", "Parent")
        AppRole.MANAGER -> lang.t("مدير المدرسة", "School manager")
        AppRole.DEPUTY -> lang.t("وكيل شؤون الطلاب", "Student Affairs Agent")
        AppRole.ABSENCE_OFFICER -> lang.t("مسؤول الغياب", "Absence officer")
        AppRole.FUSHATI_ADMIN -> lang.t("مدير فسحتي", "Fushati manager")
        AppRole.FUSHATI_AGENT -> lang.t("موظف فسحتي", "Fushati staff")
        AppRole.MAIN_ADMIN -> lang.t("مدير النظام", "System administrator")
        AppRole.UNKNOWN -> lang.t("حساب", "Account")
    }
}
