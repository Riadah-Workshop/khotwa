import Foundation

/// A one-sheet Excel file (.xlsx) from rows of text, and the tables of a .xlsx read back. Text only: that is all the absence list and a Noor
/// student file hold. Text goes in as inline strings, so a name that starts with «=» or «+» is never a formula.
enum Xlsx {
    // MARK: Writing

    static func escape(_ text: String) -> String {
        var out = ""
        for scalar in text.unicodeScalars {
            switch scalar {
            case "&": out += "&amp;"
            case "<": out += "&lt;"
            case ">": out += "&gt;"
            case "\"": out += "&quot;"
            default:
                // XML 1.0 has no room for most control characters.
                if scalar.value < 32 && scalar.value != 9 && scalar.value != 10 && scalar.value != 13 { continue }
                out.unicodeScalars.append(scalar)
            }
        }
        return out
    }

    /// «A», «B», … «Z», «AA» for column 0, 1, … 25, 26.
    static func columnName(_ index: Int) -> String {
        var number = index + 1
        var name = ""
        while number > 0 {
            let letter = (number - 1) % 26
            name = String(UnicodeScalar(UInt8(65 + letter))) + name
            number = (number - 1) / 26
        }
        return name
    }

    /// A sheet name Excel accepts: at most 31 characters, none of  \ / ? * [ ] :
    static func sheetName(_ text: String) -> String {
        let bad = Set("\\/?*[]:")
        let cleaned = String(text.filter { !bad.contains($0) }.prefix(31))
        return cleaned.isEmpty ? "Sheet1" : cleaned
    }

    static func make(sheet: String, rows: [[String]], widths: [Int], rightToLeft: Bool) -> Data {
        var zip = ZipWriter()
        zip.add("[Content_Types].xml", Data(contentTypes.utf8))
        zip.add("_rels/.rels", Data(rootRelations.utf8))
        zip.add("xl/workbook.xml", Data(workbook(sheet).utf8))
        zip.add("xl/_rels/workbook.xml.rels", Data(workbookRelations.utf8))
        zip.add("xl/styles.xml", Data(styles.utf8))
        zip.add("xl/worksheets/sheet1.xml", Data(worksheet(rows: rows, widths: widths, rightToLeft: rightToLeft).utf8))
        return zip.finish()
    }

    private static let header = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n"
    private static let mainNamespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    private static let relNamespace = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    private static let packageRelations = "http://schemas.openxmlformats.org/package/2006/relationships"

    private static var contentTypes: String {
        let sheetType = "application/vnd.openxmlformats-officedocument.spreadsheetml"
        var text = header + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
        text += "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
        text += "<Default Extension=\"xml\" ContentType=\"application/xml\"/>"
        text += "<Override PartName=\"/xl/workbook.xml\" ContentType=\"" + sheetType + ".sheet.main+xml\"/>"
        text += "<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"" + sheetType + ".worksheet+xml\"/>"
        text += "<Override PartName=\"/xl/styles.xml\" ContentType=\"" + sheetType + ".styles+xml\"/>"
        text += "</Types>"
        return text
    }

    private static var rootRelations: String {
        var text = header + "<Relationships xmlns=\"" + packageRelations + "\">"
        text += "<Relationship Id=\"rId1\" Type=\"" + relNamespace + "/officeDocument\" Target=\"xl/workbook.xml\"/>"
        text += "</Relationships>"
        return text
    }

    private static func workbook(_ sheet: String) -> String {
        var text = header + "<workbook xmlns=\"" + mainNamespace + "\" xmlns:r=\"" + relNamespace + "\">"
        text += "<sheets><sheet name=\"" + escape(sheetName(sheet)) + "\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>"
        return text
    }

    private static var workbookRelations: String {
        var text = header + "<Relationships xmlns=\"" + packageRelations + "\">"
        text += "<Relationship Id=\"rId1\" Type=\"" + relNamespace + "/worksheet\" Target=\"worksheets/sheet1.xml\"/>"
        text += "<Relationship Id=\"rId2\" Type=\"" + relNamespace + "/styles\" Target=\"styles.xml\"/>"
        text += "</Relationships>"
        return text
    }

    /// Two cell styles: 0 is plain, 1 is bold (the heading row).
    private static var styles: String {
        var text = header + "<styleSheet xmlns=\"" + mainNamespace + "\">"
        text += "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>"
        text += "<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>"
        text += "<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>"
        text += "<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>"
        text += "<cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>"
        text += "<xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs>"
        text += "</styleSheet>"
        return text
    }

