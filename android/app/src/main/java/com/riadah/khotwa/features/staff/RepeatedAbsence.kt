package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffAbsenceEvent
import com.riadah.khotwa.core.StaffAttendance
import com.riadah.khotwa.core.StaffData
import com.riadah.khotwa.core.StaffRound
import com.riadah.khotwa.core.StaffStudent
import kotlinx.serialization.Serializable
import java.time.DateTimeException
import java.time.DayOfWeek
import java.time.LocalDate

/**
 * «متابعة الغياب»: who has reached three school days in a row or ten absences, the parent's message, and the number rule.
 * The website's lib/repeated-absence.ts and lib/absence-followup-whatsapp.ts are the source.
 */
object RepeatedAbsence {
    data class Pattern(
        val studentId: String,
        val dates: List<String>,
        val total: Int,
        val longest: Int,
        val consecutive: Boolean,
        val intermittent: Boolean,
        val lastAbsent: String,
    ) {
        val eligible: Boolean get() = consecutive || intermittent
    }

    const val consecutiveDays = 3
    const val accumulatedDays = 10

    // MARK: School days (Sunday to Thursday)

    /** 2026-12-10 → that day; null for anything that is not a real date written yyyy-MM-dd. */
    private fun noon(day: String): LocalDate? {
        val parts = day.split("-")
        if (parts.size != 3 || parts[0].length != 4 || parts[1].length != 2 || parts[2].length != 2) return null
        if (!day.all { it in '0'..'9' || it == '-' }) return null
        val year = parts[0].toIntOrNull() ?: return null
        val month = parts[1].toIntOrNull() ?: return null
        val date = parts[2].toIntOrNull() ?: return null
        return try {
            LocalDate.of(year, month, date)
        } catch (error: DateTimeException) {
            null
        }
    }

    private fun isWeekend(date: LocalDate): Boolean = date.dayOfWeek == DayOfWeek.FRIDAY || date.dayOfWeek == DayOfWeek.SATURDAY

    fun isSchoolDay(day: String): Boolean {
        val date = noon(day) ?: return false
        return !isWeekend(date)
    }

    /** The next day school is open: a Thursday is followed by the Sunday. */
    fun nextSchoolDay(day: String): String {
        var date = noon(day) ?: return ""
        do {
            date = date.plusDays(1)
        } while (isWeekend(date))
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", date.year, date.monthValue, date.dayOfMonth)
    }

    // MARK: Who qualifies

    /** One record per student and day (the latest save wins; at a tie «absent» loses), only from approved rounds and school days. */
    fun patterns(students: List<StaffStudent>, attendance: List<StaffAttendance>, rounds: List<StaffRound>): List<Pattern> {
        val approved = HashSet<String>()
        for (round in rounds) if ((round.completed ?: 0) != 0) approved.add(round.id)
        val daily = LinkedHashMap<String, StaffAttendance>()
        for (row in attendance) {
            val round = row.roundId ?: continue
            if (round !in approved || !isSchoolDay(row.date)) continue
            val key = row.studentId + "|" + row.date
            val stamp = row.updatedAt ?: ""
            val old = daily[key]
            if (old != null) {
                val oldStamp = old.updatedAt ?: ""
                if (stamp > oldStamp || (stamp == oldStamp && row.status != "absent")) daily[key] = row
            } else {
                daily[key] = row
            }
        }
        val absentDays = LinkedHashMap<String, MutableList<String>>()
        for (row in daily.values) if (row.status == "absent") absentDays.getOrPut(row.studentId) { mutableListOf() }.add(row.date)
        val out = ArrayList<Pattern>()
        for (student in students) {
            if ((student.active ?: 1) == 0) continue
            val dates = (absentDays[student.id] ?: emptyList<String>()).sorted()
            var run = 0
            var longest = 0
            var previous = ""
            for (date in dates) {
                run = if (previous.isNotEmpty() && nextSchoolDay(previous) == date) run + 1 else 1
                if (run >= longest) longest = run
                previous = date
            }
            out.add(
                Pattern(
                    studentId = student.id,
                    dates = dates,
                    total = dates.size,
                    longest = longest,
                    consecutive = longest >= consecutiveDays,
                    intermittent = dates.size >= accumulatedDays,
                    lastAbsent = dates.lastOrNull() ?: "",
                ),
            )
        }
        return out
    }

