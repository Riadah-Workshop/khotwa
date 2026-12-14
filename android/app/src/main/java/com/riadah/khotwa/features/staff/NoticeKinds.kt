package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffStudent
import com.riadah.khotwa.ui.Tone
import kotlinx.serialization.Serializable

/**
 * «إشعار لأولياء الأمور»: the kinds of notice, their titles, the limits and who can be reached.
 * The website's lib/notifications.ts, app/inbox/inbox-ui.ts and lib/parent-view.ts are the source.
 */
object NoticeKinds {
    val categories: List<String> = listOf("attendance", "late", "exit", "behavior", "academic", "health", "meeting", "activity", "commend", "general")
    const val titleMin: Int = 3
    const val titleMax: Int = 120
    const val bodyMin: Int = 3
    const val bodyMax: Int = 4000
    /** Students in one send. */
    const val studentsMax: Int = 150
    /** Students listed at once (the rest are reached by narrowing the search). */
    const val shownMax: Int = 400

    private val labels: Map<String, Pair<String, String>> = mapOf(
        "attendance" to ("الحضور والغياب" to "Attendance"),
        "late" to ("التأخر" to "Lateness"),
        "exit" to ("الاستئذان والانصراف" to "Early exit"),
        "behavior" to ("السلوك والانضباط" to "Behaviour"),
        "academic" to ("المستوى الدراسي" to "Academic"),
        "health" to ("الصحة والسلامة" to "Health and safety"),
        "meeting" to ("دعوة لمراجعة المدرسة" to "Invitation to the school"),
        "activity" to ("الأنشطة والرحلات" to "Activities and trips"),
        "commend" to ("شكر وتشجيع" to "Praise"),
        "general" to ("عام" to "General"),
    )

    private val titles: Map<String, Pair<String, String>> = mapOf(
        "attendance" to ("إشعار حضور وغياب" to "Attendance notice"),
        "late" to ("إشعار تأخر" to "Late arrival notice"),
        "exit" to ("إشعار استئذان وخروج" to "Early exit notice"),
        "behavior" to ("إشعار سلوكي" to "Behaviour notice"),
        "academic" to ("إشعار دراسي" to "Academic notice"),
        "health" to ("إشعار صحي" to "Health notice"),
        "meeting" to ("دعوة لمراجعة المدرسة" to "Invitation to visit the school"),
        "activity" to ("إشعار نشاط" to "Activity notice"),
        "commend" to ("شكر وتقدير" to "Commendation"),
        "general" to ("إشعار من المدرسة" to "Notice from the school"),
    )

    fun label(category: String, arabic: Boolean): String {
        val pair = labels[category] ?: return category
        return if (arabic) pair.first else pair.second
    }

    /** The title that comes with a kind, until Student Affairs writes his own. */
    fun suggestedTitle(category: String, arabic: Boolean): String {
        val pair = titles[category] ?: return ""
        return if (arabic) pair.first else pair.second
    }

    fun tone(category: String): Tone = when (category) {
        "attendance" -> Tone.BLUE
        "late" -> Tone.AMBER
        "exit", "meeting" -> Tone.VIOLET
        "behavior", "health" -> Tone.RED
        "academic", "activity" -> Tone.TEAL
        "commend" -> Tone.GREEN
        else -> Tone.SLATE
    }

    // MARK: Who can be reached

    private const val arabicDigits = "٠١٢٣٤٥٦٧٨٩"
    private const val persianDigits = "۰۱۲۳۴۵۶۷۸۹"

    /** The parent's mobile number as the notice route reads it: 05 and eight digits, or empty. (+966, 00966 and 966 are accepted.) */
    fun parentPhone(value: String?): String {
        val built = StringBuilder()
        for (character in value ?: "") {
            val arabic = arabicDigits.indexOf(character)
            val persian = persianDigits.indexOf(character)
            when {
                arabic >= 0 -> built.append(arabic)
                persian >= 0 -> built.append(persian)
                character.isWhitespace() || "()+-".indexOf(character) >= 0 -> continue
                else -> built.append(character)
            }
        }
        var text = built.toString()
        if (text.startsWith("00966")) {
            text = "0" + text.drop(5)
        } else if (text.startsWith("966")) {
            text = "0" + text.drop(3)
        }
        if (text.length != 10 || !text.startsWith("05") || !text.all { it in '0'..'9' }) return ""
        return text
    }

    // MARK: The student list

    /** Active students by name, narrowed by grade, class and the typed words. */
    fun shown(students: List<StaffStudent>, grade: String, classroom: String, query: String): List<StaffStudent> {
        val words = query.trim()
        val found = students.filter { student ->
            if ((student.active ?: 1) == 0) return@filter false
            if (grade.isNotEmpty() && student.grade != grade) return@filter false
            if (classroom.isNotEmpty() && student.classroom != classroom) return@filter false
            words.isEmpty() || student.name.contains(words)
        }
        return found.sortedWith { first, second ->
            when {
                AttendanceLogic.arabicLess(first.name, second.name) -> -1
                AttendanceLogic.arabicLess(second.name, first.name) -> 1
                else -> 0
            }
        }
    }

    fun grades(students: List<StaffStudent>): List<String> {
        val seen = HashSet<String>()
        val out = ArrayList<String>()
        for (student in students) {
            if ((student.active ?: 1) != 0 && seen.add(student.grade)) out.add(student.grade)
        }
        return out
    }

    fun classrooms(students: List<StaffStudent>, grade: String): List<String> {
        val seen = HashSet<String>()
        val out = ArrayList<String>()
        for (student in students) {
            if ((student.active ?: 1) != 0 && (grade.isEmpty() || student.grade == grade) && seen.add(student.classroom)) out.add(student.classroom)
        }
        return out
    }

    /** How many of the chosen students have a number the notice can go to. */
    fun reachable(students: List<StaffStudent>, picked: Set<String>): Int =
        students.count { picked.contains(it.id) && (it.active ?: 1) != 0 && parentPhone(it.phone).isNotEmpty() }

    // MARK: The text

    fun titleReady(title: String): Boolean = title.trim().length >= titleMin
    fun bodyReady(body: String): Boolean = body.trim().length >= bodyMin

    fun skippedReason(reason: String, arabic: Boolean): String = when (reason) {
        "not_found" -> if (arabic) "غير موجود" else "not found"
        "inactive" -> if (arabic) "الطالب غير نشط" else "inactive student"
        "no_phone" -> if (arabic) "لا يوجد رقم جوال صالح لولي الأمر" else "no valid parent mobile number"
        "duplicate" -> if (arabic) "أُرسل الإشعار نفسه قبل لحظات" else "the same notice was just sent"
        else -> reason
    }
}

/** The `data` of `POST /api/inbox {op:"send-student"}`. */
@Serializable
data class SendNoticePayload(val studentIds: List<String>, val category: String, val priority: String, val title: String, val body: String)

/** The `data` of `POST /api/inbox {op:"withdraw"}`. */
@Serializable
data class WithdrawPayload(val id: String)
