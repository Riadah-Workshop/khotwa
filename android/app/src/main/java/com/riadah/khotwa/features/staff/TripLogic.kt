package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffTrip
import com.riadah.khotwa.core.StaffTripStudent
import kotlinx.serialization.Serializable
import java.text.Collator
import java.time.Instant
import java.time.LocalDate
import java.util.Locale
import java.util.UUID

/**
 * «موافقات الرحلات والأنشطة»: the website's rules for a trip or activity, its times, its parent message and its answers.
 * lib/school-work.ts (`tripInput`, `formatTripTime`, `tripMessage`) and app/trip-consents.tsx are the source.
 */
object TripLogic {
    /** Students on one trip. */
    const val studentsMax = 500
    /** The two kinds the form offers (the server also knows «project»). */
    val kinds: List<String> = listOf("trip", "activity")
    val responses: List<String> = listOf("pending", "approved", "declined")
    val sources: List<String> = listOf("paper", "whatsapp", "other")
    const val orderProblem = "راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه"

    fun kindName(kind: String, lang: LanguageStore): String = when (kind) {
        "activity" -> lang.t("نشاط", "Activity")
        "project" -> lang.t("مشروع", "Project")
        else -> lang.t("رحلة", "Trip")
    }

    fun responseName(response: String, lang: LanguageStore): String = when (response) {
        "approved" -> lang.t("موافق", "Approved")
        "declined" -> lang.t("غير موافق", "Declined")
        else -> lang.t("بانتظار الرد", "Awaiting response")
    }

    fun sourceName(source: String, lang: LanguageStore): String = when (source) {
        "paper" -> lang.t("ورقي", "Paper")
        "whatsapp" -> lang.t("واتساب", "WhatsApp")
        "other" -> lang.t("أخرى", "Other")
        else -> ""
    }

    // MARK: Times and dates

    private const val arabicDigits = "٠١٢٣٤٥٦٧٨٩"

    private fun digits(number: Int, minimum: Int, arabic: Boolean): String {
        var text = number.toString()
        while (text.length < minimum) text = "0$text"
        if (!arabic) return text
        return text.map { character ->
            val value = character - '0'
            if (value in 0..9) arabicDigits[value] else character
        }.joinToString("")
    }

    /**
     * «١:٠٥ مساءً» in Arabic (Arabic-Indic digits, as the website's message has them), «1:05 PM» in English; the text itself when it is
     * not a time. `latinDigits` keeps the Arabic words but writes the numbers with Latin digits, as the rest of the app does.
     */
    fun formatTime(value: String, arabic: Boolean, latinDigits: Boolean = false): String {
        if (value.isEmpty()) return ""
        val parts = value.split(":")
        if (parts.size < 2) return value
        val hour24 = parts[0].toIntOrNull() ?: return value
        val minute = parts[1].toIntOrNull() ?: return value
        val hour = if (hour24 % 12 == 0) 12 else hour24 % 12
        val period = if (arabic) (if (hour24 < 12) "صباحًا" else "مساءً") else (if (hour24 < 12) "AM" else "PM")
        val indic = arabic && !latinDigits
        return digits(hour, 1, indic) + ":" + digits(minute, 2, indic) + " " + period
    }

    private val dayPattern = Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

    /** A day the server accepts: «2026-12-20», real, between 2020-01-01 and 2100-12-31. */
    fun isSchoolDate(value: String): Boolean {
        if (!dayPattern.matches(value)) return false
        if (value < "2020-01-01" || value > "2100-12-31") return false
        val date = DateText.dateFromDay(value) ?: return false
        return DateText.day(date) == value
    }

    /** The times are in order: back after the meeting, and the departure (when there is one) from the meeting up to the return. */
    fun timesInOrder(meeting: String, departure: String, returning: String): Boolean {
        if (returning <= meeting) return false
        return departure.isEmpty() || (departure >= meeting && departure < returning)
    }

    // MARK: The parent's message

