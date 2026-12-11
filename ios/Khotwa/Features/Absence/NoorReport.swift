import Foundation

/// The absence list in the shape the Noor system's own student file has, and the optional Noor student numbers. The same rules as the website
/// (lib/absence-officer.ts and lib/student-import.ts), kept in step by scripts/test-ios-app.mjs.
enum NoorReport {
    static let heading = ["رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل", "الصف", "الشعبة", "الحالة", "التاريخ"]
    static let widths = [16, 34, 12, 8, 18, 10, 22, 12]
    static let classLetters = ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح", "ط", "ي"]
    static let lateText = "حضر متأخراً للفصول"
    static let absentText = "غائب"
    /// The headings of the Noor student file.
    static let nameHeading = "اسم الطالب"
    static let gradeHeading = "رقم الصف"
    static let classHeading = "الفصل"
    static let numberHeading = "رقم الطالب"

    struct Row: Equatable {
        let name: String
        let grade: String
        let classroom: String
        let status: String
    }

    // MARK: Text, as the website compares it

    /// For comparing: no diacritics or tatweel, one form of alef, yeh and teh marbuta, Western digits, lower case, one space.
    static func norm(_ value: String) -> String {
        var text = value.precomposedStringWithCompatibilityMapping
        var kept = ""
        for scalar in text.unicodeScalars {
            let code = scalar.value
            let control = code < 32 || (code >= 127 && code <= 159)
            let invisible = (code >= 0x200B && code <= 0x200F) || (code >= 0x202A && code <= 0x202E) || (code >= 0x2066 && code <= 0x2069) || code == 0xFEFF
            if control || invisible { continue }
            switch code {
            case 0x0660...0x0669: kept += String(code - 0x0660)
            case 0x06F0...0x06F9: kept += String(code - 0x06F0)
            case 0x064B...0x0670, 0x0640: continue
            case 0x0623, 0x0625, 0x0622, 0x0671: kept += "ا"
            case 0x0649: kept += "ي"
            case 0x0629: kept += "ه"
            default: kept.unicodeScalars.append(scalar)
            }
        }
        text = kept.lowercased()
        return text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    /// Letters and digits only, for matching headings.
    static func compact(_ value: String) -> String {
        let text = norm(value)
        var out = ""
        for scalar in text.unicodeScalars {
            let code = scalar.value
            let keep = (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || (code >= 0x0600 && code <= 0x06FF)
            if keep { out.unicodeScalars.append(scalar) }
        }
        return out
    }

    private static let ordinals: [(String, Int)] = [
        ("حادي عشر", 11), ("ثاني عشر", 12), ("ثالث عشر", 13), ("اول", 1), ("ثاني", 2), ("ثالث", 3), ("رابع", 4), ("خامس", 5), ("سادس", 6),
        ("سابع", 7), ("ثامن", 8), ("تاسع", 9), ("عاشر", 10),
    ]

    private static func matches(_ pattern: String, _ text: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    /// Which of the six primary grades a grade is written as («الرابع», «الصف الرابع», «Grade 4»); 0 for anything else.
    static func gradeNumber(_ grade: String) -> Int {
        let text = norm(grade)
        if text.isEmpty || matches("ثانو|متوسط|secondary|intermediate|middle|high|عشر", text) { return 0 }
        if let found = text.range(of: "(^|\\D)([1-6])(\\D|$)", options: .regularExpression) {
            let piece = text[found].filter { $0.isNumber }
            if let number = Int(piece) { return number }
        }
        for (word, rank) in ordinals where rank <= 6 && text.contains(word) { return rank }
        return 0
    }

    /// Where a grade comes in a school: first grade before second (not alphabetical), primary before intermediate before secondary.
    static func gradeRank(_ grade: String) -> Int {
        let text = norm(grade)
        let stage = matches("ثانو|secondary|high", text) ? 200 : (matches("متوسط|intermediate|middle", text) ? 100 : 0)
        if let found = text.range(of: "\\d+", options: .regularExpression), let number = Int(text[found]) { return stage + min(99, number) }
        for (word, rank) in ordinals where text.contains(word) { return stage + rank }
        return 999
    }

    /// The Noor grade code of a grade written the school's way («الرابع» and «الصف الرابع» are both «0430»); empty when it is not one of the six.
    static func gradeCode(of grade: String) -> String {
        let number = gradeNumber(grade)
        return number >= 1 && number <= 6 ? "0" + String(number) + "30" : ""
    }

    /// The Noor class number of a class letter («أ» is 1, «هـ» is 5); empty when the class is not one of the ten letters.
    static func classNumber(of classroom: String) -> String {
        let wanted = norm(classroom)
        guard let index = classLetters.firstIndex(where: { norm($0) == wanted }) else { return "" }
        return String(index + 1)
    }

    private static func compare(_ a: String, _ b: String) -> ComparisonResult {
        a.compare(b, options: [.numeric, .caseInsensitive, .diacriticInsensitive], range: nil, locale: Locale(identifier: "ar"))
    }

    /// Grade, then class, then name, the way a school lists a roll.
    static func sorted(_ rows: [Row]) -> [Row] {
        rows.sorted { a, b in
            let rankA = gradeRank(a.grade)
            let rankB = gradeRank(b.grade)
            if rankA != rankB { return rankA < rankB }
            let byGrade = compare(norm(a.grade), norm(b.grade))
            if byGrade != .orderedSame { return byGrade == .orderedAscending }
            let byClass = compare(norm(a.classroom), norm(b.classroom))
            if byClass != .orderedSame { return byClass == .orderedAscending }
            return compare(a.name, b.name) == .orderedAscending
        }
    }

    /// The key a student is found by in a Noor file: name, grade number and class letter, each ignoring spelling variants.
    static func key(name: String, grade: String, classroom: String) -> String {
        norm(name) + "|" + String(gradeNumber(grade)) + "|" + norm(classroom)
    }

    // MARK: The list

    /// The heading row, then the absent students (and the late ones when asked), by grade, class and name.
    static func rows(_ students: [Row], day: String, includeLate: Bool, numbers: [String: String]) -> [[String]] {
        let wanted = students.filter { $0.status == "absent" || (includeLate && $0.status == "late") }
        var out: [[String]] = [heading]
        for student in sorted(wanted) {
            let found: String = numbers[key(name: student.name, grade: student.grade, classroom: student.classroom)] ?? ""
            let code: String = gradeCode(of: student.grade)
            let number: String = classNumber(of: student.classroom)
            let gradeColumn: String = code.isEmpty ? student.grade : code
            let classColumn: String = number.isEmpty ? student.classroom : number
            let state: String = student.status == "late" ? lateText : absentText
            var line: [String] = [found, student.name, gradeColumn, classColumn]
            line.append(contentsOf: [student.grade, student.classroom, state, day])
            out.append(line)
        }
        return out
    }

    static func fileName(_ day: String) -> String { "noor-absence-" + day + ".xlsx" }

    // MARK: A Noor student file

    struct Numbers: Equatable {
        let map: [String: String]
        let rows: Int
        let ambiguous: Int
    }

    private static func westernDigits(_ value: String) -> String {
        var out = ""
        for scalar in value.unicodeScalars {
            switch scalar.value {
            case 0x0660...0x0669: out += String(scalar.value - 0x0660)
            case 0x06F0...0x06F9: out += String(scalar.value - 0x06F0)
            default: out.unicodeScalars.append(scalar)
            }
        }
        return out
    }

    /// 1 to 6 for a grade code (0130 … 0630); nil for anything else.
    static func codeToGrade(_ value: String) -> Int? {
        let digits = westernDigits(value.trimmed)
        guard digits.range(of: "^0?[1-6]30$", options: .regularExpression) != nil else { return nil }
        let core: String = digits.hasPrefix("0") ? String(digits.dropFirst()) : digits
        return Int(String(core.prefix(1)))
    }

    /// The letter of a class number (1 → أ); nil outside 1 to 10 or when the value is not a number.
    static func codeToLetter(_ value: String) -> String? {
        let digits = westernDigits(value.trimmed)
        guard digits.range(of: "^\\d{1,3}$", options: .regularExpression) != nil, let number = Int(digits) else { return nil }
        return number >= 1 && number <= classLetters.count ? classLetters[number - 1] : nil
    }

    /// The student numbers of a Noor student file (every sheet already read into rows), by `key`. A student that appears twice under one key is
    /// left out, since it cannot be told apart. nil when no sheet has the headings of the Noor export.
    static func numbers(from tables: [[[String]]]) -> Numbers? {
        let wanted = [compact(nameHeading), compact(gradeHeading), compact(classHeading), compact(numberHeading)]
        for table in tables {
            for (headerIndex, header) in table.prefix(12).enumerated() {
                let keys = header.map { compact($0) }
                guard let nameColumn = keys.firstIndex(of: wanted[0]), let gradeColumn = keys.firstIndex(of: wanted[1]),
                      let classColumn = keys.firstIndex(of: wanted[2]), let numberColumn = keys.firstIndex(of: wanted[3]) else { continue }
                var found: [String: String] = [:]
                var repeated = Set<String>()
                var count = 0
                for row in table.dropFirst(headerIndex + 1) {
                    func cell(_ column: Int) -> String { column < row.count ? row[column].trimmed : "" }
                    let name = cell(nameColumn)
                    let number = westernDigits(cell(numberColumn))
                    guard !name.isEmpty, let grade = codeToGrade(cell(gradeColumn)), let letter = codeToLetter(cell(classColumn)),
                          number.range(of: "^\\d{4,20}$", options: .regularExpression) != nil else { continue }
                    count += 1
                    let id = norm(name) + "|" + String(grade) + "|" + norm(letter)
                    if found[id] != nil { repeated.insert(id) } else { found[id] = number }
                }
                for id in repeated { found.removeValue(forKey: id) }
                return Numbers(map: found, rows: count, ambiguous: repeated.count)
            }
        }
        return nil
    }

    enum FileResult: Equatable {
        case unreadable
        case notNoor
        case found(Numbers)
    }

    /// A chosen file's bytes: a .csv, or otherwise a .xlsx.
    static func read(_ data: Data, ext: String) -> FileResult {
        let tables: [[[String]]]
        if ext == "csv" {
            tables = [csvRows(String(decoding: data, as: UTF8.self))]
        } else if let read = try? Xlsx.tables(from: data) {
            tables = read
        } else {
            return .unreadable
        }
        guard let found = numbers(from: tables) else { return .notNoor }
        return .found(found)
    }

    /// A .csv student file as rows (quotes, doubled quotes, a leading byte-order mark, commas or semicolons).
    static func csvRows(_ text: String) -> [[String]] {
        var rows: [[String]] = []
        var row: [String] = []
        var cell = ""
        var quoted = false
        let chars = Array(text.hasPrefix("\u{FEFF}") ? String(text.dropFirst()) : text)
        let firstLine = String(text.prefix { $0 != "\n" })
        let separator: Character = firstLine.filter { $0 == ";" }.count > firstLine.filter { $0 == "," }.count ? ";" : ","
        var index = 0
        while index < chars.count {
            let char = chars[index]
            if quoted {
                if char == "\"" {
                    if index + 1 < chars.count, chars[index + 1] == "\"" { cell.append("\""); index += 1 } else { quoted = false }
                } else {
                    cell.append(char)
                }
            } else if char == "\"" {
                quoted = true
            } else if char == separator {
                row.append(cell); cell = ""
            } else if char == "\n" || char == "\r\n" || char == "\r" {
                row.append(cell); cell = ""
                rows.append(row); row = []
            } else {
                cell.append(char)
            }
            index += 1
        }
        if !cell.isEmpty || !row.isEmpty { row.append(cell); rows.append(row) }
        return rows
    }
}
