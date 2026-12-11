import XCTest
@testable import Khotwa

@MainActor
final class AbsenceReportTests: XCTestCase {
    func testCRC32KnownValue() {
        XCTAssertEqual(CRC32.checksum(Data("123456789".utf8)), 0xCBF43926)
        XCTAssertEqual(CRC32.checksum(Data()), 0)
    }

    func testZipRoundTripStoredAndDeflated() throws {
        var writer = ZipWriter()
        let long = String(repeating: "خطوة khotwa ", count: 400)
        writer.add("a.txt", Data("hi".utf8))
        writer.add("dir/b.txt", Data(long.utf8))
        let reader = try ZipReader(writer.finish())
        XCTAssertEqual(Set(reader.names), ["a.txt", "dir/b.txt"])
        XCTAssertEqual(String(decoding: try reader.file("a.txt"), as: UTF8.self), "hi")
        XCTAssertEqual(String(decoding: try reader.file("dir/b.txt"), as: UTF8.self), long)
    }

    func testZipRefusesNonZipData() {
        XCTAssertThrowsError(try ZipReader(Data("not a zip file at all, just text".utf8)))
        XCTAssertThrowsError(try ZipReader(Data()))
    }

    func testXlsxWriteThenReadKeepsEveryCell() throws {
        let rows: [[String]] = [["رقم الطالب", "اسم الطالب"], ["", "سارة <أحمد> & \"ابنة\""], ["123456", "=SUM(A1)"]]
        let data = Xlsx.make(sheet: "الغياب", rows: rows, widths: [16, 34], rightToLeft: true)
        let tables = try Xlsx.tables(from: data)
        XCTAssertEqual(tables.count, 1)
        XCTAssertEqual(tables[0], rows)
    }

    func testColumnNames() {
        XCTAssertEqual(Xlsx.columnName(0), "A")
        XCTAssertEqual(Xlsx.columnName(25), "Z")
        XCTAssertEqual(Xlsx.columnName(26), "AA")
        XCTAssertEqual(Xlsx.column(of: "C5"), 2)
        XCTAssertEqual(Xlsx.column(of: "AA1"), 26)
    }

    func testSheetNamesAreWhatExcelAccepts() {
        XCTAssertEqual(Xlsx.sheetName("a/b:c"), "abc")
        XCTAssertEqual(Xlsx.sheetName("").count, 6)
        XCTAssertEqual(Xlsx.sheetName(String(repeating: "x", count: 50)).count, 31)
    }

    func testGradesClassesAndText() {
        XCTAssertEqual(NoorReport.gradeNumber("الصف الرابع"), 4)
        XCTAssertEqual(NoorReport.gradeNumber("الرابع"), 4)
        XCTAssertEqual(NoorReport.gradeNumber("Grade 4"), 4)
        XCTAssertEqual(NoorReport.gradeNumber("الصف الأول المتوسط"), 0)
        XCTAssertEqual(NoorReport.gradeNumber("الصف الثالث الثانوي"), 0)
        XCTAssertEqual(NoorReport.gradeCode(of: "الصف الرابع"), "0430")
        XCTAssertEqual(NoorReport.gradeCode(of: "السادس"), "0630")
        XCTAssertEqual(NoorReport.classNumber(of: "أ"), "1")
        XCTAssertEqual(NoorReport.classNumber(of: "هـ"), "5")
        XCTAssertEqual(NoorReport.classNumber(of: "س"), "")
        XCTAssertEqual(NoorReport.norm("  أَحْمَد   ٣ة "), "احمد 3ه")
        XCTAssertEqual(NoorReport.codeToGrade("0430"), 4)
        XCTAssertEqual(NoorReport.codeToGrade("٠٦٣٠"), 6)
        XCTAssertNil(NoorReport.codeToGrade("0730"))
        XCTAssertEqual(NoorReport.codeToLetter("2"), "ب")
        XCTAssertNil(NoorReport.codeToLetter("11"))
    }

    func testTheListIsSortedByGradeThenClassThenName() {
        let rows = [
            NoorReport.Row(name: "ب طالب", grade: "الصف الثاني", classroom: "أ", status: "absent"),
            NoorReport.Row(name: "ز طالب", grade: "الصف الأول", classroom: "ب", status: "absent"),
            NoorReport.Row(name: "أ طالب", grade: "الصف الأول", classroom: "ب", status: "absent"),
            NoorReport.Row(name: "ج طالب", grade: "الصف الأول", classroom: "أ", status: "late"),
            NoorReport.Row(name: "حاضر", grade: "الصف الأول", classroom: "أ", status: "present"),
        ]
        let withoutLate = NoorReport.rows(rows, day: "2026-12-11", includeLate: false, numbers: [:])
        XCTAssertEqual(withoutLate[0], NoorReport.heading)
        XCTAssertEqual(withoutLate.dropFirst().map { $0[1] }, ["أ طالب", "ز طالب", "ب طالب"])
        let withLate = NoorReport.rows(rows, day: "2026-12-11", includeLate: true, numbers: [:])
        XCTAssertEqual(withLate.dropFirst().map { $0[1] }, ["ج طالب", "أ طالب", "ز طالب", "ب طالب"])
        XCTAssertEqual(withLate[1][6], NoorReport.lateText)
        XCTAssertEqual(withLate[2][2], "0130")
        XCTAssertEqual(withLate[2][3], "2")
        XCTAssertEqual(withLate[2][7], "2026-12-11")
    }

