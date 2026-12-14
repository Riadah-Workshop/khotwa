package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffCase
import com.riadah.khotwa.core.StaffStudent
import kotlinx.serialization.Serializable
import java.text.Collator
import java.time.Instant
import java.util.Locale
import java.util.UUID

/**
 * «التسجيل الجماعي»: one case, written once, saved for many students (one record each).
 * The website's lib/batch-late.ts, app/batch-late.tsx and the `case-batch` operation of app/api/data/route.ts are the source.
 */
object BatchCases {
    /** Students in one go (the server refuses more). */
    const val studentsMax: Int = 200

    /** Every kind but incidents, which are written one student at a time. */
    val types: List<String>
        get() = CaseKinds.types.filter { it != CaseKinds.incident }

    /** The action written in the box by default for a group (plural wording, as on the website). */
    fun defaultAction(type: String): String = when (type) {
        CaseKinds.morningLate -> "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم"
        CaseKinds.lessonLate -> "تسجيل التأخر والسماح للطلاب بدخول الحصة"
        CaseKinds.earlyLeave -> "اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور"
        else -> ""
    }

    /** Students for the list: active ones of the chosen grade and class whose name has what was typed, grade, then class, then name (Arabic order). */
    fun visible(students: List<StaffStudent>, grade: String, classroom: String, query: String): List<StaffStudent> {
        val words = query.trim()
        val found = students.filter { student ->
            when {
                (student.active ?: 1) == 0 -> false
                grade.isNotEmpty() && student.grade != grade -> false
                classroom.isNotEmpty() && student.classroom != classroom -> false
                else -> words.isEmpty() || student.name.contains(words)
            }
        }
        // sortedWith is stable, so equal students keep the order they came in (the Swift code compares the offsets).
        return found.sortedWith { first, second ->
            val byGrade = arabicOrder(first.grade, second.grade)
            if (byGrade != 0) return@sortedWith byGrade
            val byClass = arabicOrder(first.classroom, second.classroom)
            if (byClass != 0) return@sortedWith byClass
            arabicOrder(first.name, second.name)
        }
    }

    private val arabic: Collator = Collator.getInstance(Locale.forLanguageTag("ar"))

    /** Arabic dictionary order, as JavaScript's `localeCompare(…, 'ar')`: below zero when `a` comes first, zero when the same. */
    fun arabicOrder(a: String, b: String): Int = synchronized(arabic) { arabic.compare(a, b) }

    /**
     * Students who already have a morning-late case on that day (that kind is written once a day; the server skips them anyway).
     * Other kinds can repeat, so nobody is marked for them.
     */
    fun alreadyLate(cases: List<StaffCase>, type: String, day: String): Set<String> {
        if (type != CaseKinds.morningLate) return emptySet()
        val out = HashSet<String>()
        for (saved in cases) {
            if (!saved.isDeleted && saved.type == CaseKinds.morningLate && DateText.riyadhDay(saved.occurredAt ?: "") == day) {
                out.add(saved.studentId)
            }
        }
        return out
    }

    /** «Select the shown students who are not recorded yet»: they are added after the ones already chosen, never past the limit. */
    fun adding(ids: List<String>, shown: List<StaffStudent>, already: Set<String>, limit: Int = studentsMax): List<String> {
        val out = ids.toMutableList()
        val seen = ids.toMutableSet()
        for (student in shown) {
            if (already.contains(student.id) || seen.contains(student.id)) continue
            seen.add(student.id)
            out.add(student.id)
        }
        return out.take(limit)
    }

    /** One tap on a student: chosen ones are dropped; a new one is added unless already recorded or the limit is reached. */
    fun toggled(ids: List<String>, id: String, already: Set<String>, limit: Int = studentsMax): List<String> {
        if (ids.contains(id)) return ids.filter { it != id }
        if (already.contains(id) || ids.size >= limit) return ids
        return ids + id
    }

    /** Can this student be ticked now? */
    fun canPick(ids: List<String>, id: String, already: Set<String>, limit: Int = studentsMax): Boolean =
        ids.contains(id) || (!already.contains(id) && ids.size < limit)

    /** «N students recorded» and, when some were left out, how many. */
    fun resultLine(saved: Int, skipped: Int, lang: LanguageStore): String {
        val noun = lang.t("طالب", if (saved == 1) "student" else "students")
        var text = lang.t("تم تسجيل", "Recorded") + ": " + saved + " " + noun
        if (skipped > 0) {
            text += " • " + lang.t("تم تجاوز الطلاب المسجلين مسبقًا", "Previously recorded students skipped") + ": " + skipped
        }
        return text
    }