    private static func worksheet(rows: [[String]], widths: [Int], rightToLeft: Bool) -> String {
        var text = header + "<worksheet xmlns=\"" + mainNamespace + "\">"
        text += "<sheetViews><sheetView workbookViewId=\"0\"" + (rightToLeft ? " rightToLeft=\"1\"" : "") + "/></sheetViews>"
        if !widths.isEmpty {
            text += "<cols>"
            for (index, width) in widths.enumerated() {
                text += "<col min=\"\(index + 1)\" max=\"\(index + 1)\" width=\"\(width)\" customWidth=\"1\"/>"
            }
            text += "</cols>"
        }
        text += "<sheetData>"
        for (rowIndex, row) in rows.enumerated() {
            text += "<row r=\"\(rowIndex + 1)\">"
            for (columnIndex, value) in row.enumerated() where !value.isEmpty {
                let ref = columnName(columnIndex) + String(rowIndex + 1)
                let style = rowIndex == 0 ? " s=\"1\"" : ""
                text += "<c r=\"" + ref + "\" t=\"inlineStr\"" + style + "><is><t xml:space=\"preserve\">" + escape(value) + "</t></is></c>"
            }
            text += "</row>"
        }
        text += "</sheetData></worksheet>"
        return text
    }

    // MARK: Reading

    /// Every sheet of a .xlsx as rows of text (a missing cell is an empty string). Throws when it is not a readable .xlsx.
    static func tables(from data: Data) throws -> [[[String]]] {
        let zip = try ZipReader(data)
        guard zip.contains("xl/workbook.xml") else { throw ZipError.notAZip }
        var shared: [String] = []
        if zip.contains("xl/sharedStrings.xml") {
            let reader = SharedStringsReader()
            try reader.parse(try zip.file("xl/sharedStrings.xml"))
            shared = reader.strings
        }
        let sheets = zip.names.filter { $0.hasPrefix("xl/worksheets/sheet") && $0.hasSuffix(".xml") }.sorted { number(in: $0) < number(in: $1) }
        var tables: [[[String]]] = []
        for name in sheets {
            let reader = SheetReader(shared: shared)
            try reader.parse(try zip.file(name))
            tables.append(reader.rows)
        }
        return tables
    }

    private static func number(in name: String) -> Int {
        Int(name.filter { $0.isNumber }) ?? 0
    }

    /// The column of a cell reference («C5» → 2).
    static func column(of reference: String) -> Int {
        var value = 0
        for scalar in reference.unicodeScalars {
            guard scalar.value >= 65 && scalar.value <= 90 else { break }
            value = value * 26 + Int(scalar.value - 64)
        }
        return max(0, value - 1)
    }
}

/// The shared strings of a workbook: one entry per <si>, with every <t> of it joined (rich text has several; phonetic runs are skipped).
private final class SharedStringsReader: NSObject, XMLParserDelegate {
    var strings: [String] = []
    private var current = ""
    private var inText = false
    private var skipDepth = 0
    private var inItem = false

    func parse(_ data: Data) throws {
        let parser = XMLParser(data: data)
        parser.delegate = self
        parser.shouldResolveExternalEntities = false
        guard parser.parse() else { throw ZipError.unreadable }
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
        switch name {
        case "si": inItem = true; current = ""
        case "rPh": skipDepth += 1
        case "t": inText = inItem && skipDepth == 0
        default: break
        }
    }

    func parser(_ parser: XMLParser, foundCharacters text: String) {
        if inText { current += text }
    }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        switch name {
        case "t": inText = false
        case "rPh": skipDepth = max(0, skipDepth - 1)
        case "si": strings.append(current); inItem = false
        default: break
        }
    }
}

/// One worksheet: its cells placed by their reference, so a gap stays a gap.
private final class SheetReader: NSObject, XMLParserDelegate {
    var rows: [[String]] = []
    private let shared: [String]
    private var row: [String] = []
    private var column = 0
    private var kind = ""
    private var value = ""
    private var inValue = false
    private var inInline = false

    init(shared: [String]) { self.shared = shared }

    func parse(_ data: Data) throws {
        let parser = XMLParser(data: data)
        parser.delegate = self
        parser.shouldResolveExternalEntities = false
        guard parser.parse() else { throw ZipError.unreadable }
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
        switch name {
        case "row": row = []
        case "c":
            column = attributes["r"].map { Xlsx.column(of: $0) } ?? row.count
            kind = attributes["t"] ?? ""
            value = ""
        case "v": inValue = true
        case "t": inInline = kind == "inlineStr"
        default: break
        }
    }

    func parser(_ parser: XMLParser, foundCharacters text: String) {
        if inValue || inInline { value += text }
    }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        switch name {
        case "v": inValue = false
        case "t": inInline = false
        case "c":
            var text = value
            if kind == "s", let index = Int(value.trimmed), index >= 0, index < shared.count { text = shared[index] }
            while row.count < column { row.append("") }
            if row.count == column { row.append(text) } else { row[column] = text }
        case "row": rows.append(row)
        default: break
        }
    }
}
