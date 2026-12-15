import XCTest
@testable import Khotwa

/// Follow-up appointments and the evidence file: what is sent, and the website's rules.
@MainActor
final class SchoolWorkTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func json<T: Encodable>(_ value: T) throws -> [String: Any] {
        (try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any]) ?? [:]
    }

    private func task(_ id: String, day: String, status: String = "open", title: String = "متابعة", responsible: String = "", student: String? = nil) -> StaffTask {
        StaffTask(id: id, studentId: student, caseId: nil, title: title, dueDate: day, responsible: responsible, notes: "", status: status, outcome: "", revision: 1, createdAt: "", updatedAt: "", actor: "")
    }

    private func evidence(_ id: String, day: String, domain: String = "reports", title: String = "شاهد", archived: Int = 0, student: String? = nil) -> StaffEvidence {
        StaffEvidence(id: id, tripId: nil, studentId: student, caseId: nil, title: title, domain: domain, evidenceDate: day, notes: "", url: "", fileKey: "", fileName: "", mime: "", size: 0, archived: archived, revision: 1, createdAt: "", actor: "")
    }

    func testTheWorkDataDecodesWithTheServersRows() throws {
        let data = try decode(StaffWorkData.self, #"""
        {"trips":[],"participants":[],
         "tasks":[{"id":"t1","studentId":null,"caseId":null,"title":"اتصال","dueDate":"2026-12-20","responsible":"الوكيل","notes":"","status":"open","outcome":"","revision":2,"createdAt":"2026-12-15T07:00:00.000Z","updatedAt":"2026-12-15T07:00:00.000Z","actor":"الوكيل"}],
         "evidence":[{"id":"e1","tripId":null,"studentId":"s1","caseId":null,"title":"تقرير","domain":"reports","evidenceDate":"2026-12-14","notes":"","url":"","fileKey":"evidence/e1/abc","fileName":"a.pdf","mime":"application/pdf","size":1200,"archived":0,"revision":1,"createdAt":"2026-12-14T07:00:00.000Z","actor":"الوكيل"}]}
        """#)
        XCTAssertEqual(data.tasks.count, 1)
        XCTAssertNil(data.tasks[0].studentId)
        XCTAssertEqual(data.tasks[0].revision, 2)
        XCTAssertTrue(data.evidence[0].hasFile)
        XCTAssertFalse(data.evidence[0].isArchived)
    }

    func testAnAppointmentAlwaysSendsItsStudentAndCaseEvenWhenThereIsNone() throws {
        let fresh = try json(TaskSave(id: "u1", revision: nil, studentId: nil, caseId: nil, title: "اتصال", dueDate: "2026-12-20", responsible: "", notes: ""))
        XCTAssertTrue(fresh["studentId"] is NSNull, "the website refuses a body without the key")
        XCTAssertTrue(fresh["caseId"] is NSNull)
        XCTAssertNil(fresh["revision"], "a new appointment has no revision")
        let change = try json(TaskSave(id: "u1", revision: 3, studentId: "s1", caseId: "c1", title: "اتصال", dueDate: "2026-12-20", responsible: "أحمد", notes: "ن"))
        XCTAssertEqual(change["revision"] as? Int, 3)
        XCTAssertEqual(change["studentId"] as? String, "s1")
    }

    func testAGeneralEvidenceSendsANullStudent() throws {
        let body = try json(EvidenceSave(id: "e1", studentId: nil, caseId: nil, title: "تقرير", domain: "reports", evidenceDate: "2026-12-14", notes: "", url: ""))
        XCTAssertTrue(body["studentId"] is NSNull)
        XCTAssertNil(body["tripId"], "evidence for a trip is the trips section's, never sent from here")
        XCTAssertEqual(body["domain"] as? String, "reports")
    }

    func testTheGroupsFollowTheWebsite() {
        XCTAssertEqual(WorkRules.group(task("1", day: "2026-12-14"), today: "2026-12-15"), "overdue")
        XCTAssertEqual(WorkRules.group(task("2", day: "2026-12-15"), today: "2026-12-15"), "today")
        XCTAssertEqual(WorkRules.group(task("3", day: "2026-12-16"), today: "2026-12-15"), "upcoming")
        XCTAssertEqual(WorkRules.group(task("4", day: "2026-12-01", status: "done"), today: "2026-12-15"), "done", "done wins over a past day")
    }

    func testTheListShowsTheOpenOnesFirstByDayAndSearches() {
        let rows = [task("a", day: "2026-12-20", title: "ج"), task("b", day: "2026-12-10", status: "done", title: "د"), task("c", day: "2026-12-12", title: "ب", responsible: "خالد"), task("d", day: "2026-12-12", title: "هـ", student: "s9")]
        let names: (String?) -> String = { $0 == "s9" ? "سالم" : "" }
        XCTAssertEqual(WorkRules.filter(rows, group: "all", query: "", studentName: names, today: "2026-12-15").map { $0.id }, ["c", "d", "a", "b"])
        XCTAssertEqual(WorkRules.filter(rows, group: "overdue", query: "", studentName: names, today: "2026-12-15").map { $0.id }, ["c", "d"])
        XCTAssertEqual(WorkRules.filter(rows, group: "all", query: "خالد", studentName: names, today: "2026-12-15").map { $0.id }, ["c"])
        XCTAssertEqual(WorkRules.filter(rows, group: "all", query: "سالم", studentName: names, today: "2026-12-15").map { $0.id }, ["d"])
        XCTAssertEqual(WorkRules.count(rows, group: "done", today: "2026-12-15"), 1)
        XCTAssertEqual(WorkRules.count(rows, group: "all", today: "2026-12-15"), 4)
    }

    func testAnAppointmentNeedsATitleADayAndLimits() {
        XCTAssertNil(WorkRules.taskProblem(title: "اتصال", day: "2026-12-20", responsible: "", notes: "", arabic: true))
        XCTAssertNotNil(WorkRules.taskProblem(title: "ا", day: "2026-12-20", responsible: "", notes: "", arabic: true))
        XCTAssertNotNil(WorkRules.taskProblem(title: String(repeating: "ا", count: 201), day: "2026-12-20", responsible: "", notes: "", arabic: true))
        XCTAssertNotNil(WorkRules.taskProblem(title: "اتصال", day: "2026-02-30", responsible: "", notes: "", arabic: false))
        XCTAssertNotNil(WorkRules.taskProblem(title: "اتصال", day: "2019-12-31", responsible: "", notes: "", arabic: false), "before 2020")
        XCTAssertNotNil(WorkRules.taskProblem(title: "اتصال", day: "2026-12-20", responsible: "", notes: String(repeating: "ا", count: 3001), arabic: false))
    }

    func testAnAppointmentIsDoneOnlyWithItsOutcome() {
        XCTAssertFalse(WorkRules.canComplete(outcome: ""))
        XCTAssertFalse(WorkRules.canComplete(outcome: "   "))
        XCTAssertTrue(WorkRules.canComplete(outcome: "تم الاتصال بالأب"))
        XCTAssertFalse(WorkRules.canComplete(outcome: String(repeating: "ا", count: 3001)))
    }

    func testTheStoreRefusesToCloseWithoutAnOutcome() async {
        let store = WorkStore()
        let done = await store.setTask(task("t1", day: "2026-12-20"), done: true, outcome: "  ")
        XCTAssertFalse(done)
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
    }

    func testTheLinkMustBeHttpWithoutACredential() {
        XCTAssertTrue(WorkRules.validLink(""))
        XCTAssertTrue(WorkRules.validLink("https://example.com/report"))
        XCTAssertTrue(WorkRules.validLink("http://example.com"))
        XCTAssertFalse(WorkRules.validLink("ftp://example.com"))
        XCTAssertFalse(WorkRules.validLink("example.com"))
        XCTAssertFalse(WorkRules.validLink("https://user:pass@example.com"))
        XCTAssertFalse(WorkRules.validLink("javascript:alert(1)"))
    }

    func testEvidenceNeedsATitleADayAndLimits() {
        XCTAssertNil(WorkRules.evidenceProblem(title: "تقرير", day: "2026-12-14", notes: "", link: "", arabic: true))
        XCTAssertNotNil(WorkRules.evidenceProblem(title: "", day: "2026-12-14", notes: "", link: "", arabic: true))
        XCTAssertNotNil(WorkRules.evidenceProblem(title: "تقرير", day: "2026-12-14", notes: "", link: "not a link", arabic: true))
        XCTAssertNotNil(WorkRules.evidenceProblem(title: "تقرير", day: "bad", notes: "", link: "", arabic: true))
    }

    func testEachFileMakesARecordTitledWithItsName() {
        XCTAssertEqual(WorkRules.fileTitle("تقرير", file: "a.pdf"), "تقرير — a.pdf")
        XCTAssertEqual(WorkRules.fileTitle(String(repeating: "ا", count: 195), file: "very-long-file-name.pdf").count, 200)
    }

    func testFilesAreLimitedToTwentyAndEightMegabytes() {
        XCTAssertNil(WorkRules.filesProblem(sizes: [], arabic: true))
        XCTAssertNil(WorkRules.filesProblem(sizes: Array(repeating: 100, count: 20), arabic: true))
        XCTAssertNotNil(WorkRules.filesProblem(sizes: Array(repeating: 100, count: 21), arabic: true))
        XCTAssertNil(WorkRules.filesProblem(sizes: [8 * 1024 * 1024], arabic: true))
        XCTAssertNotNil(WorkRules.filesProblem(sizes: [8 * 1024 * 1024 + 1], arabic: true))
    }

    func testTheEvidenceListFilters() {
        let rows = [evidence("1", day: "2026-12-01", domain: "reports", title: "تقرير"), evidence("2", day: "2026-12-10", domain: "parents", title: "اتصال بالأسرة"), evidence("3", day: "2026-12-05", title: "قديم", archived: 1), evidence("4", day: "2026-12-12", title: "صورة", student: "s9")]
        let names: (String?) -> String = { $0 == "s9" ? "سالم" : "" }
        func ids(_ archived: Bool = false, _ domain: String = "", _ from: String = "", _ to: String = "", _ query: String = "") -> [String] {
            WorkRules.filter(rows, archived: archived, domain: domain, from: from, to: to, query: query, studentName: names).map { $0.id }
        }
        XCTAssertEqual(ids(), ["4", "2", "1"], "newest first, archived hidden")
        XCTAssertEqual(ids(true), ["3"])
        XCTAssertEqual(ids(false, "parents"), ["2"])
        XCTAssertEqual(ids(false, "", "2026-12-05", "2026-12-10"), ["2"])
        XCTAssertEqual(ids(false, "", "", "", "سالم"), ["4"])
    }

    func testEveryFieldHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(WorkRules.domains.count, 6)
        for domain in WorkRules.domains { XCTAssertNotEqual(WorkRules.domainName(domain, arabic), WorkRules.domainName(domain, english), domain) }
        for group in WorkRules.groups { XCTAssertNotEqual(WorkRules.groupName(group, arabic), WorkRules.groupName(group, english), group) }
    }

    func testAPictureBecomesAJpegAndAPdfStaysAsItIs() throws {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 3000, height: 1500))
        let image = renderer.image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 3000, height: 1500))
        }
        let png = try XCTUnwrap(image.pngData())
        let made = try XCTUnwrap(EvidenceFiles.picture(png, name: "scan.png"))
        XCTAssertEqual(made.mime, "image/jpeg")
        XCTAssertEqual(made.name, "scan.jpg")
        XCTAssertLessThanOrEqual(made.data.count, WorkRules.maxFileBytes)
        let decoded = try XCTUnwrap(UIImage(data: made.data))
        XCTAssertLessThanOrEqual(max(decoded.size.width, decoded.size.height), 2400)
        XCTAssertNil(EvidenceFiles.picture(Data("not a picture".utf8), name: "x"))
        let pdf = Data("%PDF-1.4 test".utf8)
        let kept = try XCTUnwrap(EvidenceFiles.document(pdf, name: "report"))
        XCTAssertEqual(kept.name, "report.pdf")
        XCTAssertEqual(kept.mime, "application/pdf")
        XCTAssertNil(EvidenceFiles.document(Data("hello".utf8), name: "a.pdf"), "not a PDF")
        XCTAssertNil(EvidenceFiles.document(Data(), name: "a.pdf"))
    }

    func testTheDraftOfAnAppointmentSendsNoCaseWithoutAStudent() {
        var draft = TaskDraft.new(id: "u1")
        draft.title = "  اتصال  "
        draft.caseId = "c1"
        XCTAssertNil(draft.payload.caseId, "a case belongs to a student")
        XCTAssertNil(draft.payload.studentId)
        XCTAssertEqual(draft.payload.title, "اتصال")
        draft.studentId = "s1"
        XCTAssertEqual(draft.payload.caseId, "c1")
    }
}
