package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportRange
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * An Excel file made from the report, ready for the share sheet. On iOS it is a file in the temporary folder; here the bytes are kept and
 * `Share.shareFile` writes them to the app's share folder when the person shares them.
 */
class ReportExportFile(
    /** «classes» or «students». */
    val id: String,
    /** «attendance-detail-2026-12-01_2026-12-11-classes.xlsx». */
    val fileName: String,
    val data: ByteArray,
) {
    override fun equals(other: Any?): Boolean =
        other is ReportExportFile && other.id == id && other.fileName == fileName && other.data.contentEquals(data)

    override fun hashCode(): Int = (id.hashCode() * 31 + fileName.hashCode()) * 31 + data.contentHashCode()

    companion object {
        const val MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    }
}

/**
 * The Excel files of an attendance report, the same as the website's «تصدير الفصول» and «تصدير الطلاب» (lib/attendance-stats.ts
 * reportSheets): one file for the classes and, in a detailed report, one for the students. Every cell is text, so nothing is ever run as a
 * formula.
 */
object ReportExport {
    data class Sheet(val name: String, val rows: List<List<String>>)

    private fun cell(value: Double?): String = value?.let { ReportLogic.number(it) } ?: ""

    /** The classes sheet, then (a detailed report with students) the students sheet. */
    fun sheets(report: ReportData, arabic: Boolean): List<Sheet> {
        fun t(ar: String, en: String): String = if (arabic) ar else en
        val measures = listOf(t("حاضر", "Present"), t("متأخر", "Late"), t("غائب", "Absent"), t("نسبة الحضور %", "Attendance %"), t("نسبة الغياب %", "Absence %"))
        val ranked = ReportLogic.rank(ReportLogic.sortedClasses(report.classes), RankBy.ABSENCE_RATE)
        val classRows = mutableListOf(listOf(t("الصف", "Grade"), t("الفصل", "Class"), t("الطلاب", "Students")) + measures)
        for (item in ranked) {
            val row = item.row
            val counts = listOf(row.present.toString(), row.late.toString(), row.absent.toString(), cell(item.totals.attendanceRate), cell(item.totals.absenceRate))
            classRows.add(listOf(row.grade, row.classroom, row.students.toString()) + counts)
        }
        val out = mutableListOf(Sheet(t("الفصول", "Classes"), classRows))
        val students = report.students
        if (report.mode == "detail" && students != null) {
            val rows = mutableListOf(listOf(t("الاسم", "Name"), t("الصف", "Grade"), t("الفصل", "Class")) + measures)
            for (student in ReportLogic.sortStudents(students, StudentSort.ABSENT)) {
                val found = ReportLogic.totals(student)
                val counts = listOf(student.present.toString(), student.late.toString(), student.absent.toString(), cell(found.attendanceRate), cell(found.absenceRate))
                rows.add(listOf(student.name, student.grade, student.classroom) + counts)
            }
            out.add(Sheet(t("الطلاب", "Students"), rows))
        }
        return out
    }

    /** «attendance-detail-2026-12-01_2026-12-11-classes.xlsx» (or «-students», or «summary» for a brief report). */
    fun fileName(range: ReportRange, mode: String, students: Boolean): String =
        "attendance-" + (if (mode == "brief") "summary" else "detail") + "-" + range.from + "_" + range.to + (if (students) "-students" else "-classes") + ".xlsx"

    /** Makes the files; a file that could not be made is left out. */
    fun write(report: ReportData, arabic: Boolean): List<ReportExportFile> {
        val files = mutableListOf<ReportExportFile>()
        sheets(report, arabic).forEachIndexed { index, sheet ->
            val data = try {
                ReportXlsx.make(ReportXlsx.sheetName(sheet.name), sheet.rows, emptyList(), arabic)
            } catch (error: Exception) {
                null
            }
            if (data != null) {
                val name = fileName(report.range, report.mode, index == 1)
                files.add(ReportExportFile(if (index == 1) "students" else "classes", name, data))
            }
        }
        return files
    }
}

/**
 * A one-sheet Excel file (.xlsx) from rows of text (ios Core/Xlsx.swift, its writing half). Text goes in as inline strings, so a name that
 * starts with «=» or «+» is never a formula. The zip is made with java.util.zip (every part deflated).
 */
internal object ReportXlsx {
    fun escape(text: String): String {
        val out = StringBuilder()
        var index = 0
        while (index < text.length) {
            val code = text.codePointAt(index)
            when (code) {
                '&'.code -> out.append("&amp;")
                '<'.code -> out.append("&lt;")
                '>'.code -> out.append("&gt;")
                '"'.code -> out.append("&quot;")
                else -> {
                    // XML 1.0 has no room for most control characters.
                    if (!(code < 32 && code != 9 && code != 10 && code != 13)) out.appendCodePoint(code)
                }
            }
            index += Character.charCount(code)
        }
        return out.toString()
    }

