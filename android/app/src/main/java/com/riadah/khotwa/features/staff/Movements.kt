package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffMovement
import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Tone
import java.util.UUID

/**
 * «القبول والنقل»: the website's lib/student-movements.ts and app/student-movements.tsx are the source.
 * A request to admit a new student, or to move a student to or from another school, with a follow-up checklist.
 */
object Movements {
    val kinds: List<String> = listOf("admission", "incoming", "outgoing")
    val statuses: List<String> = listOf("new", "progress", "completed", "cancelled")
    val checks: List<String> = listOf("documents", "official", "file", "family")
    const val nameMin = 2
    const val nameMax = 150
    const val gradeMax = 50
    const val schoolMax = 200
    const val responsibleMax = 150
    const val notesMax = 3000
    /** Students offered in the «link a student» list. */
    const val matchesMax = 40
    const val firstDay = "2020-01-01"
    const val lastDay = "2100-12-31"

    fun kindName(kind: String, lang: LanguageStore): String = when (kind) {
        "admission" -> lang.t("قبول طالب جديد", "New admission")
        "incoming" -> lang.t("نقل إلى المدرسة", "Transfer in")
        "outgoing" -> lang.t("نقل من المدرسة", "Transfer out")
        else -> kind
    }

    fun statusName(status: String, lang: LanguageStore): String = when (status) {
        "new" -> lang.t("جديد", "New")
        "progress" -> lang.t("قيد الإجراء", "In progress")
        "completed" -> lang.t("مكتمل", "Completed")
        "cancelled" -> lang.t("ملغى", "Cancelled")
        else -> status
    }

    fun checkName(check: String, lang: LanguageStore): String = when (check) {
        "documents" -> lang.t("مراجعة المستندات المطلوبة", "Review required documents")
        "official" -> lang.t("التحقق من إتمام الإجراء الرسمي", "Verify official processing")
        "file" -> lang.t("استلام / تسليم ملف الطالب", "Receive / hand over student file")
        "family" -> lang.t("إبلاغ ولي الأمر بالنتيجة", "Inform the parent of the outcome")
        else -> check
    }

    fun tone(status: String): Tone = when (status) {
        "new" -> Tone.BLUE
        "progress" -> Tone.AMBER
        "completed" -> Tone.GREEN
        else -> Tone.SLATE
    }

    /** The label of the «other school» field depends on the direction of the move. */
    fun schoolLabel(kind: String, lang: LanguageStore): String =
        if (kind == "incoming") lang.t("المدرسة المنقول منها", "Previous school") else lang.t("المدرسة المنقول إليها", "Destination school")

    // MARK: The list

    /** The requests of one kind and status whose name, grade, class or school holds the typed words. `""` means all. */
    fun filtered(rows: List<StaffMovement>, kind: String, status: String, query: String): List<StaffMovement> {
        val words = query.trim()
        return rows.filter { row ->
            if (kind.isNotEmpty() && row.kind != kind) return@filter false
            if (status.isNotEmpty() && row.status != status) return@filter false
            if (words.isEmpty()) return@filter true
            val text = listOf(row.name, row.grade, row.classroom, row.school).joinToString(" ")
            text.contains(words)
        }
    }

    fun count(rows: List<StaffMovement>, status: String): Int = rows.count { it.status == status }

    /** The directory students offered for linking: name, grade and class hold the typed words; the first 40. */
    fun matches(students: List<StaffStudent>, words: String): List<StaffStudent> {
        val typed = words.trim()
        val found = mutableListOf<StaffStudent>()
        for (student in students) {
            val text = student.name + " " + student.grade + " " + student.classroom
            if (typed.isEmpty() || text.contains(typed)) found.add(student)
            if (found.size == matchesMax) break
        }
        return found
    }

    // MARK: The rules

    /** `YYYY-MM-DD`, a real day between 2020 and 2100 (the website's `schoolDate`). */
    fun validDay(text: String): Boolean {
        if (text.length != 10 || text < firstDay || text > lastDay) return false
        val parts = text.split("-")
        if (parts.size != 3 || parts[0].length != 4 || parts[1].length != 2 || parts[2].length != 2) return false
        if (!text.all { it == '-' || it in '0'..'9' }) return false
        val date = DateText.dateFromDay(text) ?: return false
        return DateText.day(date) == text
    }

