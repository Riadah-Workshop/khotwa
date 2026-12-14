package com.riadah.khotwa.absence

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.RollClass
import com.riadah.khotwa.core.RollCounts
import com.riadah.khotwa.core.RollDay
import com.riadah.khotwa.core.RollStudent
import com.riadah.khotwa.core.RollWindow
import com.riadah.khotwa.features.absence.AbsenceStore
import com.riadah.khotwa.features.absence.CRC32
import com.riadah.khotwa.features.absence.NoorReport
import com.riadah.khotwa.features.absence.Xlsx
import com.riadah.khotwa.features.absence.ZipReader
import com.riadah.khotwa.features.absence.ZipWriter
import java.util.Base64
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** AbsenceReportTests.swift: the zip and xlsx writer and reader, Noor's grade and class codes, the sorted list and the student numbers. */
class AbsenceReportTest {
    private fun found(result: NoorReport.FileResult, what: String): NoorReport.Numbers {
        if (result is NoorReport.FileResult.Found) return result.numbers
        fail(what)
        throw IllegalStateException(what)
    }

    @Test
    fun crc32KnownValue() {
        assertEquals(0xCBF43926L, CRC32.checksum("123456789".toByteArray(Charsets.UTF_8)))
        assertEquals(0L, CRC32.checksum(ByteArray(0)))
    }

    @Test
    fun zipRoundTripStoredAndDeflated() {
        val writer = ZipWriter()
        val long = "خطوة khotwa ".repeat(400)
        writer.add("a.txt", "hi".toByteArray(Charsets.UTF_8))
        writer.add("dir/b.txt", long.toByteArray(Charsets.UTF_8))
        val reader = ZipReader(writer.finish())
        assertEquals(setOf("a.txt", "dir/b.txt"), reader.names.toSet())
        assertEquals("hi", String(reader.file("a.txt"), Charsets.UTF_8))
        assertEquals(long, String(reader.file("dir/b.txt"), Charsets.UTF_8))
    }

    @Test
    fun zipRefusesNonZipData() {
        assertTrue(runCatching { ZipReader("not a zip file at all, just text".toByteArray(Charsets.UTF_8)) }.isFailure)
        assertTrue(runCatching { ZipReader(ByteArray(0)) }.isFailure)
    }

    @Test
    fun xlsxWriteThenReadKeepsEveryCell() {
        val rows = listOf(listOf("رقم الطالب", "اسم الطالب"), listOf("", "سارة <أحمد> & \"ابنة\""), listOf("123456", "=SUM(A1)"))
        val data = Xlsx.make(sheet = "الغياب", rows = rows, widths = listOf(16, 34), rightToLeft = true)
        val tables = Xlsx.tables(data)
        assertEquals(1, tables.size)
        assertEquals(rows, tables[0])
    }

    @Test
    fun columnNames() {
        assertEquals("A", Xlsx.columnName(0))
        assertEquals("Z", Xlsx.columnName(25))
        assertEquals("AA", Xlsx.columnName(26))
        assertEquals(2, Xlsx.column("C5"))
        assertEquals(26, Xlsx.column("AA1"))
    }

    @Test
    fun sheetNamesAreWhatExcelAccepts() {
        assertEquals("abc", Xlsx.sheetName("a/b:c"))
        assertEquals(6, Xlsx.sheetName("").length)
        assertEquals(31, Xlsx.sheetName("x".repeat(50)).length)
    }

    @Test
    fun gradesClassesAndText() {
        assertEquals(4, NoorReport.gradeNumber("الصف الرابع"))
        assertEquals(4, NoorReport.gradeNumber("الرابع"))
        assertEquals(4, NoorReport.gradeNumber("Grade 4"))
        assertEquals(0, NoorReport.gradeNumber("الصف الأول المتوسط"))
        assertEquals(0, NoorReport.gradeNumber("الصف الثالث الثانوي"))
        assertEquals("0430", NoorReport.gradeCode("الصف الرابع"))
        assertEquals("0630", NoorReport.gradeCode("السادس"))
        assertEquals("1", NoorReport.classNumber("أ"))
        assertEquals("5", NoorReport.classNumber("هـ"))
        assertEquals("", NoorReport.classNumber("س"))
        assertEquals("احمد 3ه", NoorReport.norm("  أَحْمَد   ٣ة "))
        assertEquals(4, NoorReport.codeToGrade("0430"))
        assertEquals(6, NoorReport.codeToGrade("٠٦٣٠"))
        assertNull(NoorReport.codeToGrade("0730"))
        assertEquals("ب", NoorReport.codeToLetter("2"))
        assertNull(NoorReport.codeToLetter("11"))
    }

    @Test
    fun theListIsSortedByGradeThenClassThenName() {
        val rows = listOf(
            NoorReport.Row(name = "ب طالب", grade = "الصف الثاني", classroom = "أ", status = "absent"),
            NoorReport.Row(name = "ز طالب", grade = "الصف الأول", classroom = "ب", status = "absent"),
            NoorReport.Row(name = "أ طالب", grade = "الصف الأول", classroom = "ب", status = "absent"),
            NoorReport.Row(name = "ج طالب", grade = "الصف الأول", classroom = "أ", status = "late"),
            NoorReport.Row(name = "حاضر", grade = "الصف الأول", classroom = "أ", status = "present"),
        )
        val withoutLate = NoorReport.rows(rows, day = "2026-12-11", includeLate = false, numbers = emptyMap())
        assertEquals(NoorReport.heading, withoutLate[0])
        assertEquals(listOf("أ طالب", "ز طالب", "ب طالب"), withoutLate.drop(1).map { it[1] })
        val withLate = NoorReport.rows(rows, day = "2026-12-11", includeLate = true, numbers = emptyMap())
        assertEquals(listOf("ج طالب", "أ طالب", "ز طالب", "ب طالب"), withLate.drop(1).map { it[1] })
        assertEquals(NoorReport.lateText, withLate[1][6])
        assertEquals("0130", withLate[2][2])
        assertEquals("2", withLate[2][3])
        assertEquals("2026-12-11", withLate[2][7])
    }

