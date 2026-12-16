import XCTest
import PDFKit
@testable import Khotwa

/// The student file stickers and the barcode cards.
@MainActor
final class CardsTests: XCTestCase {
    private func student(_ id: String, name: String, grade: String = "الأول", classroom: String = "أ", active: Int? = 1, phone: String? = nil, guardian: String? = nil) -> StaffStudent {
        StaffStudent(id: id, name: name, grade: grade, classroom: classroom, guardian: guardian, phone: phone, active: active, notes: nil)
    }

    private func pdf(pages: Int) -> Data {
        let renderer = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 200, height: 200))
        return renderer.pdfData { context in
            for number in 0..<pages {
                context.beginPage()
                ("page \(number)" as NSString).draw(at: CGPoint(x: 20, y: 20), withAttributes: nil)
            }
        }
    }

    func testTheRosterIsActiveAndInTheWebsitesOrder() {
        let all = [
            student("1", name: "ياسر", grade: "الثاني", classroom: "أ"),
            student("2", name: "سالم", grade: "الأول", classroom: "ب"),
            student("3", name: "خالد", grade: "الأول", classroom: "أ"),
            student("4", name: "أحمد", grade: "الأول", classroom: "أ"),
            student("5", name: "مؤرشف", grade: "الأول", classroom: "أ", active: 0),
            student("6", name: "طالب", grade: "غير معروف", classroom: "أ"),
        ]
        XCTAssertEqual(FileCards.roster(all).map { $0.id }, ["4", "3", "2", "1", "6"], "first grade before second; an unknown grade last; archived left out; then class and name")
        XCTAssertEqual(FileCards.roster(all, grade: "الأول", classroom: "أ").map { $0.id }, ["4", "3"])
        XCTAssertEqual(FileCards.roster(all, query: " سالم ").map { $0.id }, ["2"])
    }

    func testTheSearchAlsoLooksAtThePhoneAndTheGuardian() {
        let all = [student("1", name: "سالم", phone: "0501234567", guardian: "عبدالله"), student("2", name: "خالد", phone: "0559999999", guardian: "فهد")]
        XCTAssertEqual(FileCards.roster(all, query: "0501").map { $0.id }, ["1"])
        XCTAssertEqual(FileCards.roster(all, query: "فهد").map { $0.id }, ["2"])
    }

    func testSheetsAndChunks() {
        XCTAssertEqual(FileCards.sheets(0), 0)
        XCTAssertEqual(FileCards.sheets(1), 1)
        XCTAssertEqual(FileCards.sheets(16), 1)
        XCTAssertEqual(FileCards.sheets(17), 2)
        XCTAssertEqual(FileCards.sheets(600), 38)
        XCTAssertEqual(FileCards.chunkSize % FileCards.perPage, 0, "a chunk is whole sheets, so joined files keep 16 to a sheet")
        let ids = (1...600).map { String($0) }
        let chunks = FileCards.chunks(ids)
        XCTAssertEqual(chunks.map { $0.count }, [256, 256, 88])
        XCTAssertEqual(chunks.flatMap { $0 }, ids, "nobody is lost or repeated")
        XCTAssertEqual(FileCards.chunks([]).count, 0)
    }

    func testTheQueryRepeatsId() {
        let items = FileCards.query(["a", "b"])
        XCTAssertEqual(items.map { $0.name }, ["id", "id"])
        XCTAssertEqual(items.map { $0.value ?? "" }, ["a", "b"])
    }

    func testFilesJoinInOrder() throws {
        XCTAssertNil(FileCards.merge([]))
        let one = pdf(pages: 1)
        XCTAssertEqual(FileCards.merge([one]), one, "one file is left as it is")
        let joined = try XCTUnwrap(FileCards.merge([pdf(pages: 2), pdf(pages: 3)]))
        XCTAssertEqual(PDFDocument(data: joined)?.pageCount, 5)
        XCTAssertNil(FileCards.merge([pdf(pages: 1), Data("not a pdf".utf8)]))
    }

    /// The same pairs are checked against the website's `barcodeForStudent` by scripts/test-ios-app.mjs.
    private let vectors: [(String, String)] = [
        ("00000000-0001-4000-8000-000000000000", "0000000000000001"),
        ("ffffffff-ffff-4fff-8fff-ffffffffffff", "0281474976710655"),
        ("1234abcd-ef01-4000-8000-000000000000", "0020017429999361"),
        ("ABCDEF01-2345-4000-8000-000000000000", "0188900966474565"),
        ("student-1", "student-1"),
        ("stu-0123456789abc", "stu-0123456789abc"),
    ]

    func testTheCodeIsTheWebsitesOwn() {
        for (id, expected) in vectors { XCTAssertEqual(BarcodeCards.code(for: id), expected, id) }
    }

    func testTwoStudentsWithOneCodeAreAClash() {
        let a = student("00000000-0001-4000-8000-000000000000", name: "أ")
        let sameCode = student("00000000-0001-4999-8999-999999999999", name: "ب")
        let other = student("00000000-0002-4000-8000-000000000000", name: "ج")
        XCTAssertTrue(BarcodeCards.hasClash([a, sameCode]))
        XCTAssertFalse(BarcodeCards.hasClash([a, other]))
        let archived = student("00000000-0001-4888-8888-888888888888", name: "د", active: 0)
        XCTAssertFalse(BarcodeCards.hasClash([a, archived]), "an archived student has no card")
    }

    func testTheBarcodeIsDrawnAndTheCardsFillSheets() throws {
        let picture = try XCTUnwrap(BarcodeCards.image("0000000000000001"))
        XCTAssertGreaterThan(picture.size.width, picture.size.height, "a barcode is wider than tall")
        XCTAssertNil(BarcodeCards.image(""))
        let language = TestLanguage.make(.ar, for: self)
        let students = (1...9).map { student(String(format: "00000000-%04x-4000-8000-000000000000", $0), name: "طالب \($0)") }
        let url = try XCTUnwrap(BarcodeCards.pdf(students, school: "مدرسة", language))
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(PDFDocument(url: url)?.pageCount, 2, "eight cards to a sheet")
        XCTAssertNil(BarcodeCards.pdf([], school: "", language))
    }
}
