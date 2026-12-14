package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffStudent

/**
 * «رسالة جماعية»: pick students, get their parents' numbers without repeats (siblings share one), and a text to copy.
 * The website's lib/group-message.ts is the source; nothing is sent from here.
 */
object GroupMessage {
    data class Recipient(val phone: String, val students: List<StaffStudent>)

    data class Result(
        val selected: List<StaffStudent>,
        val recipients: List<Recipient>,
        val missing: List<StaffStudent>,
        val invalid: List<StaffStudent>,
        /** Students whose number was already in the list because a brother or sister shares it. */
        val duplicates: Int,
    )

    val formats: List<String> = listOf("local", "international")
    val separators: List<String> = listOf("\n", ", ", "; ")
    const val messageMax: Int = 5000

    private const val arabicDigits = "٠١٢٣٤٥٦٧٨٩"
    private const val persianDigits = "۰۱۲۳۴۵۶۷۸۹"

    fun westernDigits(text: String): String {
        val out = StringBuilder()
        for (character in text) {
            val arabic = arabicDigits.indexOf(character)
            val persian = persianDigits.indexOf(character)
            when {
                arabic >= 0 -> out.append(arabic)
                persian >= 0 -> out.append(persian)
                else -> out.append(character)
            }
        }
        return out.toString()
    }

    private fun asciiDigits(text: String): Boolean = text.all { it in '0'..'9' }

    private fun isMobile(text: String): Boolean = text.length == 10 && text.startsWith("05") && asciiDigits(text)

    private fun isInternationalMobile(text: String): Boolean = text.length == 12 && text.startsWith("9665") && asciiDigits(text)

    /** The number in the form WhatsApp and messaging apps need (country code, digits only), or empty when it needs a look. */
    fun phone(value: String): String {
        val raw = westernDigits(value.trim())
        val phone = RepeatedAbsence.phone(raw)
        // An incomplete local Saudi number is not read as a foreign number.
        val cleaned = raw.filter { !(it.isWhitespace() || "()+.-".contains(it)) }
        val digitsOnly = raw.filter { it in '0'..'9' }
        if (cleaned.startsWith("0") && !cleaned.startsWith("00") && !isMobile(digitsOnly)) return ""
        if (phone.startsWith("966") && !isInternationalMobile(phone)) return ""
        return phone
    }

    /** The chosen active students: who can be reached (each number once), who has no number, who has a number that needs a look. */
    fun recipients(students: List<StaffStudent>, picked: Set<String>): Result {
        val selected = students.filter { (it.active ?: 1) != 0 && picked.contains(it.id) }
        val order = mutableListOf<String>()
        val byPhone = HashMap<String, MutableList<StaffStudent>>()
        val missing = mutableListOf<StaffStudent>()
        val invalid = mutableListOf<StaffStudent>()
        for (student in selected) {
            val number = student.phone ?: ""
            if (number.trim().isEmpty()) {
                missing.add(student)
                continue
            }
            val phone = phone(number)
            if (phone.isEmpty()) {
                invalid.add(student)
                continue
            }
            if (byPhone[phone] == null) order.add(phone)
            byPhone.getOrPut(phone) { mutableListOf() }.add(student)
        }
        val list = order.map { Recipient(phone = it, students = byPhone[it]?.toList() ?: emptyList()) }
        val repeated = list.fold(0) { total, entry -> total + entry.students.size - 1 }
        return Result(selected = selected, recipients = list, missing = missing, invalid = invalid, duplicates = repeated)
    }

    /** The numbers as one block of text: `local` writes Saudi mobiles as 05…, everything else (and `international`) as +country code. */
    fun numbers(recipients: List<Recipient>, format: String, separator: String): String {
        val parts = recipients.map { entry ->
            if (format == "local" && isInternationalMobile(entry.phone)) "0" + entry.phone.drop(3) else "+" + entry.phone
        }
        return parts.joinToString(separator)
    }

    /** The list on screen: the active students narrowed by grade, class, words, and «only the chosen». */
    fun visible(
        students: List<StaffStudent>,
        grade: String,
        classroom: String,
        query: String,
        onlyPicked: Boolean,
        picked: Set<String>,
    ): List<StaffStudent> {
        val found = NoticeKinds.shown(students, grade = grade, classroom = classroom, query = query)
        return if (onlyPicked) found.filter { picked.contains(it.id) } else found
    }
}
