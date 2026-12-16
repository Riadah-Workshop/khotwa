import XCTest
@testable import Khotwa

/// «ترتيب الطلاب حسب نوع الحالة»: the lists, the filters and the website's rules. The expected answers below are the website's own
/// (`studentsByCaseType`), checked by scripts/test-ios-app.mjs.
@MainActor
final class CaseRankingsTests: XCTestCase {
    private func student(_ id: String, _ name: String, grade: String = "الأول", classroom: String = "أ", active: Int = 1) -> StaffStudent {
        StaffStudent(id: id, name: name, grade: grade, classroom: classroom, guardian: nil, phone: nil, active: active, notes: nil)
    }

    private func record(_ id: String, _ studentId: String, _ type: String, at: String, extra: String? = nil, details: String? = nil, action: String? = nil, deleted: String? = nil) -> StaffCase {
        StaffCase(id: id, studentId: studentId, type: type, occurredAt: at, followStatus: nil, details: details, deletedAt: deleted, extra: extra, action: action, outcome: nil, revision: 1, actor: nil, createdAt: nil)
    }

    private var students: [StaffStudent] {
        [student("s1", "حسن"), student("s2", "بدر", grade: "الثاني", classroom: "ب"), student("s3", "سالم", active: 0), student("s4", "خالد"), student("s5", "أسامة")]
    }

