import XCTest
@testable import Khotwa

@MainActor
final class StudentDirectoryTests: XCTestCase {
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

    private func stubbedStore() -> StaffStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = StaffStore(api: api)
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return store
    }

    private func answers(post: (Int, String)) {
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return post }
            return (200, Fixtures.staffData)
        }
    }

    private func posts() -> [URLRequest] { StubProtocol.seen.filter { $0.httpMethod == "POST" } }

    private func good() -> StudentDraft {
        var draft = StudentDraft.blank
        draft.name = "  سارة أحمد "
        draft.grade = " الصف الأول"
        draft.classroom = "أ "
        draft.guardian = " أحمد "
        draft.phone = "٠٥٠١٢٣٤٥٦٧"
        draft.notes = " ملاحظة "
        return draft
    }

    // MARK: The rules

    func testTheNumberRuleIsTheWebsites() {
        for good in ["", "0501234567", "+966 50 123 4567", "(050) 123-4567", "05012345678901234567890123456"] { XCTAssertTrue(StudentDirectory.phoneAllowed(good), good) }
        for bad in ["050x", "٠٥٠١٢٣٤٥٦٧", "05.01", "050/123", "abc"] { XCTAssertFalse(StudentDirectory.phoneAllowed(bad), bad) }
    }

    func testAStudentIsCheckedBeforeItIsSent() {
        var draft = StudentDraft.blank
        XCTAssertEqual(StudentDirectory.problem(draft, arabic: true), "اكتب اسم الطالب (حرفان على الأقل)")
        draft.name = "س"
        XCTAssertNotNil(StudentDirectory.problem(draft, arabic: false))
        draft.name = "سارة"
        XCTAssertEqual(StudentDirectory.problem(draft, arabic: false), "Grade and class are required")
        draft.grade = "الأول"
        XCTAssertNotNil(StudentDirectory.problem(draft, arabic: true), "a class is required too")
        draft.classroom = "أ"
        XCTAssertNil(StudentDirectory.problem(draft, arabic: true))
        draft.phone = "٠٥٠١٢٣٤٥٦٧"
        XCTAssertNil(StudentDirectory.problem(draft, arabic: true), "Arabic digits are turned into Latin ones, which the route needs")
        draft.phone = "05-ab"
        XCTAssertEqual(StudentDirectory.problem(draft, arabic: false), "The parent's number accepts digits and + ( ) - only")
        draft.phone = String(repeating: "1", count: 31)
        XCTAssertNotNil(StudentDirectory.problem(draft, arabic: true), "at most 30 characters")
        draft.phone = ""
        draft.name = String(repeating: "ن", count: 151)
        XCTAssertNotNil(StudentDirectory.problem(draft, arabic: true), "a name has at most 150 letters")
    }

    func testWhatIsSentIsTrimmedWithLatinDigitsAndNoIdForANewStudent() throws {
        let payload = good().payload
        XCTAssertNil(payload.id)
        XCTAssertEqual([payload.name, payload.grade, payload.classroom, payload.guardian, payload.phone, payload.notes], ["سارة أحمد", "الصف الأول", "أ", "أحمد", "0501234567", "ملاحظة"])
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(payload)) as? [String: Any]
        XCTAssertNil(json?["id"], "a new student has no id key")
        XCTAssertEqual(Set(json?.keys.map { $0 } ?? []), ["name", "grade", "classroom", "guardian", "phone", "notes"])
    }

    func testAnExistingStudentKeepsHisIdAndReadsHisFields() throws {
        let student = StaffStudent(id: "s1", name: "سارة أحمد", grade: "الصف الأول", classroom: "أ", guardian: "أحمد", phone: "0501234567", active: 1, notes: "ملاحظة")
        let draft = StudentDraft(student: student)
        XCTAssertEqual(draft.id, "s1")
        XCTAssertEqual(draft.notes, "ملاحظة")
        XCTAssertEqual(draft.payload.id, "s1")
        let empty = StudentDraft(student: StaffStudent(id: "s2", name: "منى", grade: "الأول", classroom: "ب", guardian: nil, phone: nil, active: 1, notes: nil))
        XCTAssertEqual([empty.guardian, empty.phone, empty.notes], ["", "", ""])
    }

    func testTheFinderListsArchivedStudentsOnlyWhenAsked() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.load()
        XCTAssertEqual(store.search("").map { $0.id }, ["s1"], "an archived student is not offered")
        XCTAssertEqual(Set(store.search("", includeArchived: true).map { $0.id }), ["s1", "s2"])
        XCTAssertEqual(store.search("منى", includeArchived: true).map { $0.id }, ["s2"])
        XCTAssertTrue(store.search("منى").isEmpty)
    }

    // MARK: The store

    func testAddingAStudentPostsTheStudentAndLoadsTheDataAgain() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true}"#))
        await store.load()
        let done = await store.saveStudent(good())
        XCTAssertTrue(done)
        let sent = posts()
        XCTAssertEqual(sent.count, 1, "a new student does not ask for the class lists to be updated")
        let first = try XCTUnwrap(body(of: sent[0]))
        XCTAssertEqual(first["op"] as? String, "student")
        let data = try XCTUnwrap(first["data"] as? [String: Any])
        XCTAssertEqual(data["name"] as? String, "سارة أحمد")
        XCTAssertEqual(data["phone"] as? String, "0501234567")
        XCTAssertNil(data["id"])
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 2, "the data was loaded again")
        XCTAssertFalse(store.saving)
    }

    func testChangingAStudentThenUpdatesTheClassLists() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true}"#))
        await store.load()
        var draft = good()
        draft.id = "s1"
        let done = await store.saveStudent(draft)
        XCTAssertTrue(done)
        let ops = posts().compactMap { body(of: $0)?["op"] as? String }
        XCTAssertEqual(ops, ["student", "attendance-roster-sync"], "as the website does after a change")
        let data = try XCTUnwrap(body(of: posts()[0])?["data"] as? [String: Any])
        XCTAssertEqual(data["id"] as? String, "s1")
    }

    /// Counts the writes the stub has answered (the stub answers on another thread).
    private final class Writes: @unchecked Sendable {
        private let lock = NSLock()
        private var count = 0
        func next() -> Int {
            lock.lock()
            defer { lock.unlock() }
            count += 1
            return count
        }
        var total: Int {
            lock.lock()
            defer { lock.unlock() }
            return count
        }
    }

    func testAFailedClassListUpdateKeepsTheFormOpenAndShowsTheMessage() async {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true}"#))
        await store.load()
        let writes = Writes()
        StubProtocol.handler = { request in
            guard request.httpMethod == "POST" else { return (200, Fixtures.staffData) }
            return writes.next() == 1 ? (200, #"{"ok":true}"#) : (400, #"{"error":"تعذر تحديث القوائم"}"#)
        }
        var draft = good()
        draft.id = "s1"
        let done = await store.saveStudent(draft)
        XCTAssertFalse(done, "the student is saved but the lists are not: the form stays so that saving again repeats the step")
        XCTAssertEqual(store.actionError, "تعذر تحديث القوائم")
        XCTAssertEqual(writes.total, 2)
    }

    func testARefusedSaveShowsTheServersMessageAndSyncsNothing() async {
        let store = stubbedStore()
        answers(post: (404, #"{"error":"الطالب غير موجود"}"#))
        await store.load()
        var draft = good()
        draft.id = "gone"
        let done = await store.saveStudent(draft)
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "الطالب غير موجود")
        XCTAssertEqual(posts().count, 1)
    }

    func testArchivingAndRestoring() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true}"#))
        await store.load()
        let archived = await store.setArchived("s1", archived: true)
        XCTAssertTrue(archived)
        let restored = await store.setArchived("s2", archived: false)
        XCTAssertTrue(restored)
        let sent = posts().compactMap { body(of: $0) }
        XCTAssertEqual(sent[0]["op"] as? String, "archive")
        let first = try XCTUnwrap(sent[0]["data"] as? [String: Any])
        XCTAssertEqual(first["id"] as? String, "s1")
        XCTAssertEqual(first["active"] as? Bool, false, "archiving sends active: false")
        let second = try XCTUnwrap(sent[1]["data"] as? [String: Any])
        XCTAssertEqual(second["active"] as? Bool, true)
    }
}
