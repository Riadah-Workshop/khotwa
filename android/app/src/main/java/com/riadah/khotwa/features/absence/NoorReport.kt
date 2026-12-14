package com.riadah.khotwa.features.absence

import java.text.Collator
import java.text.Normalizer
import java.util.Locale

/**
 * The absence list in the shape the Noor system's own student file has, and the optional Noor student numbers. The same rules as the website
 * (lib/absence-officer.ts and lib/student-import.ts), kept in step by scripts/test-ios-app.mjs.
 */
object NoorReport {
    val heading = listOf("رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل", "الصف", "الشعبة", "الحالة", "التاريخ")
    val widths = listOf(16, 34, 12, 8, 18, 10, 22, 12)
    val classLetters = listOf("أ", "ب", "ج", "د", "هـ", "و", "ز", "ح", "ط", "ي")
    const val lateText = "حضر متأخراً للفصول"
    const val absentText = "غائب"

    /** The headings of the Noor student file. */
    const val nameHeading = "اسم الطالب"
    const val gradeHeading = "رقم الصف"
    const val classHeading = "الفصل"
    const val numberHeading = "رقم الطالب"

    data class Row(val name: String, val grade: String, val classroom: String, val status: String)

    // MARK: Text, as the website compares it

    /** For comparing: no diacritics or tatweel, one form of alef, yeh and teh marbuta, Western digits, lower case, one space. */
    fun norm(value: String): String {
        val text = Normalizer.normalize(value, Normalizer.Form.NFKC)
        val kept = StringBuilder(text.length)
        var index = 0
        while (index < text.length) {
            val code = text.codePointAt(index)
            index += Character.charCount(code)
            val control = code < 32 || (code in 127..159)
            val invisible = (code in 0x200B..0x200F) || (code in 0x202A..0x202E) || (code in 0x2066..0x2069) || code == 0xFEFF
            if (control || invisible) continue
            when (code) {
                in 0x0660..0x0669 -> kept.append(code - 0x0660)
                in 0x06F0..0x06F9 -> kept.append(code - 0x06F0)
                in 0x064B..0x0670, 0x0640 -> Unit
                0x0623, 0x0625, 0x0622, 0x0671 -> kept.append("ا")
                0x0649 -> kept.append("ي")
                0x0629 -> kept.append("ه")
                else -> kept.appendCodePoint(code)
            }
        }
        return words(kept.toString().lowercase()).joinToString(" ")
    }

    private fun words(text: String): List<String> {
        val out = mutableListOf<String>()
        val word = StringBuilder()
        for (char in text) {
            if (char.isWhitespace()) {
                if (word.isNotEmpty()) { out.add(word.toString()); word.setLength(0) }
            } else {
                word.append(char)
            }
        }
        if (word.isNotEmpty()) out.add(word.toString())
        return out
    }

    /** Letters and digits only, for matching headings. */
    fun compact(value: String): String {
        val text = norm(value)
        val out = StringBuilder()
        var index = 0
        while (index < text.length) {
            val code = text.codePointAt(index)
            index += Character.charCount(code)
            val keep = (code in 97..122) || (code in 48..57) || (code in 0x0600..0x06FF)
            if (keep) out.appendCodePoint(code)
        }
        return out.toString()
    }

    private val ordinals: List<Pair<String, Int>> = listOf(
        "حادي عشر" to 11, "ثاني عشر" to 12, "ثالث عشر" to 13, "اول" to 1, "ثاني" to 2, "ثالث" to 3, "رابع" to 4, "خامس" to 5, "سادس" to 6,
        "سابع" to 7, "ثامن" to 8, "تاسع" to 9, "عاشر" to 10,
    )

    private fun matches(pattern: String, text: String): Boolean = Regex(pattern).containsMatchIn(text)

    /** Which of the six primary grades a grade is written as («الرابع», «الصف الرابع», «Grade 4»); 0 for anything else. */
    fun gradeNumber(grade: String): Int {
        val text = norm(grade)
        if (text.isEmpty() || matches("ثانو|متوسط|secondary|intermediate|middle|high|عشر", text)) return 0
        Regex("(^|\\D)([1-6])(\\D|$)").find(text)?.let { found ->
            found.groupValues[2].toIntOrNull()?.let { return it }
        }
        for ((word, rank) in ordinals) {
            if (rank <= 6 && text.contains(word)) return rank
        }
        return 0
    }

    /** Where a grade comes in a school: first grade before second (not alphabetical), primary before intermediate before secondary. */
    fun gradeRank(grade: String): Int {
        val text = norm(grade)
        val stage = if (matches("ثانو|secondary|high", text)) 200 else if (matches("متوسط|intermediate|middle", text)) 100 else 0
        Regex("\\d+").find(text)?.value?.toLongOrNull()?.let { return stage + minOf(99L, it).toInt() }
        for ((word, rank) in ordinals) {
            if (text.contains(word)) return stage + rank
        }
        return 999
    }

