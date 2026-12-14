package com.riadah.khotwa.core

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * Dates the server sends («2026-12-10», or a full ISO time) shown in the person's language (DateText.swift). School days are Riyadh days.
 * Swift's `Date` maps to [Instant] for a moment, and to [LocalDate] for a school day (a day has no time zone, so none can move it).
 */
object DateText {
    val riyadh: ZoneId = ZoneId.of("Asia/Riyadh")

    private val dayFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.ROOT)
    private val clockFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)

    private fun formatter(pattern: String, language: AppLanguage): DateTimeFormatter =
        DateTimeFormatter.ofPattern(pattern, language.locale).withZone(riyadh)

    /** «2026-12-10» for a school day, the way the server writes school days. */
    fun day(date: LocalDate): String = date.format(dayFormat)

    /** The Riyadh school day of a moment. */
    fun day(instant: Instant): String = day(instant.atZone(riyadh).toLocalDate())

    fun todayDate(): LocalDate = LocalDate.now(riyadh)

    fun today(): String = day(todayDate())

    /** A school day «2026-12-10» (the first ten characters of any ISO text) as a date; null when it is not one. */
    fun dateFromDay(text: String): LocalDate? {
        if (text.length < 10) return null
        return try {
            LocalDate.parse(text.substring(0, 10), dayFormat)
        } catch (error: DateTimeParseException) {
            null
        }
    }

    /** «Thursday 10 Dec» / «الخميس 10 ديسمبر». */
    fun long(text: String, language: AppLanguage): String = dateFromDay(text)?.format(formatter("EEEE d MMM", language)) ?: text

    /** «10 Dec 2026». */
    fun medium(text: String, language: AppLanguage): String = dateFromDay(text)?.format(formatter("d MMM yyyy", language)) ?: text

    /** «10 Dec»: for lists where the year is clear. */
    fun short(text: String, language: AppLanguage): String = dateFromDay(text)?.format(formatter("d MMM", language)) ?: text

    /** Any pattern («EEEE», «MMMM yyyy») for a school day, in the person's language. */
    fun format(date: LocalDate, pattern: String, language: AppLanguage): String = date.format(formatter(pattern, language))

    /** The school day (Riyadh) of a full ISO time like «2026-12-10T21:30:00.000Z» (which is already the 11th in Riyadh). */
    fun riyadhDay(fromISO: String): String = instant(fromISO)?.let { day(it) } ?: fromISO.take(10)

    /** «21:30»-style clock time in Riyadh for a full ISO time; empty when the text has no time. */
    fun clock(fromISO: String): String = instant(fromISO)?.atZone(riyadh)?.format(clockFormat) ?: ""

    fun instant(fromISO: String): Instant? =
        try {
            Instant.parse(fromISO)
        } catch (error: DateTimeParseException) {
            try {
                java.time.OffsetDateTime.parse(fromISO).toInstant()
            } catch (again: DateTimeParseException) {
                null
            }
        }

    fun addingDays(days: Long, to: LocalDate = todayDate()): LocalDate = to.plusDays(days)

    fun daysBetween(from: LocalDate, to: LocalDate): Long = ChronoUnit.DAYS.between(from, to)

    // MARK: Writing times

    private val isoFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).withZone(ZoneId.of("UTC"))

    /** The ISO text the server wants for a moment («2026-12-10T21:30:00.000Z»). */
    fun iso(instant: Instant): String = isoFormat.format(instant)

    /** «21:30» in Riyadh for a moment (what the case forms store for a time of day). */
    fun clock(instant: Instant): String = instant.atZone(riyadh).format(clockFormat)

    /** A time of day «21:30» on the school day `day`, as a moment in Riyadh; null when the text is not a time. */
    fun dateAtClock(text: String, day: LocalDate = todayDate()): Instant? {
        val parts = text.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        return ZonedDateTime.of(day, LocalTime.of(hour, minute), riyadh).toInstant()
    }

    /** «10 Dec 2026 • 21:30» for a full ISO time (the day alone when it has no time). */
    fun stamp(fromISO: String, language: AppLanguage): String {
        val dayText = medium(riyadhDay(fromISO), language)
        val time = clock(fromISO)
        return if (time.isEmpty()) dayText else "$dayText • $time"
    }
}
