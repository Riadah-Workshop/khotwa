package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffStudent
import kotlinx.serialization.Serializable

/**
 * «دليل الطلاب»: adding a student, changing his details, archiving and restoring him.
 * The website's `studentSchema` in app/api/data/route.ts and the student form in app/dashboard.tsx are the source.
 */
object StudentDirectory {
    const val nameMin = 2
    const val nameMax = 150
    const val gradeMax = 50
    const val classMax = 50
    const val guardianMax = 150
    const val phoneMax = 30
    const val notesMax = 3000

    /** The website's rule for the number: digits, `+`, spaces, brackets and hyphens only (`/^[+\d\s()-]*$/`). */
    fun phoneAllowed(text: String): Boolean = text.all { character ->
        character.isWhitespace() || character in "+()-" || character in '0'..'9'
    }

    /** What is wrong with the student before anything is sent, in the language of the app; null when it can be saved. */
    fun problem(draft: StudentDraft, arabic: Boolean): String? {
        val name = draft.name.trim()
        if (name.length < nameMin || name.length > nameMax) {
            return if (arabic) "اكتب اسم الطالب (حرفان على الأقل)" else "Enter the student's name (at least 2 letters)"
        }
        val grade = draft.grade.trim()
        val classroom = draft.classroom.trim()
        if (grade.isEmpty() || classroom.isEmpty() || grade.length > gradeMax || classroom.length > classMax) {
            return if (arabic) "الصف والفصل مطلوبان" else "Grade and class are required"
        }
        val phone = GroupMessage.westernDigits(draft.phone).trim()
        if (phone.length > phoneMax || !phoneAllowed(phone)) {
            return if (arabic) "رقم ولي الأمر يقبل الأرقام والعلامات + ( ) - فقط" else "The parent's number accepts digits and + ( ) - only"
        }
        if (draft.guardian.trim().length > guardianMax || draft.notes.trim().length > notesMax) {
            return if (arabic) "النص أطول من المسموح" else "A text is longer than allowed"
        }
        return null
    }
}

/** What is sent for a student; a new student has no `id` key (nulls are not written). */
@Serializable
data class StudentPayload(
    val id: String? = null,
    val name: String,
    val grade: String,
    val classroom: String,
    val guardian: String,
    val phone: String,
    val notes: String,
)

@Serializable
data class ArchivePayload(val id: String, val active: Boolean)

/** A student being added (no id) or changed. Change a field with `copy(...)`. */
data class StudentDraft(
    val id: String? = null,
    val name: String = "",
    val grade: String = "",
    val classroom: String = "",
    val guardian: String = "",
    val phone: String = "",
    val notes: String = "",
) {
    constructor(student: StaffStudent) : this(
        id = student.id,
        name = student.name,
        grade = student.grade,
        classroom = student.classroom,
        guardian = student.guardian ?: "",
        phone = student.phone ?: "",
        notes = student.notes ?: "",
    )

    /** What is sent: text trimmed, the number with Latin digits (the route reads only those). */
    val payload: StudentPayload
        get() = StudentPayload(
            id = id,
            name = name.trim(),
            grade = grade.trim(),
            classroom = classroom.trim(),
            guardian = guardian.trim(),
            phone = GroupMessage.westernDigits(phone).trim(),
            notes = notes.trim(),
        )

    companion object {
        val blank = StudentDraft()
    }
}