    /** The Noor grade code of a grade written the school's way («الرابع» and «الصف الرابع» are both «0430»); empty when it is not one of the six. */
    fun gradeCode(of: String): String {
        val number = gradeNumber(of)
        return if (number in 1..6) "0" + number.toString() + "30" else ""
    }

    /** The Noor class number of a class letter («أ» is 1, «هـ» is 5); empty when the class is not one of the ten letters. */
    fun classNumber(of: String): String {
        val wanted = norm(of)
        val index = classLetters.indexOfFirst { norm(it) == wanted }
        return if (index < 0) "" else (index + 1).toString()
    }

    private val collator: Collator = Collator.getInstance(Locale.forLanguageTag("ar")).apply { strength = Collator.PRIMARY }

    /** Like Foundation's compare with [.numeric, .caseInsensitive, .diacriticInsensitive] in Arabic: runs of digits compare as numbers. */
    private fun compare(a: String, b: String): Int {
        val partsA = pieces(a)
        val partsB = pieces(b)
        val count = minOf(partsA.size, partsB.size)
        for (index in 0 until count) {
            val x = partsA[index]
            val y = partsB[index]
            val xDigits = x.first().isDigit()
            val yDigits = y.first().isDigit()
            val result = if (xDigits && yDigits) {
                val byValue = x.trimStart('0').length.compareTo(y.trimStart('0').length).takeIf { it != 0 }
                    ?: x.trimStart('0').compareTo(y.trimStart('0'))
                byValue
            } else {
                collator.compare(x, y)
            }
            if (result != 0) return result
        }
        return partsA.size.compareTo(partsB.size)
    }

    /** A text cut into runs of ASCII digits and runs of everything else. */
    private fun pieces(text: String): List<String> {
        val out = mutableListOf<String>()
        val piece = StringBuilder()
        var digits = false
        for (char in text) {
            val isDigit = char in '0'..'9'
            if (piece.isNotEmpty() && isDigit != digits) {
                out.add(piece.toString())
                piece.setLength(0)
            }
            digits = isDigit
            piece.append(char)
        }
        if (piece.isNotEmpty()) out.add(piece.toString())
        return out
    }

    /** Grade, then class, then name, the way a school lists a roll. */
    fun sorted(rows: List<Row>): List<Row> = rows.sortedWith { a, b ->
        val rankA = gradeRank(a.grade)
        val rankB = gradeRank(b.grade)
        if (rankA != rankB) return@sortedWith rankA.compareTo(rankB)
        val byGrade = compare(norm(a.grade), norm(b.grade))
        if (byGrade != 0) return@sortedWith byGrade
        val byClass = compare(norm(a.classroom), norm(b.classroom))
        if (byClass != 0) return@sortedWith byClass
        compare(a.name, b.name)
    }

    /** The key a student is found by in a Noor file: name, grade number and class letter, each ignoring spelling variants. */
    fun key(name: String, grade: String, classroom: String): String =
        norm(name) + "|" + gradeNumber(grade).toString() + "|" + norm(classroom)

    // MARK: The list

    /** The heading row, then the absent students (and the late ones when asked), by grade, class and name. */
    fun rows(students: List<Row>, day: String, includeLate: Boolean, numbers: Map<String, String>): List<List<String>> {
        val wanted = students.filter { it.status == "absent" || (includeLate && it.status == "late") }
        val out = mutableListOf(heading)
        for (student in sorted(wanted)) {
            val found = numbers[key(student.name, student.grade, student.classroom)] ?: ""
            val code = gradeCode(student.grade)
            val number = classNumber(student.classroom)
            val gradeColumn = code.ifEmpty { student.grade }
            val classColumn = number.ifEmpty { student.classroom }
            val state = if (student.status == "late") lateText else absentText
            out.add(listOf(found, student.name, gradeColumn, classColumn, student.grade, student.classroom, state, day))
        }
        return out
    }

    fun fileName(day: String): String = "noor-absence-$day.xlsx"

    // MARK: A Noor student file

    data class Numbers(val map: Map<String, String>, val rows: Int, val ambiguous: Int)

    private fun westernDigits(value: String): String {
        val out = StringBuilder(value.length)
        var index = 0
        while (index < value.length) {
            val code = value.codePointAt(index)
            index += Character.charCount(code)
            when (code) {
                in 0x0660..0x0669 -> out.append(code - 0x0660)
                in 0x06F0..0x06F9 -> out.append(code - 0x06F0)
                else -> out.appendCodePoint(code)
            }
        }
        return out.toString()
    }

    /** 1 to 6 for a grade code (0130 … 0630); null for anything else. */
    fun codeToGrade(value: String): Int? {
        val digits = westernDigits(value.trim())
        if (!Regex("^0?[1-6]30$").matches(digits)) return null
        val core = if (digits.startsWith("0")) digits.drop(1) else digits
        return core.take(1).toIntOrNull()
    }