    private var cases: [StaffCase] {
        [
            record("c1", "s1", "الاستئذان", at: "2026-12-01T07:00:00.000Z"),
            record("c2", "s1", "الاستئذان", at: "2026-12-02T07:00:00.000Z"),
            record("c3", "s2", "الاستئذان", at: "2026-12-03T07:00:00.000Z"),
            record("c4", "s4", "الاستئذان", at: "2026-12-03T09:00:00.000Z"),
            record("c5", "s4", "الاستئذان", at: "2026-12-03T22:00:00.000Z"),
            record("c6", "s3", "الاستئذان", at: "2026-12-03T09:00:00.000Z"),
            record("c7", "s1", "زيارة ولي الأمر", at: "2026-12-05T08:00:00.000Z", extra: #"{"visitReason":"استدعاء من الإدارة"}"#),
            record("c8", "s2", "زيارة ولي الأمر", at: "2026-12-06T08:00:00.000Z", extra: #"{"visitReason":"زيارة روتينية"}"#),
            record("c9", "s2", "استدعاء ولي أمر", at: "2026-12-07T08:00:00.000Z"),
            record("c10", "s1", "الاستئذان", at: "2026-12-04T07:00:00.000Z", deleted: "2026-12-05T00:00:00.000Z"),
            record("c1", "s1", "الاستئذان", at: "2026-12-01T07:00:00.000Z"),
            record("c12", "s5", "الاستئذان", at: "2026-12-03T08:00:00.000Z"),
        ]
    }

    private func line(_ rows: [RankedStudent]) -> String { rows.map { $0.id + ":" + String($0.count) }.joined(separator: ",") }

    func testTheNineListsAreTheWebsites() {
        XCTAssertEqual(CaseRankings.all.count, 9)
        XCTAssertEqual(CaseRankings.all.filter { $0.notify }.count, 6)
        XCTAssertEqual(CaseRankings.all.map { $0.type }.first, "الاستئذان")
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for ranking in CaseRankings.all { XCTAssertNotEqual(CaseRankings.name(ranking, arabic), CaseRankings.name(ranking, english), ranking.type) }
    }

    /// Scenario names and answers are the website's; scripts/test-ios-app.mjs runs the same data through `studentsByCaseType`.
    func testTheListsAnswerAsTheWebsiteDoes() {
        let list = students
        let all = cases
        let expected: [(String, String)] = [
            ("A", "s1:2,s4:2,s5:1,s2:1"),
            ("B", "s2:1,s1:1"),
            ("C", "s2:1"),
            ("D", "s5:1,s2:1,s1:1,s4:1"),
            ("E", "s1:2,s4:2"),
            ("F", "s5:1"),
            ("G", "s2:1"),
        ]
        let got: [String: String] = [
            "A": line(CaseRankings.students(list, cases: all, type: "الاستئذان")),
            "B": line(CaseRankings.students(list, cases: all, type: "استدعاء ولي الأمر")),
            "C": line(CaseRankings.students(list, cases: all, type: "زيارة ولي الأمر")),
            "D": line(CaseRankings.students(list, cases: all, type: "الاستئذان", from: "2026-12-02", to: "2026-12-03")),
            "E": line(CaseRankings.students(list, cases: all, type: "الاستئذان", threshold: 2)),
            "F": line(CaseRankings.students(list, cases: all, type: "الاستئذان", query: "اسامة")),
            "G": line(CaseRankings.students(list, cases: all, type: "الاستئذان", grade: "الثاني", classroom: "ب")),
        ]
        for (name, answer) in expected { XCTAssertEqual(got[name], answer, name) }
    }

    func testAnInactiveStudentAndADeletedCaseNeverCount() {
        let rows = CaseRankings.students(students, cases: cases, type: "الاستئذان")
        XCTAssertFalse(rows.contains { $0.id == "s3" })
        XCTAssertEqual(rows.first { $0.id == "s1" }?.count, 2, "the deleted case and the repeated id do not count")
    }

    func testOnlyADocumentedSummonsBlocksAnHonour() {
        XCTAssertTrue(CaseRankings.blocksHonor(record("a", "s1", "الاستئذان", at: "2026-12-01T07:00:00.000Z")))
        XCTAssertFalse(CaseRankings.blocksHonor(record("a", "s1", "السلوك الإيجابي", at: "2026-12-01T07:00:00.000Z")))
        XCTAssertFalse(CaseRankings.blocksHonor(record("a", "s1", "زيارة ولي الأمر", at: "2026-12-01T07:00:00.000Z")))
        XCTAssertTrue(CaseRankings.blocksHonor(record("a", "s1", "زيارة ولي الأمر", at: "2026-12-01T07:00:00.000Z", details: "تم استدعاء الأب")))
        XCTAssertTrue(CaseRankings.blocksHonor(record("a", "s1", "زيارة ولي الأمر", at: "2026-12-01T07:00:00.000Z", action: "استدعاء")))
        XCTAssertFalse(CaseRankings.blocksHonor(record("a", "s1", "الاستئذان", at: "2026-12-01T07:00:00.000Z", deleted: "2026-12-02T00:00:00.000Z")))
        XCTAssertNil(CaseRankings.rankingType(record("a", "s1", "الوقائع والإسعافات", at: "2026-12-01T07:00:00.000Z")))
    }

    func testTheNameKeyFoldsArabicSpellings() {
        XCTAssertEqual(CaseRankings.key("أحمد"), CaseRankings.key("احمد"))
        XCTAssertEqual(CaseRankings.key("آدم"), CaseRankings.key("ادم"))
        XCTAssertEqual(CaseRankings.key("مصطفى"), CaseRankings.key("مصطفي"))
        XCTAssertEqual(CaseRankings.key("عَلِيّ"), CaseRankings.key("علي"))
        XCTAssertEqual(CaseRankings.key("ABC"), "abc")
    }

    func testTheFileHasTheWebsitesColumnsAndDisarmsFormulas() {
        let rows = CaseRankings.students(students, cases: cases, type: "الاستئذان", threshold: 2)
        let text = CaseRankings.csv(rows, type: "الاستئذان", from: "2026-12-01", to: "2026-12-31")
        XCTAssertTrue(text.hasPrefix("\u{FEFF}\"الترتيب\",\"اسم الطالب\",\"الصف\",\"الفصل\",\"نوع الحالة\""))
        XCTAssertEqual(text.components(separatedBy: "\r\n").count, 3)
        XCTAssertTrue(text.contains("\"1\",\"حسن\",\"الأول\",\"أ\",\"الاستئذان\",\"2\""))
        let risky = [RankedStudent(student: student("x", "=cmd"), count: 1, lastCase: "")]
        XCTAssertTrue(CaseRankings.csv(risky, type: "الاستئذان").contains("\"'=cmd\""))
    }
}