    /** The list to share after saving: the kind, the day and one line per student. */
    fun listText(type: String, day: String, students: List<StaffStudent>, lang: LanguageStore): String {
        val lines = mutableListOf(CaseKinds.typeName(type, lang) + " — " + day)
        students.forEachIndexed { index, student ->
            lines.add((index + 1).toString() + ". " + student.name + " — " + student.grade + " / " + student.classroom)
        }
        return lines.joinToString("\n")
    }
}

/**
 * The group being written: the shared case (kind, time, answers, details, action, follow-up), the students, and the request's own id.
 * A Swift struct: change a copy made by [edited] and hand it back, so Compose sees a new value.
 */
data class BatchCaseDraft(
    var shared: CaseDraft,
    var studentIds: List<String> = emptyList(),
    /**
     * One id for one attempt: the server derives each record's id from it, so sending the same request again never records anyone twice.
     * It changes only after a save worked.
     */
    var requestId: String,
) {
    /** A copy (the shared case copied too) with `change` applied. */
    fun edited(change: BatchCaseDraft.() -> Unit): BatchCaseDraft = copy(shared = shared.copy()).apply(change)

    val type: String get() = shared.type

    /** Another kind: its boxes start empty (times of day «now»), the action is the group wording, and the students are cleared, as on the website. */
    fun start(type: String, schoolStart: String = CaseKinds.defaultSchoolStart, now: Instant = Instant.now()) {
        if (type == shared.type) return
        shared.start(type = type, schoolStart = schoolStart, guardian = "", now = now)
        shared.action = BatchCases.defaultAction(type)
        studentIds = emptyList()
    }

    /** Another day or time: the students are cleared (who is already recorded depends on the day). */
    fun move(to: Instant) {
        if (to == shared.occurredAt) return
        shared.occurredAt = to
        studentIds = emptyList()
    }

    /** A save worked: the next group starts with no students and a new request id. */
    fun finish() {
        studentIds = emptyList()
        requestId = makeRequestID()
    }

    /** The day of the chosen time, in Riyadh. */
    val day: String get() = DateText.day(shared.occurredAt)

    /** What is missing, in words, or null when the group can be reviewed. */
    fun problem(lang: LanguageStore, now: Instant = Instant.now()): String? {
        if (studentIds.isEmpty()) return lang.t("حدد الطلاب أولًا", "Select students first")
        if (shared.occurredAt.toEpochMilli() - now.toEpochMilli() > 300_000L) {
            return lang.t("تاريخ الحالة لا يمكن أن يكون في المستقبل", "The case cannot be dated in the future")
        }
        val message = CaseKinds.problem(shared.type, shared.extra, lang)
        if (message != null) return message
        if (shared.detailsText.isEmpty()) return lang.t("اكتب تفاصيل الحالة", "Write the details of the case")
        if (shared.actionText.isEmpty()) return lang.t("اكتب الإجراء المتخذ", "Write the action taken")
        return null
    }

    val payload: BatchCasePayload
        get() = BatchCasePayload(
            requestId = requestId,
            studentIds = studentIds,
            type = shared.type,
            occurredAt = DateText.iso(shared.occurredAt),
            extra = CaseKinds.cleaned(shared.type, shared.extra),
            details = if (CaseKinds.detailsFromFields(shared.type)) "" else shared.details.trim(),
            action = shared.actionText,
            followStatus = shared.followStatus,
        )

    companion object {
        fun new(
            type: String = CaseKinds.morningLate,
            schoolStart: String = CaseKinds.defaultSchoolStart,
            now: Instant = Instant.now(),
            requestId: String = makeRequestID(),
        ): BatchCaseDraft {
            val shared = CaseDraft.new(type = type, schoolStart = schoolStart, now = now)
            shared.action = BatchCases.defaultAction(type)
            return BatchCaseDraft(shared = shared, studentIds = emptyList(), requestId = requestId)
        }

        fun makeRequestID(): String = UUID.randomUUID().toString().lowercase(Locale.ROOT)
    }
}

/** The body of `POST /api/data {op:"case-batch"}`. For kinds whose details come from their boxes `details` is empty and the server writes the summary. */
@Serializable
data class BatchCasePayload(
    val requestId: String,
    val studentIds: List<String>,
    val type: String,
    val occurredAt: String,
    val extra: Map<String, String>,
    val details: String,
    val action: String,
    val followStatus: String,
)

/** What a group save brought back: the records written, how many students were left out and who. */
data class BatchOutcome(val saved: List<StaffCase>, val skipped: Int, val skippedNames: List<String>)