    /** The students whose open follow-ups are shown (the website's `eligibleIds`). */
    fun eligibleIDs(data: StaffData): Set<String> {
        val found = patterns(data.students, data.attendance, data.attendanceRounds ?: emptyList())
        return found.filter { it.eligible }.map { it.studentId }.toSet()
    }

    // MARK: The parent's message

    private const val arabicDigits = "٠١٢٣٤٥٦٧٨٩"
    private const val persianDigits = "۰۱۲۳۴۵۶۷۸۹"

    private fun allowed(character: Char): Boolean {
        if (character in '0'..'9') return true
        if (character.isWhitespace()) return true
        return character in "()+.-"
    }

    /** The number WhatsApp needs (digits with the country code), or empty when it is not a valid number. */
    fun phone(value: String): String {
        val mapped = StringBuilder()
        for (character in value.trim()) {
            val arabic = arabicDigits.indexOf(character)
            val persian = persianDigits.indexOf(character)
            when {
                arabic >= 0 -> mapped.append(arabic)
                persian >= 0 -> mapped.append(persian)
                else -> mapped.append(character)
            }
        }
        for (character in mapped) if (!allowed(character)) return ""
        var digits = mapped.filter { it in '0'..'9' }.toString()
        if (digits.startsWith("00")) digits = digits.drop(2)
        if (digits.length == 10 && digits.startsWith("05")) {
            digits = "966" + digits.drop(1)
        } else if (digits.length == 9 && digits.startsWith("5")) {
            digits = "966$digits"
        } else if (digits.length == 13 && digits.startsWith("96605")) {
            digits = "966" + digits.drop(4)
        }
        if (digits.length !in 9..15 || digits.first() == '0') return ""
        return digits
    }

    fun message(name: String, total: Int, lastAbsent: String, school: String): String {
        val lines = listOf(
            "ولي أمر الطالب " + name + "، السلام عليكم.",
            school,
            "بلغ غياب الطالب " + total + " أيام، وآخر غياب بتاريخ " + lastAbsent + ". نأمل التواصل مع شؤون الطلاب لتوضيح الأسباب ومتابعة انتظام الطالب.",
            "مع تحيات شؤون الطلاب.",
        )
        return lines.joinToString("\n")
    }

    /** Like JavaScript's encodeURIComponent (the website builds the same link). */
    fun encode(text: String): String {
        val out = StringBuilder()
        for (byte in text.toByteArray(Charsets.UTF_8)) {
            val code = byte.toInt() and 0xFF
            val character = code.toChar()
            if (code < 0x80 && (character.isLetterOrDigit() || character in "-_.!~*'()")) {
                out.append(character)
            } else {
                out.append('%').append(String.format(java.util.Locale.ROOT, "%02X", code))
            }
        }
        return out.toString()
    }

    /** The wa.me address with the message; null when the number is not valid. */
    fun whatsappURL(phone: String, message: String): String? {
        val number = RepeatedAbsence.phone(phone)
        if (number.isEmpty()) return null
        return "https://wa.me/$number?text=" + encode(message)
    }

    /** The note the website writes when WhatsApp is opened. */
    const val openedNote = "فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا."

    // MARK: History

    /** The follow-up's own steps, newest first (a notice about one day's absence is not part of it). */
    fun history(events: List<StaffAbsenceEvent>, studentID: String): List<StaffAbsenceEvent> =
        events
            .filter { it.studentId == studentID && !it.kind.startsWith("attendance-notification-") }
            .sortedByDescending { it.createdAt ?: "" }
}

@Serializable
data class AbsenceFollowPayload(
    val studentId: String,
    val status: String,
    val contactStatus: String,
    val notes: String,
    val kind: String,
)
