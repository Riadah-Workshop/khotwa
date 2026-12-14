package com.riadah.khotwa.features.absence

import org.xml.sax.Attributes
import org.xml.sax.InputSource
import org.xml.sax.helpers.DefaultHandler
import java.io.ByteArrayInputStream
import javax.xml.parsers.SAXParserFactory

/**
 * A one-sheet Excel file (.xlsx) from rows of text, and the tables of a .xlsx read back (ios/Khotwa/Core/Xlsx.swift). Text only: that is
 * all the absence list and a Noor student file hold. Text goes in as inline strings, so a name that starts with «=» or «+» is never a formula.
 */
object Xlsx {
    // MARK: Writing

    fun escape(text: String): String {
        val out = StringBuilder(text.length)
        var index = 0
        while (index < text.length) {
            val code = text.codePointAt(index)
            index += Character.charCount(code)
            when (code) {
                '&'.code -> out.append("&amp;")
                '<'.code -> out.append("&lt;")
                '>'.code -> out.append("&gt;")
                '"'.code -> out.append("&quot;")
                else -> {
                    // XML 1.0 has no room for most control characters.
                    if (code < 32 && code != 9 && code != 10 && code != 13) continue
                    out.appendCodePoint(code)
                }
            }
        }
        return out.toString()
    }

    /** «A», «B», … «Z», «AA» for column 0, 1, … 25, 26. */
    fun columnName(index: Int): String {
        var number = index + 1
        var name = ""
        while (number > 0) {
            val letter = (number - 1) % 26
            name = (65 + letter).toChar().toString() + name
            number = (number - 1) / 26
        }
        return name
    }

    /** A sheet name Excel accepts: at most 31 characters, none of  \ / ? * [ ] : */
    fun sheetName(text: String): String {
        val bad = "\\/?*[]:"
        val filtered = text.filter { it !in bad }
        val end = if (filtered.codePointCount(0, filtered.length) > 31) filtered.offsetByCodePoints(0, 31) else filtered.length
        val cleaned = filtered.substring(0, end)
        return cleaned.ifEmpty { "Sheet1" }
    }

    fun make(sheet: String, rows: List<List<String>>, widths: List<Int>, rightToLeft: Boolean): ByteArray {
        val zip = ZipWriter()
        zip.add("[Content_Types].xml", contentTypes.toByteArray(Charsets.UTF_8))
        zip.add("_rels/.rels", rootRelations.toByteArray(Charsets.UTF_8))
        zip.add("xl/workbook.xml", workbook(sheet).toByteArray(Charsets.UTF_8))
        zip.add("xl/_rels/workbook.xml.rels", workbookRelations.toByteArray(Charsets.UTF_8))
        zip.add("xl/styles.xml", styles.toByteArray(Charsets.UTF_8))
        zip.add("xl/worksheets/sheet1.xml", worksheet(rows, widths, rightToLeft).toByteArray(Charsets.UTF_8))
        return zip.finish()
    }

    private const val HEADER = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n"
    private const val MAIN_NAMESPACE = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    private const val REL_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    private const val PACKAGE_RELATIONS = "http://schemas.openxmlformats.org/package/2006/relationships"

    private val contentTypes: String
        get() {
            val sheetType = "application/vnd.openxmlformats-officedocument.spreadsheetml"
            var text = HEADER + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
            text += "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
            text += "<Default Extension=\"xml\" ContentType=\"application/xml\"/>"
            text += "<Override PartName=\"/xl/workbook.xml\" ContentType=\"" + sheetType + ".sheet.main+xml\"/>"
            text += "<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"" + sheetType + ".worksheet+xml\"/>"
            text += "<Override PartName=\"/xl/styles.xml\" ContentType=\"" + sheetType + ".styles+xml\"/>"
            text += "</Types>"
            return text
        }

    private val rootRelations: String
        get() {
            var text = HEADER + "<Relationships xmlns=\"" + PACKAGE_RELATIONS + "\">"
            text += "<Relationship Id=\"rId1\" Type=\"" + REL_NAMESPACE + "/officeDocument\" Target=\"xl/workbook.xml\"/>"
            text += "</Relationships>"
            return text
        }

    private fun workbook(sheet: String): String {
        var text = HEADER + "<workbook xmlns=\"" + MAIN_NAMESPACE + "\" xmlns:r=\"" + REL_NAMESPACE + "\">"
        text += "<sheets><sheet name=\"" + escape(sheetName(sheet)) + "\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>"
        return text
    }

    private val workbookRelations: String
        get() {
            var text = HEADER + "<Relationships xmlns=\"" + PACKAGE_RELATIONS + "\">"
            text += "<Relationship Id=\"rId1\" Type=\"" + REL_NAMESPACE + "/worksheet\" Target=\"worksheets/sheet1.xml\"/>"
            text += "<Relationship Id=\"rId2\" Type=\"" + REL_NAMESPACE + "/styles\" Target=\"styles.xml\"/>"
            text += "</Relationships>"
            return text
        }

    /** Two cell styles: 0 is plain, 1 is bold (the heading row). */
    private val styles: String
        get() {
            var text = HEADER + "<styleSheet xmlns=\"" + MAIN_NAMESPACE + "\">"
            text += "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>"
            text += "<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>"
            text += "<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>"
            text += "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>"
            text += "<cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>"
            text += "<xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs>"
            text += "</styleSheet>"
            return text
        }

