import XCTest
@testable import Khotwa

@MainActor
final class MovementsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func student(_ id: String, name: String, grade: String = "الصف الأول", classroom: String = "أ") -> StaffStudent {
        StaffStudent(id: id, name: name, grade: grade, classroom: classroom, guardian: nil, phone: nil, active: 1, notes: nil)
    }

    private func body(of request: URLRequest) -> [String: Any]? {
        var bytes = request.httpBody
        if bytes == nil, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 4096)
            var collected = Data()
            while stream.hasBytesAvailable {
                let count = stream.read(&buffer, maxLength: buffer.count)
                if count <= 0 { break }
                collected.append(buffer, count: count)
            }
            bytes = collected
        }
        guard let found = bytes else { return nil }
        return (try? JSONSerialization.jsonObject(with: found)) as? [String: Any]
    }

    private func stubbedStore() -> MovementsStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = MovementsStore(api: api)
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return store
    }

    private func rows() throws -> [StaffMovement] {
        try decode(StaffMovementList.self, Fixtures.staffMovements).rows
    }

    // MARK: The rules

    func testTheListDecodes() throws {
        let list = try rows()
        XCTAssertEqual(list.map { $0.kind }, ["outgoing", "admission", "incoming"])
        XCTAssertEqual(list[0].checks, ["documents", "official"])
        XCTAssertEqual(list[0].revision, 2)
        XCTAssertEqual(list[1].studentId, "")
    }

    func testTheListIsFilteredByKindStatusAndWords() throws {
        let list = try rows()
        XCTAssertEqual(Movements.filtered(list, kind: "", status: "", query: "").count, 3)
        XCTAssertEqual(Movements.filtered(list, kind: "incoming", status: "", query: "").map { $0.name }, ["ليلى علي"])
        XCTAssertEqual(Movements.filtered(list, kind: "", status: "new", query: "").map { $0.name }, ["عمر خالد"])
        XCTAssertEqual(Movements.filtered(list, kind: "", status: "", query: " النور ").map { $0.name }, ["سارة أحمد"], "the other school is searched too")
        XCTAssertEqual(Movements.filtered(list, kind: "", status: "", query: "الثالث ب").map { $0.name }, ["ليلى علي"], "name, grade, class and school are searched as one text")
        XCTAssertTrue(Movements.filtered(list, kind: "admission", status: "completed", query: "").isEmpty)
        XCTAssertEqual(Movements.count(list, status: "progress"), 1)
        XCTAssertEqual(Movements.count(list, status: "cancelled"), 0)
    }

    func testTheStudentsOfferedForLinkingAreTheFirstFortyThatMatch() {
        let all = (0..<60).map { student(String($0), name: "طالب " + String($0)) } + [student("x", name: "منى", grade: "الصف الثاني", classroom: "ب")]
        XCTAssertEqual(Movements.matches(all, words: "").count, 40)
        XCTAssertEqual(Movements.matches(all, words: "  ").count, 40)
        XCTAssertEqual(Movements.matches(all, words: "منى").map { $0.id }, ["x"])
        XCTAssertEqual(Movements.matches(all, words: "الثاني ب").map { $0.id }, ["x"], "grade and class are part of the text")
        XCTAssertTrue(Movements.matches(all, words: "غير موجود").isEmpty)
    }

    func testADayMustBeARealDayBetween2020And2100() {
        for good in ["2026-12-11", "2020-01-01", "2100-12-31", "2028-02-29"] { XCTAssertTrue(Movements.validDay(good), good) }
        for bad in ["2026-02-30", "2019-12-31", "2101-01-01", "2026-1-1", "2026/12/11", "", "٢٠٢٦-١٢-١١", "2026-13-01", "2027-02-29"] { XCTAssertFalse(Movements.validDay(bad), bad) }
    }

    func testTheRequestIsCheckedBeforeItIsSent() {
        var draft = MovementDraft.new(kind: "incoming", responsible: "وكيل", today: "2026-12-11")
        XCTAssertNotNil(Movements.problem(draft, arabic: false), "no name yet")
        draft.name = "عمر"
        XCTAssertEqual(Movements.problem(draft, arabic: true), "حدد المدرسة الأخرى", "a transfer names the other school")
        XCTAssertEqual(Movements.problem(draft, arabic: false), "Name the other school")
        draft.school = "مدرسة الأمل"
        XCTAssertNil(Movements.problem(draft, arabic: true))
        draft.status = "completed"
        XCTAssertEqual(Movements.problem(draft, arabic: true), "أكمل قائمة التحقق قبل إغلاق الطلب")
        for check in Movements.checks { draft.toggle(check: check) }
        XCTAssertNil(Movements.problem(draft, arabic: true), "a completed request has all four steps")
        var out = MovementDraft.new(kind: "outgoing", responsible: "", today: "2026-12-11")
        out.name = "سارة"
        out.school = "مدرسة النور"
        XCTAssertEqual(Movements.problem(out, arabic: true), "اختر الطالب من دليل خطوة", "a transfer out needs a directory student")
        out.link(student("s1", name: "سارة أحمد"))
        XCTAssertNil(Movements.problem(out, arabic: true))
        var admission = MovementDraft.new(kind: "admission", responsible: "", today: "2026-12-11")
        admission.name = "ع"
        XCTAssertNotNil(Movements.problem(admission, arabic: true), "a name has at least two letters")
        admission.name = "عمر"
        XCTAssertNil(Movements.problem(admission, arabic: true), "an admission needs no other school")
        admission.date = "2026-02-30"
        XCTAssertEqual(Movements.problem(admission, arabic: true), "راجع التاريخ")
    }

    func testANewDraftAndLinkingAStudent() {
        var draft = MovementDraft.new(kind: "outgoing", responsible: "وكيل", today: "2026-12-11")
        XCTAssertEqual(draft.revision, 0)
        XCTAssertEqual(draft.status, "new")
        XCTAssertEqual(draft.date, "2026-12-11")
        XCTAssertEqual(draft.responsible, "وكيل")
        XCTAssertNotNil(UUID(uuidString: draft.id), "the id is a UUID, as the route requires")
        XCTAssertNotEqual(draft.id, MovementDraft.new(kind: "outgoing", responsible: "", today: "2026-12-11").id)
        draft.link(student("s1", name: "سارة أحمد", grade: "الصف الأول", classroom: "أ"))
        XCTAssertEqual([draft.studentId, draft.name, draft.grade, draft.classroom], ["s1", "سارة أحمد", "الصف الأول", "أ"])
        draft.link(nil)
        XCTAssertEqual([draft.studentId, draft.name, draft.grade, draft.classroom], ["", "", "", ""])
    }

    func testWhatIsSentIsTrimmedAndTheChecksKeepTheWebsitesOrder() {
        var draft = MovementDraft.new(kind: "admission", responsible: " وكيل ", today: "2026-12-11")
        draft.name = "  عمر خالد "
        draft.notes = " ملاحظة \n"
        draft.toggle(check: "family")
        draft.toggle(check: "documents")
        draft.toggle(check: "family")
        draft.toggle(check: "official")
        let row = draft.row
        XCTAssertEqual(row.name, "عمر خالد")
        XCTAssertEqual(row.notes, "ملاحظة")
        XCTAssertEqual(row.responsible, "وكيل")
        XCTAssertEqual(row.checks, ["documents", "official"])
    }

    func testTheSharedTextHasTheWebsitesColumnsAndAChecklistForOneRequest() throws {
        let list = try rows()
        let lang = TestLanguage.make(.en, for: self)
        let many = Movements.report(list, school: "مدرسة الاختبار", today: "2026-12-11", lang)
        XCTAssertTrue(many.hasPrefix("مدرسة الاختبار\nAdmissions and transfers\n2026-12-11 · 3 requests"))
        XCTAssertTrue(many.contains("Transfer out · 2026-12-08 · In progress"))
        XCTAssertFalse(many.contains("✓"), "the checklist is only for a single request")
        XCTAssertTrue(many.hasSuffix("Internal tracking record — not an official transfer approval."))
        let one = Movements.report([list[0]], school: "", today: "2026-12-11", lang)
        XCTAssertTrue(one.contains("✓ Review required documents"))
        XCTAssertTrue(one.contains("□ Receive / hand over student file"))
        XCTAssertTrue(one.hasPrefix("Admissions and transfers\n"), "no school line when there is no school name")
    }

    // MARK: The store

    private func answers(post: (Int, String)) {
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return post }
            return (200, Fixtures.staffMovements)
        }
    }

    func testLoadingAsksForTheRequests() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.load()
        XCTAssertEqual(store.rows?.count, 3)
        XCTAssertEqual(StubProtocol.seen.first?.url?.path, "/api/student-movements")
        XCTAssertNil(StubProtocol.seen.first?.url?.query)
    }

    func testSavingSendsTheWholeRequestAndPutsItFirst() async throws {
        let store = stubbedStore()
        let saved = #"{"row":{"id":"6f1f8c0e-0000-4000-8000-000000000009","revision":1,"studentId":"","name":"عمر","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-11","school":"","responsible":"وكيل","status":"new","checks":[],"notes":""}}"#
        answers(post: (200, saved))
        await store.load()
        var draft = MovementDraft.new(kind: "admission", responsible: "وكيل", today: "2026-12-11")
        draft.name = "عمر"
        draft.grade = "الصف الثاني"
        let done = await store.save(draft)
        XCTAssertTrue(done)
        let post = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }))
        XCTAssertEqual(post.url?.path, "/api/student-movements")
        let sent = try XCTUnwrap(body(of: post))
        XCTAssertEqual(Set(sent.keys), ["id", "revision", "studentId", "name", "grade", "classroom", "kind", "date", "school", "responsible", "status", "checks", "notes"])
        XCTAssertEqual(sent["revision"] as? Int, 0)
        XCTAssertEqual(sent["kind"] as? String, "admission")
        XCTAssertEqual(sent["checks"] as? [String], [])
        XCTAssertEqual(store.rows?.count, 4)
        XCTAssertEqual(store.rows?.first?.name, "عمر")
        XCTAssertEqual(store.notice, "تم حفظ الطلب.")
        XCTAssertFalse(store.saving)
    }

    func testSavingAChangedRequestReplacesTheOldRow() async throws {
        let store = stubbedStore()
        let list = try rows()
        var edited = MovementDraft(row: list[1])
        edited.status = "progress"
        let answer = #"{"row":{"id":"6f1f8c0e-0000-4000-8000-000000000002","revision":2,"studentId":"","name":"عمر خالد","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-10","school":"","responsible":"وكيل","status":"progress","checks":[],"notes":""}}"#
        answers(post: (200, answer))
        await store.load()
        let done = await store.save(edited)
        XCTAssertTrue(done)
        XCTAssertEqual(store.rows?.count, 3, "the same request is replaced, not added")
        XCTAssertEqual(store.rows?.first?.id, "6f1f8c0e-0000-4000-8000-000000000002")
        XCTAssertEqual(store.rows?.first?.status, "progress")
        let sent = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }).flatMap { body(of: $0) })
        XCTAssertEqual(sent["revision"] as? Int, 1, "the revision the row was read at")
    }

    func testAConflictShowsTheServersMessageAndLoadsTheListAgain() async {
        let store = stubbedStore()
        answers(post: (409, #"{"error":"تغير السجل. حدّث القائمة ثم أعد فتح الطلب"}"#))
        await store.load()
        var draft = MovementDraft.new(kind: "admission", responsible: "", today: "2026-12-11")
        draft.name = "عمر"
        let done = await store.save(draft)
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "تغير السجل. حدّث القائمة ثم أعد فتح الطلب")
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 2, "the list was loaded again")
        XCTAssertNil(store.notice)
    }

    func testAnotherRefusalDoesNotReload() async {
        let store = stubbedStore()
        answers(post: (400, #"{"error":"راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق."}"#))
        await store.load()
        var draft = MovementDraft.new(kind: "admission", responsible: "", today: "2026-12-11")
        draft.name = "عمر"
        let done = await store.save(draft)
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "راجع اسم الطالب والمدرسة والتاريخ وقائمة التحقق.")
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 1)
    }
}
