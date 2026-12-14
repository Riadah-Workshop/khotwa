package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffCase
import kotlinx.serialization.Serializable
import java.time.Instant

/**
 * A case being written (new, or an existing one being edited) before it is sent.
 * A value with the same changing functions as on iOS: a screen keeps it in state and changes a copy (`draft.edited { answer(k, v) }`),
 * so every change is a new value. `extra` is always replaced, never changed in place, so a plain `copy()` is a full copy.
 */
data class CaseDraft(
    var studentId: String = "",
    var type: String = CaseKinds.morningLate,
    var occurredAt: Instant = Instant.now(),
    var details: String = "",
    var action: String = "",
    var followStatus: String = "none",
    var extra: CaseValues = emptyMap(),
    /** Set when an existing case is being edited; `revision` is the one the screen was loaded with (the server refuses a stale one). */
    var editingID: String? = null,
    var revision: Int = 1,
) {
    val isEditing: Boolean get() = editingID != null

    /** A copy with `change` applied: what a screen stores as the new state. */
    fun edited(change: CaseDraft.() -> Unit): CaseDraft = copy().apply(change)

    /** Changes the kind: the answers of the old kind are dropped and the new kind starts as the website starts it. */
    fun start(type: String, schoolStart: String = CaseKinds.defaultSchoolStart, guardian: String = "", now: Instant = Instant.now()) {
        val clock = DateText.clock(now)
        this.type = type
        details = ""
        action = CaseKinds.defaultAction(type)
        followStatus = if (type == CaseKinds.incident) "open" else followStatus
        extra = when (type) {
            CaseKinds.morningLate -> mapOf("arrivalTime" to clock, "schoolStartTime" to schoolStart)
            CaseKinds.earlyLeave -> mapOf("exitTime" to clock)
            CaseKinds.visit -> if (guardian.isNotEmpty()) mapOf("visitTime" to clock, "visitorName" to guardian) else mapOf("visitTime" to clock)
            CaseKinds.lessonLate -> mapOf("lateTime" to clock, "entryTime" to clock)
            else -> emptyMap()
        }
    }

    /** Answers one box. In «behaviour violations» the chosen action is also the action text (unless it is «other», which is written out). */
    fun answer(key: String, value: String) {
        extra = if (value.isEmpty()) extra - key else extra + (key to value)
        if (type == CaseKinds.violation && key == "actionChoice") {
            action = if (value == "أخرى") "" else value
        }
    }

    /** The action as it will be saved. */
    val actionText: String
        get() {
            val choice = extra["actionChoice"]
            if (type == CaseKinds.violation && !choice.isNullOrEmpty() && choice != "أخرى") return choice
            return action.trim()
        }

    /** The details as they will be saved: what was written, or (for kinds with no free-text box) a summary of the answers. */
    val detailsText: String
        get() {
            if (CaseKinds.detailsFromFields(type)) return CaseKinds.summary(type, CaseKinds.cleaned(type, extra))
            return details.trim()
        }

    /** What is missing, in words, or null when the case can be sent. The same rules as the website's form and the server. */
    fun problem(lang: LanguageStore, now: Instant = Instant.now()): String? {
        if (studentId.isEmpty()) return lang.t("اختر الطالب", "Choose the student")
        if (occurredAt.toEpochMilli() - now.toEpochMilli() > 300_000L) {
            return lang.t("تاريخ الحالة لا يمكن أن يكون في المستقبل", "The case cannot be dated in the future")
        }
        CaseKinds.problem(type, extra, lang)?.let { return it }
        if (detailsText.isEmpty()) return lang.t("اكتب تفاصيل الحالة", "Write the details of the case")
        if (actionText.isEmpty()) return lang.t("اكتب الإجراء المتخذ", "Write the action taken")
        return null
    }

    val payload: CasePayload
        get() = CasePayload(
            id = editingID,
            revision = if (editingID == null) null else revision,
            studentId = studentId,
            type = type,
            occurredAt = DateText.iso(occurredAt),
            details = detailsText,
            action = actionText,
            extra = CaseKinds.cleaned(type, extra),
            followStatus = followStatus,
        )

    companion object {
        /** A new case with the website's starting values for its kind: times of day are «now», the usual action is already written. */
        fun new(
            studentID: String = "",
            type: String = CaseKinds.morningLate,
            schoolStart: String = CaseKinds.defaultSchoolStart,
            guardian: String = "",
            now: Instant = Instant.now(),
        ): CaseDraft {
            val draft = CaseDraft()
            draft.studentId = studentID
            draft.occurredAt = now
            draft.start(type = type, schoolStart = schoolStart, guardian = guardian, now = now)
            return draft
        }

        /** The draft of a saved case, ready to edit. */
        fun editing(saved: StaffCase): CaseDraft {
            val draft = CaseDraft()
            draft.studentId = saved.studentId
            draft.type = saved.type
            draft.occurredAt = DateText.instant(saved.occurredAt ?: "") ?: Instant.now()
            draft.details = saved.details ?: ""
            draft.action = saved.action ?: ""
            draft.followStatus = if ((saved.followStatus ?: "").isEmpty()) "none" else (saved.followStatus ?: "none")
            draft.extra = CaseKinds.values(fromJSON = saved.extra)
            draft.editingID = saved.id
            draft.revision = saved.revision ?: 1
            return draft
        }
    }
}

/** The body of `POST /api/data {op:"case"}` and `{op:"case-edit"}` (inside `data`). `id` and `revision` are left out for a new case. */
@Serializable
data class CasePayload(
    val id: String? = null,
    val revision: Int? = null,
    val studentId: String,
    val type: String,
    val occurredAt: String,
    val details: String,
    val action: String,
    val extra: Map<String, String>,
    val followStatus: String,
)

@Serializable
data class CaseSaved(val ok: Boolean? = null, val id: String? = null)

@Serializable
data class FollowPayload(val id: String, val status: String, val outcome: String)

@Serializable
data class ContactPayload(val caseId: String, val status: String, val message: String)