    /** The website's WhatsApp text for one parent (times are always written in Arabic, as there). */
    fun message(trip: StaffTrip, studentName: String, school: String): String {
        val lines = mutableListOf<String>()
        lines.add("السلام عليكم ورحمة الله وبركاته")
        lines.add("ولي أمر الطالب: $studentName")
        lines.add(school)
        lines.add("نرجو موافقتكم على مشاركة ابنكم في: " + trip.title)
        lines.add("الوجهة: " + (trip.destination ?: ""))
        lines.add("التاريخ: " + trip.eventDate)
        lines.add("التجمع: " + formatTime(trip.meetingTime, arabic = true))
        val departure = trip.departureTime
        if (!departure.isNullOrEmpty()) lines.add("الانطلاق: " + formatTime(departure, arabic = true))
        lines.add("العودة: " + formatTime(trip.returnTime, arabic = true))
        lines.add("المشرف: " + trip.supervisor)
        val details = trip.details
        if (!details.isNullOrEmpty()) lines.add(details)
        lines.add("يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.")
        lines.add("تُسجّل المدرسة الاستجابة بعد استلامها.")
        return lines.joinToString("\n")
    }

    // MARK: Lists

    /** The trips, newest saved first (a stable sort: trips saved at the same moment keep the server's order). */
    fun newestFirst(trips: List<StaffTrip>): List<StaffTrip> = trips.sortedByDescending { it.createdAt ?: "" }

    /** Arabic dictionary order, as JavaScript's `localeCompare(…, 'ar')` (BatchCases.arabicOrder on iOS). */
    fun arabicOrder(a: String, b: String): Int = Collator.getInstance(Locale.forLanguageTag("ar")).compare(a, b)

    /** The students of a trip by grade, then class, then name (Arabic order). */
    fun participants(rows: List<StaffTripStudent>, of: String): List<StaffTripStudent> {
        val collator = Collator.getInstance(Locale.forLanguageTag("ar"))
        return rows.filter { it.tripId == of }.sortedWith { first, second ->
            val byGrade = collator.compare(first.grade, second.grade)
            if (byGrade != 0) return@sortedWith byGrade
            val byClass = collator.compare(first.classroom, second.classroom)
            if (byClass != 0) return@sortedWith byClass
            collator.compare(first.name, second.name)
        }
    }

    data class Counts(val approved: Int, val declined: Int, val pending: Int) {
        val total: Int get() = approved + declined + pending
    }

    /** An answer that is not «approved» or «declined» counts as still waiting. */
    fun counts(rows: List<StaffTripStudent>): Counts {
        var approved = 0
        var declined = 0
        var pending = 0
        for (row in rows) {
            when (row.response ?: "pending") {
                "approved" -> approved += 1
                "declined" -> declined += 1
                else -> pending += 1
            }
        }
        return Counts(approved, declined, pending)
    }

    /** Answers can be recorded while the trip is open and still being planned. */
    fun acceptsAnswers(trip: StaffTrip): Boolean =
        (trip.status ?: "open") == "open" && (trip.executionStatus ?: "planning") == "planning"
}

/**
 * A trip or activity being written. In a screen it is held as Compose state and changed with `copy(...)`, so every change redraws.
 */
