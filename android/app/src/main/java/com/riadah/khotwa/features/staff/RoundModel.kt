package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffRound

/**
 * What is being written in the «attendance round» screen: which class and day, every student's mark, and whether it was saved.
 * The data itself stays in StaffStore; this keeps the unsaved draft, as the website's panel does.
 */
class RoundModel {
    var date: String by mutableStateOf(DateText.today())
    var grade: String by mutableStateOf("")
    var classroom: String by mutableStateOf("")
    var draft: Map<String, RoundMark> by mutableStateOf(emptyMap())
        private set
    var dirty: Boolean by mutableStateOf(false)
        private set
    var search: String by mutableStateOf("")
    var absentsOnly: Boolean by mutableStateOf(false)

    /** The revision of the round when the draft was loaded: a save quotes it, and a different one later means a colleague saved first. */
    var baseRevision: Int by mutableIntStateOf(0)
        private set
    private var loadedKey = ""

    val key: String get() = AttendanceLogic.roundID(date, grade, classroom)

    /** First visit: the first grade and its first class. Later: keeps a choice that still exists, otherwise falls back. */
    fun ensureSelection(data: StaffData) {
        val grades = AttendanceLogic.grades(data)
        if (grade !in grades) grade = grades.firstOrNull() ?: ""
        val classes = AttendanceLogic.classrooms(data, grade, date)
        if (classroom !in classes) classroom = classes.firstOrNull() ?: ""
    }

    fun roster(data: StaffData): List<RosterEntry> = AttendanceLogic.roster(data, date, grade, classroom)

    fun round(data: StaffData): StaffRound? = AttendanceLogic.round(data, date, grade, classroom)

    /** The website's rule: the draft follows the saved data unless there are unsaved changes in the class being shown. */
    fun sync(data: StaffData) {
        ensureSelection(data)
        if (key != loadedKey || !dirty) reload(data)
    }

    /** Throws away the draft and shows what is saved. */
    fun reload(data: StaffData) {
        val list = roster(data)
        val rows = AttendanceLogic.saved(data, key)
        draft = AttendanceLogic.startingDraft(list, rows)
        loadedKey = key
        baseRevision = round(data)?.revision ?: 0
        dirty = false
    }

    /** Someone else saved this class after the draft was loaded. */
    fun changedElsewhere(data: StaffData): Boolean = loadedKey == key && (round(data)?.revision ?: 0) != baseRevision

    fun isOutdated(data: StaffData, today: String = DateText.today()): Boolean =
        AttendanceLogic.isOutdated(data, date, grade, classroom, today)

    fun counts(roster: List<RosterEntry>): AttendanceLogic.Counts = AttendanceLogic.counts(roster, draft)

    fun status(of: String): String = draft[of]?.status ?: "present"

    fun notes(of: String): String = draft[of]?.notes ?: ""

    fun mark(id: String, status: String) {
        if (draft[id]?.status == status) return
        draft = draft + (id to RoundMark(status = status, notes = notes(id)))
        dirty = true
    }

    fun setNotes(id: String, text: String) {
        draft = draft + (id to RoundMark(status = status(id), notes = text.take(1000)))
        dirty = true
    }

    /** «Everybody present»: clears the absences in the draft; those marked late stay late. */
    fun allPresent(data: StaffData) {
        val next = LinkedHashMap(draft)
        for (student in roster(data)) {
            next[student.id] = RoundMark(status = if (status(student.id) == "late") "late" else "present", notes = notes(student.id))
        }
        draft = next
        dirty = true
    }

    fun payload(data: StaffData): RoundPayload =
        AttendanceLogic.payload(date, grade, classroom, baseRevision, roster(data), draft)

    /** The students to list: by the search words and the «absent only» switch. */
    fun visible(roster: List<RosterEntry>): List<RosterEntry> {
        val words = staffWords(search)
        return roster.filter { student ->
            if (absentsOnly && status(student.id) != "absent") return@filter false
            words.all { staffContains(student.name, it) }
        }
    }

    /** Moves to another day, grade or class, dropping the draft (the screen asks first when it has unsaved changes). */
    fun move(date: String? = null, grade: String? = null, classroom: String? = null, data: StaffData) {
        if (date != null) this.date = date
        if (grade != null && grade != this.grade) {
            this.grade = grade
            this.classroom = ""
        }
        if (classroom != null) this.classroom = classroom
        search = ""
        absentsOnly = false
        dirty = false
        ensureSelection(data)
        reload(data)
    }
}
