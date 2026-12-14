package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffStudent

/**
 * The notice being written: who it goes to, the kind, the title and the text. A plain value so the rules can be tested without a screen.
 * The website's app/inbox/student-composer.tsx is the source. A screen keeps it in state and stores a changed copy
 * (`draft.edited { toggle(id) }`), so every change is a new value.
 */
class NoticeDraft(arabic: Boolean) {
    var picked: Set<String> = emptySet()
    var query: String = ""
    var grade: String = ""
    var classroom: String = ""
    var category: String = "general"
    var important: Boolean = false
    var title: String = NoticeKinds.suggestedTitle("general", arabic)
        private set
    var titleSuggested: Boolean = true
        private set
    var body: String = ""
        private set

    /** A full copy (every field is a value, so nothing is shared). */
    fun copy(): NoticeDraft {
        val other = NoticeDraft(true)
        other.picked = picked
        other.query = query
        other.grade = grade
        other.classroom = classroom
        other.category = category
        other.important = important
        other.title = title
        other.titleSuggested = titleSuggested
        other.body = body
        return other
    }

    /** A copy with `change` applied: what a screen stores as the new state. */
    fun edited(change: NoticeDraft.() -> Unit): NoticeDraft = copy().apply(change)

    /** The kind changes; the suggested title follows it until Student Affairs writes his own. */
    fun choose(category: String, arabic: Boolean) {
        this.category = category
        if (titleSuggested || title.trim().isEmpty()) {
            title = NoticeKinds.suggestedTitle(category, arabic)
            titleSuggested = true
        }
    }

    fun writeTitle(title: String) {
        this.title = title.take(NoticeKinds.titleMax)
        titleSuggested = false
    }

    fun writeBody(body: String) {
        this.body = body.take(NoticeKinds.bodyMax)
    }

    fun toggle(id: String) {
        picked = if (picked.contains(id)) picked - id else picked + id
    }

    fun pick(students: List<StaffStudent>) {
        picked = picked + students.map { it.id }
    }

    fun clearPicked() {
        picked = emptySet()
    }

    /** A new grade resets the class (the classes belong to a grade). */
    fun choose(grade: String) {
        this.grade = grade
        classroom = ""
    }

    val tooMany: Boolean get() = picked.size > NoticeKinds.studentsMax

    val ready: Boolean
        get() = picked.isNotEmpty() && !tooMany && NoticeKinds.titleReady(title) && NoticeKinds.bodyReady(body)

    val priority: String get() = if (important) "important" else "normal"

    /** After a send that reached someone: the people, the text and the flag are cleared; the kind and title stay. */
    fun sentSomething() {
        picked = emptySet()
        body = ""
        important = false
    }

    /** The ids in a fixed order, so the same choice always makes the same request. */
    val ids: List<String> get() = picked.sorted()

    override fun equals(other: Any?): Boolean =
        other is NoticeDraft && other.picked == picked && other.query == query && other.grade == grade && other.classroom == classroom &&
            other.category == category && other.important == important && other.title == title &&
            other.titleSuggested == titleSuggested && other.body == body

    override fun hashCode(): Int = listOf(picked, query, grade, classroom, category, important, title, titleSuggested, body).hashCode()
}