    /** «A», «B», … «Z», «AA» for column 0, 1, … 25, 26. */
    fun columnName(index: Int): String {
        var number = index + 1
        var name = ""
        while (number > 0) {
            val letter = (number - 1) % 26
            name = ('A' + letter).toString() + name
            number = (number - 1) / 26
        }
        return name
    }

    /** A sheet name Excel accepts: at most 31 characters, none of  \ / ? * [ ] : */
    fun sheetName(text: String): String {
        val bad = "\\/?*[]:"
        val cleaned = text.filter { it !in bad }.take(31)
        return cleaned.ifEmpty { "Sheet1" }
    }

    fun make(sheet: String, rows: List<List<String>>, widths: List<Int>, rightToLeft: Boolean): ByteArray {
        val bytes = ByteArrayOutputStream()
        ZipOutputStream(bytes, Charsets.UTF_8).use { zip ->
            fun add(name: String, text: String) {
                zip.putNextEntry(ZipEntry(name))
                zip.write(text.toByteArray(Charsets.UTF_8))
                zip.closeEntry()
            }
            add("[Content_Types].xml", contentTypes)
            add("_rels/.rels", rootRelations)
            add("xl/workbook.xml", workbook(sheet))
            add("xl/_rels/workbook.xml.rels", workbookRelations)
            add("xl/styles.xml", styles)
            add("xl/worksheets/sheet1.xml", worksheet(rows, widths, rightToLeft))
        }
        return bytes.toByteArray()
    }

    private const val HEADER = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n"
    private const val MAIN_NAMESPACE = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    private const val REL_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    private const val PACKAGE_RELATIONS = "http://schemas.openxmlformats.org/package/2006/relationships"

    private val contentTypes: String
        get() {
            val sheetType = "application/vnd.openxmlformats-officedocument.spreadsheetml"
            val text = StringBuilder(HEADER + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">")
            text.append("<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>")
            text.append("<Default Extension=\"xml\" ContentType=\"application/xml\"/>")
            text.append("<Override PartName=\"/xl/workbook.xml\" ContentType=\"$sheetType.sheet.main+xml\"/>")
            text.append("<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"$sheetType.worksheet+xml\"/>")
            text.append("<Override PartName=\"/xl/styles.xml\" ContentType=\"$sheetType.styles+xml\"/>")
            text.append("</Types>")
            return text.toString()
        }

    private val rootRelations: String
        get() = HEADER + "<Relationships xmlns=\"" + PACKAGE_RELATIONS + "\">" +
            "<Relationship Id=\"rId1\" Type=\"" + REL_NAMESPACE + "/officeDocument\" Target=\"xl/workbook.xml\"/>" +
            "</Relationships>"

    private fun workbook(sheet: String): String =
        HEADER + "<workbook xmlns=\"" + MAIN_NAMESPACE + "\" xmlns:r=\"" + REL_NAMESPACE + "\">" +
            "<sheets><sheet name=\"" + escape(sheetName(sheet)) + "\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>"

    private val workbookRelations: String
        get() = HEADER + "<Relationships xmlns=\"" + PACKAGE_RELATIONS + "\">" +
            "<Relationship Id=\"rId1\" Type=\"" + REL_NAMESPACE + "/worksheet\" Target=\"worksheets/sheet1.xml\"/>" +
            "<Relationship Id=\"rId2\" Type=\"" + REL_NAMESPACE + "/styles\" Target=\"styles.xml\"/>" +
            "</Relationships>"

    /** Two cell styles: 0 is plain, 1 is bold (the heading row). */
    private val styles: String
        get() = HEADER + "<styleSheet xmlns=\"" + MAIN_NAMESPACE + "\">" +
            "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>" +
            "<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>" +
            "<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>" +
            "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>" +
            "<cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>" +
            "<xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs>" +
            "</styleSheet>"

    private fun worksheet(rows: List<List<String>>, widths: List<Int>, rightToLeft: Boolean): String {
        val text = StringBuilder(HEADER + "<worksheet xmlns=\"" + MAIN_NAMESPACE + "\">")
        text.append("<sheetViews><sheetView workbookViewId=\"0\"" + (if (rightToLeft) " rightToLeft=\"1\"" else "") + "/></sheetViews>")
        if (widths.isNotEmpty()) {
            text.append("<cols>")
            widths.forEachIndexed { index, width ->
                text.append("<col min=\"${index + 1}\" max=\"${index + 1}\" width=\"$width\" customWidth=\"1\"/>")
            }
            text.append("</cols>")
        }
        text.append("<sheetData>")
        rows.forEachIndexed { rowIndex, row ->
            text.append("<row r=\"${rowIndex + 1}\">")
            row.forEachIndexed { columnIndex, value ->
                if (value.isNotEmpty()) {
                    val ref = columnName(columnIndex) + (rowIndex + 1).toString()
                    val style = if (rowIndex == 0) " s=\"1\"" else ""
                    text.append("<c r=\"" + ref + "\" t=\"inlineStr\"" + style + "><is><t xml:space=\"preserve\">" + escape(value) + "</t></is></c>")
                }
            }
            text.append("</row>")
        }
        text.append("</sheetData></worksheet>")
        return text.toString()
    }
}