    func testNoorStudentNumbersAreMatchedAndAmbiguousOnesDropped() throws {
        let table: [[String]] = [
            ["", ""],
            ["رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل", "الجوال"],
            ["1000000001", "سارة أحمد", "0430", "1", ""],
            ["1000000002", "خالد عمر", "0430", "2", ""],
            ["1000000003", "خالد عمر", "0430", "2", ""],
            ["abc", "بلا رقم", "0430", "1", ""],
        ]
        let found = try XCTUnwrap(NoorReport.numbers(from: [table]))
        XCTAssertEqual(found.rows, 3)
        XCTAssertEqual(found.ambiguous, 1)
        let key = NoorReport.key(name: "سارة  أحمد", grade: "الصف الرابع", classroom: "أ")
        XCTAssertEqual(found.map[key], "1000000001")
        XCTAssertNil(found.map[NoorReport.key(name: "خالد عمر", grade: "الرابع", classroom: "ب")])
        let list = NoorReport.rows([NoorReport.Row(name: "سارة أحمد", grade: "الصف الرابع", classroom: "أ", status: "absent")], day: "2026-12-11", includeLate: false, numbers: found.map)
        XCTAssertEqual(list[1][0], "1000000001")
        XCTAssertNil(NoorReport.numbers(from: [[["a", "b"], ["1", "2"]]]))
    }

    func testANoorFileInXlsxAndCsvIsRead() throws {
        let rows: [[String]] = [["رقم الطالب", "اسم الطالب", "رقم الصف", "الفصل"], ["2000000001", "نورة سعد", "0130", "1"]]
        let xlsx = Xlsx.make(sheet: "Students", rows: rows, widths: [], rightToLeft: false)
        guard case .found(let fromXlsx) = NoorReport.read(xlsx, ext: "xlsx") else { return XCTFail("the xlsx was not read") }
        XCTAssertEqual(fromXlsx.rows, 1)
        let csv = "\u{FEFF}رقم الطالب,اسم الطالب,رقم الصف,الفصل\r\n2000000001,\"نورة سعد\",0130,1\r\n"
        guard case .found(let fromCsv) = NoorReport.read(Data(csv.utf8), ext: "csv") else { return XCTFail("the csv was not read") }
        XCTAssertEqual(fromCsv.map, fromXlsx.map)
        XCTAssertEqual(NoorReport.read(Data("not a file".utf8), ext: "xlsx"), .unreadable)
        XCTAssertEqual(NoorReport.read(Data("a,b\n1,2\n".utf8), ext: "csv"), .notNoor)
    }

    func testTheReportFileIsBuiltFromTheRoll() throws {
        let store = AbsenceStore()
        store.day = RollDay(
            day: "2026-12-11", window: RollWindow(open: true, closesAt: "10:00", minutesLeft: 30), officer: "م", school: "مدرسة", classes: [
                RollClass(grade: "الصف الأول", classroom: "أ", revision: 1, students: [
                    RollStudent(id: "1", name: "سارة", status: "absent"), RollStudent(id: "2", name: "علي", status: "present"), RollStudent(id: "3", name: "ليلى", status: "late"),
                ]),
            ],
            counts: RollCounts(absent: 1, present: 1, late: 1, unmarked: 0)
        )
        store.rebuildReport()
        XCTAssertEqual(store.reportRows.count, 2)
        let file = try XCTUnwrap(store.reportFile)
        XCTAssertEqual(file.lastPathComponent, "noor-absence-2026-12-11.xlsx")
        let back = try Xlsx.tables(from: try Data(contentsOf: file))
        XCTAssertEqual(back[0], store.reportRows)
        let before = store.reportKey
        store.includeLate = true
        XCTAssertNotEqual(store.reportKey, before)
        store.rebuildReport()
        XCTAssertEqual(store.reportRows.count, 3)
        // For checking the real file with a spreadsheet program (see the pull request); harmless otherwise.
        print("Test Suite KHOTWA-XLSX-BASE64 " + (try Data(contentsOf: file)).base64EncodedString())
    }

    func testStudentFilesFromOtherProgramsAreRead() throws {
        let key = NoorReport.key(name: "سارة أحمد الحربي", grade: "الصف الرابع", classroom: "أ")
        let fromPython = try XCTUnwrap(Data(base64Encoded: Fixtures.noorXlsxOpenpyxl))
        guard case .found(let first) = NoorReport.read(fromPython, ext: "xlsx") else { return XCTFail("the openpyxl file was not read") }
        XCTAssertEqual(first.rows, 3)
        XCTAssertEqual(first.map[key], "1000000001")
        XCTAssertEqual(first.map[NoorReport.key(name: "خالد عمر العتيبي", grade: "الرابع", classroom: "ب")], "1000000002")
        XCTAssertEqual(first.map[NoorReport.key(name: "نورة سعد", grade: "الصف الأول", classroom: "أ")], "1000000003")
        let fromOffice = try XCTUnwrap(Data(base64Encoded: Fixtures.noorXlsxLibreOffice))
        guard case .found(let second) = NoorReport.read(fromOffice, ext: "xlsx") else { return XCTFail("the LibreOffice file was not read") }
        XCTAssertEqual(second.rows, 2)
        XCTAssertEqual(second.map[key], "1000000001")
    }
}