    private fun worksheet(rows: List<List<String>>, widths: List<Int>, rightToLeft: Boolean): String {
        val text = StringBuilder()
        text.append(HEADER).append("<worksheet xmlns=\"").append(MAIN_NAMESPACE).append("\">")
        text.append("<sheetViews><sheetView workbookViewId=\"0\"").append(if (rightToLeft) " rightToLeft=\"1\"" else "").append("/></sheetViews>")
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
                    text.append("<c r=\"").append(ref).append("\" t=\"inlineStr\"").append(style)
                        .append("><is><t xml:space=\"preserve\">").append(escape(value)).append("</t></is></c>")
                }
            }
            text.append("</row>")
        }
        text.append("</sheetData></worksheet>")
        return text.toString()
    }

    // MARK: Reading

    /** Every sheet of a .xlsx as rows of text (a missing cell is an empty string). Throws when it is not a readable .xlsx. */
    fun tables(data: ByteArray): List<List<List<String>>> {
        val zip = ZipReader(data)
        if (!zip.contains("xl/workbook.xml")) throw ZipError.NotAZip
        var shared: List<String> = emptyList()
        if (zip.contains("xl/sharedStrings.xml")) {
            val reader = SharedStringsReader()
            parse(zip.file("xl/sharedStrings.xml"), reader)
            shared = reader.strings
        }
        val sheets = zip.names.filter { it.startsWith("xl/worksheets/sheet") && it.endsWith(".xml") }.sortedBy { number(it) }
        val tables = mutableListOf<List<List<String>>>()
        for (name in sheets) {
            val reader = SheetReader(shared)
            parse(zip.file(name), reader)
            tables.add(reader.rows)
        }
        return tables
    }

    private fun number(name: String): Int = name.filter { it.isDigit() }.toIntOrNull() ?: 0

    /** The column of a cell reference («C5» → 2). */
    fun column(reference: String): Int {
        var value = 0
        for (char in reference) {
            if (char.code < 65 || char.code > 90) break
            value = value * 26 + (char.code - 64)
        }
        return maxOf(0, value - 1)
    }

    /** SAX with namespaces on (elements are matched by their local name) and no external entities or DTDs. */
    private fun parse(data: ByteArray, handler: DefaultHandler) {
        try {
            val factory = SAXParserFactory.newInstance()
            factory.isNamespaceAware = true
            // Not every parser knows every feature (Android's does not): a refusal leaves the default, which loads nothing external there.
            for ((feature, on) in listOf(
                "http://xml.org/sax/features/external-general-entities" to false,
                "http://xml.org/sax/features/external-parameter-entities" to false,
                "http://apache.org/xml/features/nonvalidating/load-external-dtd" to false,
            )) {
                runCatching { factory.setFeature(feature, on) }
            }
            factory.newSAXParser().parse(InputSource(ByteArrayInputStream(data)), handler)
        } catch (error: ZipError) {
            throw error
        } catch (error: Exception) {
            throw ZipError.Unreadable
        }
    }
}

private fun nameOf(localName: String?, qName: String?): String =
    if (!localName.isNullOrEmpty()) localName else (qName ?: "").substringAfter(':')

/** The shared strings of a workbook: one entry per <si>, with every <t> of it joined (rich text has several; phonetic runs are skipped). */
private class SharedStringsReader : DefaultHandler() {
    val strings = mutableListOf<String>()
    private val current = StringBuilder()
    private var inText = false
    private var skipDepth = 0
    private var inItem = false

    override fun startElement(uri: String?, localName: String?, qName: String?, attributes: Attributes?) {
        when (nameOf(localName, qName)) {
            "si" -> { inItem = true; current.setLength(0) }
            "rPh" -> skipDepth += 1
            "t" -> inText = inItem && skipDepth == 0
        }
    }

    override fun characters(ch: CharArray?, start: Int, length: Int) {
        if (inText && ch != null) current.append(ch, start, length)
    }

    override fun endElement(uri: String?, localName: String?, qName: String?) {
        when (nameOf(localName, qName)) {
            "t" -> inText = false
            "rPh" -> skipDepth = maxOf(0, skipDepth - 1)
            "si" -> { strings.add(current.toString()); inItem = false }
        }
    }
}

/** One worksheet: its cells placed by their reference, so a gap stays a gap. */
private class SheetReader(private val shared: List<String>) : DefaultHandler() {
    val rows = mutableListOf<List<String>>()
    private var row = mutableListOf<String>()
    private var column = 0
    private var kind = ""
    private val value = StringBuilder()
    private var inValue = false
    private var inInline = false

    override fun startElement(uri: String?, localName: String?, qName: String?, attributes: Attributes?) {
        when (nameOf(localName, qName)) {
            "row" -> row = mutableListOf()
            "c" -> {
                column = attributes?.getValue("r")?.let { Xlsx.column(it) } ?: row.size
                kind = attributes?.getValue("t") ?: ""
                value.setLength(0)
            }
            "v" -> inValue = true
            "t" -> inInline = kind == "inlineStr"
        }
    }

    override fun characters(ch: CharArray?, start: Int, length: Int) {
        if ((inValue || inInline) && ch != null) value.append(ch, start, length)
    }

    override fun endElement(uri: String?, localName: String?, qName: String?) {
        when (nameOf(localName, qName)) {
            "v" -> inValue = false
            "t" -> inInline = false
            "c" -> {
                var text = value.toString()
                if (kind == "s") {
                    val index = text.trim().toIntOrNull()
                    if (index != null && index >= 0 && index < shared.size) text = shared[index]
                }
                while (row.size < column) row.add("")
                if (row.size == column) row.add(text) else row[column] = text
            }
            "row" -> rows.add(row)
        }
    }
}