    /**
     * What is wrong with the request, in the language of the app, before anything is sent; null when it can be saved.
     * The server checks the same rules and stays the judge.
     */
    fun problem(draft: MovementDraft, arabic: Boolean): String? {
        val name = draft.name.trim()
        if (name.length < nameMin || name.length > nameMax) {
            return if (arabic) "راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق." else "Check the student name, the other school, the date and the checklist."
        }
        if (!validDay(draft.date)) return if (arabic) "راجع التاريخ" else "Check the date"
        if (draft.kind != "admission" && draft.school.trim().isEmpty()) return if (arabic) "حدد المدرسة الأخرى" else "Name the other school"
        if (draft.kind == "outgoing" && draft.studentId.isEmpty()) {
            return if (arabic) "اختر الطالب من دليل خطوة" else "Select the student from the Khotwa directory"
        }
        if (draft.status == "completed" && checks.any { it !in draft.checks }) {
            return if (arabic) "أكمل قائمة التحقق قبل إغلاق الطلب" else "Complete the checklist before closing the request"
        }
        if (draft.grade.trim().length > gradeMax || draft.classroom.trim().length > gradeMax || draft.school.trim().length > schoolMax ||
            draft.responsible.trim().length > responsibleMax || draft.notes.trim().length > notesMax
        ) {
            return if (arabic) "راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق." else "Check the student name, the other school, the date and the checklist."
        }
        return null
    }

    // MARK: Sharing

    /** The list as plain text to share (the website prints the same columns). */
    fun report(list: List<StaffMovement>, school: String, today: String, lang: LanguageStore): String {
        val lines = mutableListOf<String>()
        if (school.trim().isNotEmpty()) lines.add(school.trim())
        lines.add(lang.t("سجل القبول والنقل", "Admissions and transfers"))
        lines.add(today + " · " + list.size.toString() + " " + lang.t("طلب", "requests"))
        for (row in list) {
            lines.add("")
            val place = (row.grade + " " + row.classroom).trim()
            lines.add(row.name + " — " + place)
            lines.add(kindName(row.kind, lang) + " · " + row.date + " · " + statusName(row.status, lang))
            if (row.school.isNotEmpty()) lines.add(row.school)
            if (row.responsible.isNotEmpty()) lines.add(row.responsible)
            if (row.notes.isNotEmpty()) lines.add(row.notes)
            if (list.size == 1) {
                for (check in checks) lines.add((if (check in row.checks) "✓ " else "□ ") + checkName(check, lang))
            }
        }
        lines.add("")
        lines.add(lang.t("سجل متابعة داخلي — لا يُعد موافقة نقل رسمية.", "Internal tracking record — not an official transfer approval."))
        return lines.joinToString("\n")
    }
}

/**
 * A request being written or changed. The saved row is sent whole, with the revision it was read at.
 * In a screen it is held as Compose state and changed with `copy(...)` (or a copy then [link] / [toggle]), so every change redraws.
 */
data class MovementDraft(
    var id: String,
    var revision: Int,
    var studentId: String,
    var name: String,
    var grade: String,
    var classroom: String,
    var kind: String,
    var date: String,
    var school: String,
    var responsible: String,
    var status: String,
    var checks: List<String>,
    var notes: String,
) {
    constructor(row: StaffMovement) : this(
        id = row.id,
        revision = row.revision,
        studentId = row.studentId,
        name = row.name,
        grade = row.grade,
        classroom = row.classroom,
        kind = row.kind,
        date = row.date,
        school = row.school,
        responsible = row.responsible,
        status = row.status,
        checks = row.checks,
        notes = row.notes,
    )

    /** What is sent: the text fields trimmed, the checks in the website's order. */
    val row: StaffMovement
        get() {
            val done = Movements.checks.filter { it in checks }
            return StaffMovement(
                id = id,
                revision = revision,
                studentId = studentId,
                name = name.trim(),
                grade = grade.trim(),
                classroom = classroom.trim(),
                kind = kind,
                date = date,
                school = school.trim(),
                responsible = responsible.trim(),
                status = status,
                checks = done,
                notes = notes.trim(),
            )
        }

    /** Links a directory student (name, grade and class come from the directory) or clears the link. */
    fun link(student: StaffStudent?) {
        if (student != null) {
            studentId = student.id
            name = student.name
            grade = student.grade
            classroom = student.classroom
        } else {
            studentId = ""
            name = ""
            grade = ""
            classroom = ""
        }
    }

    fun toggle(check: String) {
        checks = if (check in checks) checks.filter { it != check } else checks + check
    }

    companion object {
        /** A new request: new status, today (Riyadh), the agent as the responsible person. */
        fun new(kind: String, responsible: String, today: String): MovementDraft = MovementDraft(
            id = UUID.randomUUID().toString().lowercase(),
            revision = 0,
            studentId = "",
            name = "",
            grade = "",
            classroom = "",
            kind = kind,
            date = today,
            school = "",
            responsible = responsible,
            status = "new",
            checks = emptyList(),
            notes = "",
        )
    }
}