    /** The letter of a class number (1 → أ); null outside 1 to 10 or when the value is not a number. */
    fun codeToLetter(value: String): String? {
        val digits = westernDigits(value.trim())
        if (!Regex("^\\d{1,3}$").matches(digits)) return null
        val number = digits.toIntOrNull() ?: return null
        return if (number >= 1 && number <= classLetters.size) classLetters[number - 1] else null
    }

    /**
     * The student numbers of a Noor student file (every sheet already read into rows), by [key]. A student that appears twice under one key is
     * left out, since it cannot be told apart. null when no sheet has the headings of the Noor export.
     */
    fun numbers(tables: List<List<List<String>>>): Numbers? {
        val wanted = listOf(compact(nameHeading), compact(gradeHeading), compact(classHeading), compact(numberHeading))
        for (table in tables) {
            for ((headerIndex, header) in table.take(12).withIndex()) {
                val keys = header.map { compact(it) }
                val nameColumn = keys.indexOf(wanted[0])
                val gradeColumn = keys.indexOf(wanted[1])
                val classColumn = keys.indexOf(wanted[2])
                val numberColumn = keys.indexOf(wanted[3])
                if (nameColumn < 0 || gradeColumn < 0 || classColumn < 0 || numberColumn < 0) continue
                val found = mutableMapOf<String, String>()
                val repeated = mutableSetOf<String>()
                var count = 0
                for (row in table.drop(headerIndex + 1)) {
                    fun cell(column: Int): String = if (column < row.size) row[column].trim() else ""
                    val name = cell(nameColumn)
                    val number = westernDigits(cell(numberColumn))
                    if (name.isEmpty()) continue
                    val grade = codeToGrade(cell(gradeColumn)) ?: continue
                    val letter = codeToLetter(cell(classColumn)) ?: continue
                    if (!Regex("^\\d{4,20}$").matches(number)) continue
                    count += 1
                    val id = norm(name) + "|" + grade.toString() + "|" + norm(letter)
                    if (found[id] != null) repeated.add(id) else found[id] = number
                }
                for (id in repeated) found.remove(id)
                return Numbers(found, count, repeated.size)
            }
        }
        return null
    }

    sealed class FileResult {
        object Unreadable : FileResult() { override fun toString(): String = "Unreadable" }
        object NotNoor : FileResult() { override fun toString(): String = "NotNoor" }
        data class Found(val numbers: Numbers) : FileResult()
    }

    /** A chosen file's bytes: a .csv, or otherwise a .xlsx. */
    fun read(data: ByteArray, ext: String): FileResult {
        val tables: List<List<List<String>>> = if (ext == "csv") {
            listOf(csvRows(String(data, Charsets.UTF_8)))
        } else {
            try {
                Xlsx.tables(data)
            } catch (error: Exception) {
                return FileResult.Unreadable
            }
        }
        val found = numbers(tables) ?: return FileResult.NotNoor
        return FileResult.Found(found)
    }

    /** A .csv student file as rows (quotes, doubled quotes, a leading byte-order mark, commas or semicolons). */
    fun csvRows(text: String): List<List<String>> {
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val cell = StringBuilder()
        var quoted = false
        val chars = if (text.startsWith("\uFEFF")) text.substring(1) else text
        // The first line as Swift reads it: «\r\n» is one character there, so only a bare «\n» ends it.
        val firstLine = StringBuilder()
        run {
            var at = 0
            while (at < text.length) {
                val char = text[at]
                if (char == '\r' && at + 1 < text.length && text[at + 1] == '\n') {
                    firstLine.append("\r\n")
                    at += 2
                    continue
                }
                if (char == '\n') break
                firstLine.append(char)
                at += 1
            }
        }
        val separator = if (firstLine.count { it == ';' } > firstLine.count { it == ',' }) ';' else ','
        var index = 0
        while (index < chars.length) {
            val char = chars[index]
            if (quoted) {
                if (char == '"') {
                    if (index + 1 < chars.length && chars[index + 1] == '"') {
                        cell.append('"')
                        index += 1
                    } else {
                        quoted = false
                    }
                } else {
                    cell.append(char)
                }
            } else if (char == '"') {
                quoted = true
            } else if (char == separator) {
                row.add(cell.toString())
                cell.setLength(0)
            } else if (char == '\n' || char == '\r') {
                // «\r\n» is one line end.
                if (char == '\r' && index + 1 < chars.length && chars[index + 1] == '\n') index += 1
                row.add(cell.toString())
                cell.setLength(0)
                rows.add(row)
                row = mutableListOf()
            } else {
                cell.append(char)
            }
            index += 1
        }
        if (cell.isNotEmpty() || row.isNotEmpty()) {
            row.add(cell.toString())
            rows.add(row)
        }
        return rows
    }
}