    @Test
    fun noorStudentNumbersAreMatchedAndAmbiguousOnesDropped() {
        val table = listOf(
            listOf("", ""),
            listOf("رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل", "الجوال"),
            listOf("1000000001", "سارة أحمد", "0430", "1", ""),
            listOf("1000000002", "خالد عمر", "0430", "2", ""),
            listOf("1000000003", "خالد عمر", "0430", "2", ""),
            listOf("abc", "بلا رقم", "0430", "1", ""),
        )
        val found = requireNotNull(NoorReport.numbers(listOf(table)))
        assertEquals(3, found.rows)
        assertEquals(1, found.ambiguous)
        val key = NoorReport.key(name = "سارة  أحمد", grade = "الصف الرابع", classroom = "أ")
        assertEquals("1000000001", found.map[key])
        assertNull(found.map[NoorReport.key(name = "خالد عمر", grade = "الرابع", classroom = "ب")])
        val list = NoorReport.rows(
            listOf(NoorReport.Row(name = "سارة أحمد", grade = "الصف الرابع", classroom = "أ", status = "absent")),
            day = "2026-12-11",
            includeLate = false,
            numbers = found.map,
        )
        assertEquals("1000000001", list[1][0])
        assertNull(NoorReport.numbers(listOf(listOf(listOf("a", "b"), listOf("1", "2")))))
    }

    @Test
    fun aNoorFileInXlsxAndCsvIsRead() {
        val rows = listOf(listOf("رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل"), listOf("2000000001", "نورة سعد", "0130", "1"))
        val xlsx = Xlsx.make(sheet = "Students", rows = rows, widths = emptyList(), rightToLeft = false)
        val fromXlsx = found(NoorReport.read(xlsx, ext = "xlsx"), "the xlsx was not read")
        assertEquals(1, fromXlsx.rows)
        val csv = "\uFEFFرقم الطالب,اسم الطالب,رقم الصف,الفصل\r\n2000000001,\"نورة سعد\",0130,1\r\n"
        val fromCsv = found(NoorReport.read(csv.toByteArray(Charsets.UTF_8), ext = "csv"), "the csv was not read")
        assertEquals(fromXlsx.map, fromCsv.map)
        assertEquals(NoorReport.FileResult.Unreadable, NoorReport.read("not a file".toByteArray(Charsets.UTF_8), ext = "xlsx"))
        assertEquals(NoorReport.FileResult.NotNoor, NoorReport.read("a,b\n1,2\n".toByteArray(Charsets.UTF_8), ext = "csv"))
    }

    @Test
    fun theReportFileIsBuiltFromTheRoll() {
        val api = ApiClient(CookieJar.NO_COOKIES, "https://example.test/".toHttpUrl(), "https://example.test", OkHttpClient())
        val store = AbsenceStore(api, LanguageStore(null, AppLanguage.AR), null)
        store.day = RollDay(
            day = "2026-12-11",
            window = RollWindow(open = true, closesAt = "10:00", minutesLeft = 30),
            officer = "م",
            school = "مدرسة",
            classes = listOf(
                RollClass(
                    grade = "الصف الأول",
                    classroom = "أ",
                    revision = 1,
                    students = listOf(
                        RollStudent(id = "1", name = "سارة", status = "absent"),
                        RollStudent(id = "2", name = "علي", status = "present"),
                        RollStudent(id = "3", name = "ليلى", status = "late"),
                    ),
                ),
            ),
            counts = RollCounts(absent = 1, present = 1, late = 1, unmarked = 0),
        )
        store.rebuildReport()
        assertEquals(2, store.reportRows.size)
        val file = requireNotNull(store.reportFile)
        assertEquals("noor-absence-2026-12-11.xlsx", file.name)
        val back = Xlsx.tables(file.data)
        assertEquals(store.reportRows, back[0])
        val before = store.reportKey
        store.includeLate = true
        assertNotEquals(before, store.reportKey)
        store.rebuildReport()
        assertEquals(3, store.reportRows.size)
    }

    @Test
    fun studentFilesFromOtherProgramsAreRead() {
        val key = NoorReport.key(name = "سارة أحمد الحربي", grade = "الصف الرابع", classroom = "أ")
        val fromPython = Base64.getDecoder().decode(AbsenceFixtures.noorXlsxOpenpyxl)
        val first = found(NoorReport.read(fromPython, ext = "xlsx"), "the openpyxl file was not read")
        assertEquals(3, first.rows)
        assertEquals("1000000001", first.map[key])
        assertEquals("1000000002", first.map[NoorReport.key(name = "خالد عمر العتيبي", grade = "الرابع", classroom = "ب")])
        assertEquals("1000000003", first.map[NoorReport.key(name = "نورة سعد", grade = "الصف الأول", classroom = "أ")])
        val fromOffice = Base64.getDecoder().decode(AbsenceFixtures.noorXlsxLibreOffice)
        val second = found(NoorReport.read(fromOffice, ext = "xlsx"), "the LibreOffice file was not read")
        assertEquals(2, second.rows)
        assertEquals("1000000001", second.map[key])
    }
}
