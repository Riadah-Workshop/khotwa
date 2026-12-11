import XCTest
@testable import Khotwa

@MainActor
final class StaffNoticeTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func student(_ id: String, phone: String?, grade: String = "الأول", classroom: String = "أ", active: Int? = 1) -> StaffStudent {
        StaffStudent(id: id, name: "طالب " + id, grade: grade, classroom: classroom, guardian: nil, phone: phone, active: active, notes: nil)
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

    private func stubbedStore() -> NoticeStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return NoticeStore(api: api)
    }

    private func answers(post: (Int, String)) {
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return post }
            if request.url?.query?.contains("id=n1") == true { return (200, #"{"item":{"id":"n1","kind":"student","category":"late","priority":"normal","title":"إشعار تأخر","body":"تأخر الطالب اليوم عن الطابور","studentName":"سارة أحمد","schoolName":"مدرسة","createdAt":"2026-12-10T06:00:00.000Z","read":true},"withdrawn":false}"#) }
            return (200, Fixtures.staffSentNotices)
        }
    }

    // MARK: The rules

    func testTheKindsAreTheWebsitesTen() {
        XCTAssertEqual(NoticeKinds.categories, ["attendance", "late", "exit", "behavior", "academic", "health", "meeting", "activity", "commend", "general"])
        XCTAssertEqual(NoticeKinds.label("late", arabic: true), "التأخر")
        XCTAssertEqual(NoticeKinds.label("health", arabic: false), "Health and safety")
        XCTAssertEqual(NoticeKinds.suggestedTitle("meeting", arabic: false), "Invitation to visit the school")
        XCTAssertEqual(NoticeKinds.suggestedTitle("general", arabic: true), "إشعار من المدرسة")
        XCTAssertEqual(NoticeKinds.studentsMax, 150)
        XCTAssertEqual(NoticeKinds.titleMax, 120)
        XCTAssertEqual(NoticeKinds.bodyMax, 4000)
    }

    func testTheParentNumberRuleMatchesTheWebsite() {
        XCTAssertEqual(NoticeKinds.parentPhone("0501234567"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("+966 50 123 4567"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("966501234567"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("00966501234567"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("9660501234567"), "")
        XCTAssertEqual(NoticeKinds.parentPhone("05-0123 4567"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("٠٥٠١٢٣٤٥٦٧٨"), "")
        XCTAssertEqual(NoticeKinds.parentPhone("٠٥٠١٢٣٤٥٦٧"), "0501234567")
        XCTAssertEqual(NoticeKinds.parentPhone("0412345678"), "")
        XCTAssertEqual(NoticeKinds.parentPhone("05012345"), "")
        XCTAssertEqual(NoticeKinds.parentPhone(nil), "")
        XCTAssertEqual(NoticeKinds.parentPhone("abc"), "")
    }

    func testTheStudentListIsActiveNarrowedAndSortedByName() {
        let all = [
            student("ب", phone: "0501111111", grade: "الأول", classroom: "أ"),
            student("أ", phone: "0502222222", grade: "الأول", classroom: "ب"),
            student("ج", phone: "", grade: "الثاني", classroom: "أ"),
            student("د", phone: "0503333333", grade: "الأول", classroom: "أ", active: 0),
        ]
        XCTAssertEqual(NoticeKinds.shown(all, grade: "", classroom: "", query: "").map { $0.id }, ["أ", "ب", "ج"], "inactive students are left out")
        XCTAssertEqual(NoticeKinds.shown(all, grade: "الأول", classroom: "", query: "").map { $0.id }, ["أ", "ب"])
        XCTAssertEqual(NoticeKinds.shown(all, grade: "الأول", classroom: "أ", query: "").map { $0.id }, ["ب"])
        XCTAssertEqual(NoticeKinds.shown(all, grade: "", classroom: "", query: "  طالب ج ").map { $0.id }, ["ج"])
        XCTAssertEqual(NoticeKinds.grades(all), ["الأول", "الثاني"])
        XCTAssertEqual(NoticeKinds.classrooms(all, grade: "الأول"), ["أ", "ب"])
        XCTAssertEqual(NoticeKinds.classrooms(all, grade: ""), ["أ", "ب"])
        XCTAssertEqual(NoticeKinds.reachable(all, picked: ["أ", "ب", "ج", "د"]), 2, "no number, no notice; inactive is not counted")
    }

    // MARK: The draft

    func testTheSuggestedTitleFollowsTheKindUntilItIsTyped() {
        var draft = NoticeDraft(arabic: false)
        XCTAssertEqual(draft.title, "Notice from the school")
        draft.choose(category: "late", arabic: false)
        XCTAssertEqual(draft.title, "Late arrival notice")
        draft.write(title: "Meeting tomorrow")
        draft.choose(category: "health", arabic: false)
        XCTAssertEqual(draft.title, "Meeting tomorrow", "his own title stays")
        XCTAssertEqual(draft.category, "health")
        draft.write(title: "   ")
        draft.choose(category: "commend", arabic: true)
        XCTAssertEqual(draft.title, "شكر وتقدير", "an empty title is suggested again")
    }

    func testTheDraftIsReadyOnlyWithPeopleAndText() {
        var draft = NoticeDraft(arabic: true)
        XCTAssertFalse(draft.ready)
        draft.toggle("s1")
        XCTAssertFalse(draft.ready, "no text yet")
        draft.write(body: "ab")
        XCTAssertFalse(draft.ready, "two letters are too few")
        draft.write(body: "اجتماع غدًا")
        XCTAssertTrue(draft.ready)
        draft.write(title: "ab")
        XCTAssertFalse(draft.ready)
        draft.write(title: "عنوان")
        draft.pick((0..<NoticeKinds.studentsMax + 1).map { student(String($0), phone: nil) })
        XCTAssertTrue(draft.tooMany)
        XCTAssertFalse(draft.ready)
    }

    func testTheLimitsAreKeptWhileTyping() {
        var draft = NoticeDraft(arabic: true)
        draft.write(title: String(repeating: "ع", count: 200))
        XCTAssertEqual(draft.title.count, NoticeKinds.titleMax)
        draft.write(body: String(repeating: "ن", count: 5000))
        XCTAssertEqual(draft.body.count, NoticeKinds.bodyMax)
    }

    func testAfterASendThePeopleAndTheTextAreClearedButTheKindStays() {
        var draft = NoticeDraft(arabic: true)
        draft.choose(category: "behavior", arabic: true)
        draft.toggle("s1")
        draft.write(body: "نص")
        draft.important = true
        XCTAssertEqual(draft.priority, "important")
        draft.sentSomething()
        XCTAssertTrue(draft.picked.isEmpty)
        XCTAssertEqual(draft.body, "")
        XCTAssertEqual(draft.priority, "normal")
        XCTAssertEqual(draft.category, "behavior")
        XCTAssertEqual(draft.title, "إشعار سلوكي")
    }

    func testChoosingAGradeResetsTheClassAndTheIdsAreSorted() {
        var draft = NoticeDraft(arabic: true)
        draft.classroom = "ب"
        draft.choose(grade: "الثاني")
        XCTAssertEqual(draft.classroom, "")
        draft.toggle("b")
        draft.toggle("a")
        draft.toggle("c")
        draft.toggle("c")
        XCTAssertEqual(draft.ids, ["a", "b"])
    }

    // MARK: The store

    func testTheSentListDecodesAndIsAskedForStudentNotices() async throws {
        let list = try decode(StaffSentList.self, Fixtures.staffSentNotices)
        XCTAssertEqual(list.items.map { $0.id }, ["n1", "n2", "n3"])
        XCTAssertEqual(list.items[1].priority, "important")
        XCTAssertFalse(list.items[1].parentHasAccount)
        XCTAssertTrue(list.items[2].withdrawn)
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.loadSent()
        XCTAssertEqual(store.sent?.count, 3)
        XCTAssertEqual(StubProtocol.seen.first?.url?.path, "/api/inbox")
        XCTAssertEqual(StubProtocol.seen.first?.url?.query, "sent=student")
    }

    func testASendPostsTheWebsitesBodyAndShowsTheResult() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true,"sent":2,"withoutAccount":1,"skipped":[{"studentId":"s9","name":"خالد","reason":"no_phone"}]}"#))
        let done = await store.send(studentIDs: ["s1", "s3", "s9"], category: "late", priority: "important", title: "  إشعار تأخر ", body: " تأخر اليوم  ")
        XCTAssertTrue(done)
        let post = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }))
        XCTAssertEqual(post.url?.path, "/api/inbox")
        let sent = try XCTUnwrap(body(of: post))
        XCTAssertEqual(sent["op"] as? String, "send-student")
        let data = try XCTUnwrap(sent["data"] as? [String: Any])
        XCTAssertEqual(data["studentIds"] as? [String], ["s1", "s3", "s9"])
        XCTAssertEqual(data["category"] as? String, "late")
        XCTAssertEqual(data["priority"] as? String, "important")
        XCTAssertEqual(data["title"] as? String, "إشعار تأخر")
        XCTAssertEqual(data["body"] as? String, "تأخر اليوم")
        XCTAssertEqual(store.result?.sent, 2)
        XCTAssertEqual(store.result?.withoutAccount, 1)
        XCTAssertEqual(store.result?.skipped.first?.reason, "no_phone")
        XCTAssertEqual(store.sent?.count, 3, "the sent list was loaded again")
        XCTAssertFalse(store.sending)
    }

    func testASendThatReachedNobodyIsNotDone() async {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true,"sent":0,"withoutAccount":0,"skipped":[{"studentId":"s9","name":"خالد","reason":"no_phone"}]}"#))
        let done = await store.send(studentIDs: ["s9"], category: "general", priority: "normal", title: "عنوان", body: "نص")
        XCTAssertFalse(done, "the text stays so it can be sent again")
        XCTAssertEqual(store.result?.sent, 0)
    }

    func testTheServersRefusalIsShownAndNothingIsSentForTooManyOrNoStudents() async {
        let store = stubbedStore()
        answers(post: (400, #"{"error":"العنوان من 3 إلى 120 حرفاً"}"#))
        let done = await store.send(studentIDs: ["s1"], category: "general", priority: "normal", title: "عنوان", body: "نص")
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "العنوان من 3 إلى 120 حرفاً")
        XCTAssertNil(store.result)
        StubProtocol.seen = []
        let empty = await store.send(studentIDs: [], category: "general", priority: "normal", title: "عنوان", body: "نص")
        let many = await store.send(studentIDs: (0...NoticeKinds.studentsMax).map { String($0) }, category: "general", priority: "normal", title: "عنوان", body: "نص")
        XCTAssertFalse(empty)
        XCTAssertFalse(many)
        XCTAssertTrue(StubProtocol.seen.isEmpty)
    }

    func testOpeningANoticeShowsItsTextAndOpeningItAgainHidesIt() async {
        let store = stubbedStore()
        answers(post: (200, "{}"))
        await store.toggle("n1")
        XCTAssertEqual(store.openedID, "n1")
        XCTAssertEqual(store.openedBody, "تأخر الطالب اليوم عن الطابور")
        XCTAssertEqual(StubProtocol.seen.first?.url?.query, "id=n1")
        await store.toggle("n1")
        XCTAssertNil(store.openedID)
    }

    func testWithdrawingPostsTheIdAndLoadsTheListAgain() async throws {
        let store = stubbedStore()
        answers(post: (200, #"{"ok":true}"#))
        let done = await store.withdraw("n1")
        XCTAssertTrue(done)
        let post = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }))
        let sent = try XCTUnwrap(body(of: post))
        XCTAssertEqual(sent["op"] as? String, "withdraw")
        XCTAssertEqual((sent["data"] as? [String: Any])?["id"] as? String, "n1")
        XCTAssertEqual(store.sent?.count, 3)
        XCTAssertNil(store.withdrawing)
    }

    func testAFailedWithdrawalKeepsTheListAndShowsTheMessage() async {
        let store = stubbedStore()
        answers(post: (403, #"{"error":"غير مسموح"}"#))
        let done = await store.withdraw("n1")
        XCTAssertFalse(done)
        XCTAssertEqual(store.actionError, "غير مسموح")
    }

    // MARK: The group message

    func testTheNumberRuleIsTheWebsitesOnTheSameInputs() {
        // Expected values were produced by running lib/group-message.ts on these inputs.
        let expected: [(String, String)] = [
            ("0501234567", "966501234567"), ("+966501234567", "966501234567"), ("966501234567", "966501234567"),
            ("00966501234567", "966501234567"), ("501234567", "966501234567"), ("٠٥٠١٢٣٤٥٦٧", "966501234567"),
            ("05012345", ""), ("0412345678", ""), ("+971501234567", "971501234567"), ("00971501234567", "971501234567"),
            ("0096650123456", ""), ("966401234567", ""), ("+966 50 123 4567", "966501234567"), ("050-123-4567", "966501234567"),
            ("abc", ""), ("", ""), ("  0501234567  ", "966501234567"), ("9660501234567", "966501234567"),
            ("1234567890", "1234567890"), ("0", ""), ("0012345678", ""), ("+1 (415) 555-2671", "14155552671"),
            ("96650123456789", ""), ("٠٠٩٦٦٥٠١٢٣٤٥٦٧", "966501234567"),
        ]
        for (input, output) in expected {
            XCTAssertEqual(GroupMessage.phone(input), output, "input: \(input)")
        }
    }

    func testSiblingsShareOneNumberAndTheOthersAreListedForReview() {
        let all = [
            student("a", phone: "0501234567"), student("b", phone: "+966501234567"), student("c", phone: ""),
            student("d", phone: "0412345678"), student("e", phone: "+971501234567"), student("f", phone: "0509999999"),
            student("g", phone: "0501234567", active: 0),
        ]
        let result = GroupMessage.recipients(all, picked: ["a", "b", "c", "d", "e", "f", "g"])
        XCTAssertEqual(result.selected.map { $0.id }, ["a", "b", "c", "d", "e", "f"], "inactive students are not chosen")
        XCTAssertEqual(result.recipients.map { $0.phone }, ["966501234567", "971501234567", "966509999999"])
        XCTAssertEqual(result.recipients[0].students.map { $0.id }, ["a", "b"])
        XCTAssertEqual(result.missing.map { $0.id }, ["c"])
        XCTAssertEqual(result.invalid.map { $0.id }, ["d"])
        XCTAssertEqual(result.duplicates, 1)
        XCTAssertEqual(GroupMessage.numbers(result.recipients, format: "local", separator: "\n"), "0501234567\n+971501234567\n0509999999")
        XCTAssertEqual(GroupMessage.numbers(result.recipients, format: "international", separator: ", "), "+966501234567, +971501234567, +966509999999")
        XCTAssertEqual(GroupMessage.numbers([], format: "local", separator: "\n"), "")
    }

    func testTheGroupListCanShowOnlyTheChosen() {
        let all = [student("a", phone: "0501234567"), student("b", phone: "0502222222"), student("c", phone: "")]
        XCTAssertEqual(GroupMessage.visible(all, grade: "", classroom: "", query: "", onlyPicked: false, picked: ["b"]).count, 3)
        XCTAssertEqual(GroupMessage.visible(all, grade: "", classroom: "", query: "", onlyPicked: true, picked: ["b"]).map { $0.id }, ["b"])
        XCTAssertEqual(GroupMessage.separators, ["\n", ", ", "; "])
        XCTAssertEqual(GroupMessage.messageMax, 5000)
    }
}