data class TripDraft(
    /** One id for one attempt: the server answers «saved» for an id it already has, so sending the same trip again makes no second one. */
    var id: String,
    var kind: String = "trip",
    var title: String = "",
    /** The school day of the trip (a Riyadh day). */
    var eventDate: LocalDate,
    /** Times of day as «HH:mm»; empty until chosen. */
    var meetingTime: String = "",
    var departureTime: String = "",
    var returnTime: String = "",
    var supervisor: String = "",
    var details: String = "",
    var studentIds: List<String> = emptyList(),
) {
    /** A trip saved: the next one starts empty with a new id. */
    fun finish(now: Instant = Instant.now()) {
        val fresh = new(now)
        id = fresh.id
        kind = fresh.kind
        title = fresh.title
        eventDate = fresh.eventDate
        meetingTime = fresh.meetingTime
        departureTime = fresh.departureTime
        returnTime = fresh.returnTime
        supervisor = fresh.supervisor
        details = fresh.details
        studentIds = fresh.studentIds
    }

    /** What is missing, in words, or null when the trip can be saved. The same rules as the website's form and the server. */
    fun problem(lang: LanguageStore): String? {
        if (title.trim().length < 2) return lang.t("أدخل عنوان الرحلة أو النشاط", "Enter the trip or activity title")
        if (!TripLogic.isSchoolDate(DateText.day(eventDate))) return lang.t("راجع التاريخ", "Check the date")
        if (meetingTime.isEmpty()) return lang.t("حدد موعد التجمع", "Set the meeting time")
        if (departureTime.isEmpty()) return lang.t("حدد موعد الانطلاق", "Set the departure time")
        if (returnTime.isEmpty()) return lang.t("حدد موعد العودة", "Set the return time")
        if (!TripLogic.timesInOrder(meetingTime, departureTime, returnTime)) {
            return lang.t(TripLogic.orderProblem, "Check the meeting, departure and return times on the same day")
        }
        if (supervisor.trim().length < 2) return lang.t("أدخل اسم المشرف المسؤول", "Enter the supervising staff member")
        if (studentIds.isEmpty()) return lang.t("اختر الطلاب أولًا", "Select students first")
        return null
    }

    val payload: TripPayload
        get() = TripPayload(
            id = id,
            kind = kind,
            goal = "",
            title = title.trim(),
            destination = "",
            eventDate = DateText.day(eventDate),
            meetingTime = meetingTime,
            departureTime = departureTime,
            returnTime = returnTime,
            supervisor = supervisor.trim(),
            details = details.trim(),
            studentIds = studentIds,
        )

    companion object {
        const val detailsMax = 1000
        const val titleMax = 200

        fun makeID(): String = UUID.randomUUID().toString().lowercase()

        /** A new trip on the Riyadh day of `now`. */
        fun new(now: Instant = Instant.now(), id: String = makeID()): TripDraft =
            TripDraft(id = id, eventDate = now.atZone(DateText.riyadh).toLocalDate())
    }
}

/** The body of `POST /api/school-work {op:"trip-create"}`. */
@Serializable
data class TripPayload(
    val id: String,
    val kind: String,
    val goal: String,
    val title: String,
    val destination: String,
    val eventDate: String,
    val meetingTime: String,
    val departureTime: String,
    val returnTime: String,
    val supervisor: String,
    val details: String,
    val studentIds: List<String>,
)

/** The body of `{op:"trip-response"}`: one student's answer, quoting the revision of his row. */
@Serializable
data class TripReplyPayload(
    val id: String,
    val revision: Int,
    val response: String,
    val source: String,
    val notes: String,
)

/** `{op:"trip-create", data:…}` (OpBody on iOS). */
@Serializable
data class TripCreateBody(val op: String, val data: TripPayload)

/** `{op:"trip-response", data:…}` (OpBody on iOS). */
@Serializable
data class TripResponseBody(val op: String, val data: TripReplyPayload)

/** The answer being written for one student. */
data class TripReplyDraft(var response: String, var source: String, var notes: String) {
    constructor(row: StaffTripStudent) : this(row.response ?: "pending", row.source ?: "", row.notes ?: "")

    /** The source is needed for every answer but «awaiting». */
    fun problem(lang: LanguageStore): String? {
        if (response != "pending" && source.isEmpty()) return lang.t("حدد مصدر الاستجابة", "Choose where the response came from")
        return null
    }

    fun payload(row: StaffTripStudent): TripReplyPayload = TripReplyPayload(
        id = row.id,
        revision = row.revision ?: 1,
        response = response,
        source = if (response == "pending") "" else source,
        notes = notes.trim(),
    )
}
