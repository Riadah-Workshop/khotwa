import XCTest
@testable import Khotwa

/// «التسجيل الجماعي»: the group's rules and the request it sends. The sample requests were run through the website's own
/// `batchCaseSchema` (lib/batch-late.ts) and the summaries are what its `summarizeExtra` writes.
@MainActor
final class BatchCasesTests: XCTestCase {
    private let requestID = "3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"
    /// 07:30 in Riyadh on Friday 2026-12-11.
    private var now: Date { DateText.instant(fromISO: "2026-12-11T04:30:00.000Z")! }

    private static let rosterJSON = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","guardian":"","phone":"","active":1},
       {"id":"s4","name":"نورة علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":0},
       {"id":"s5","name":"هند عمر","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s6","name":"أحمد علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s7","name":"باسم فهد","grade":"الأول","classroom":"ب","guardian":"","phone":"","active":1}],
     "cases":[
       {"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:20:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
       {"id":"c2","studentId":"s2","type":"التأخر الصباحي","occurredAt":"2026-12-10T21:30:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
       {"id":"c3","studentId":"s3","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:25:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":"2026-12-11T05:00:00.000Z"},
       {"id":"c4","studentId":"s5","type":"الاستئذان","occurredAt":"2026-12-11T04:10:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""},
       {"id":"c5","studentId":"s6","type":"التأخر الصباحي","occurredAt":"2026-12-10T05:00:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":""}],
     "attendance":[],"settings":{"school":"مدرسة النور","schoolStartTime":"07:30"},"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func roster() throws -> StaffData {
        try decode(StaffData.self, BatchCasesTests.rosterJSON)
    }

    private func body(of request: URLRequest) -> [String: Any]? {
        var data = request.httpBody
        if data == nil, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 4096)
            var collected = Data()
            while stream.hasBytesAvailable {
                let count = stream.read(&buffer, maxLength: buffer.count)
                if count <= 0 { break }
                collected.append(buffer, count: count)
            }
            data = collected
        }
        guard let bytes = data else { return nil }
        return (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any]
    }

    private func stubbedStore() -> StaffStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return StaffStore(api: api)
    }

    private func json(_ payload: BatchCasePayload) throws -> NSDictionary {
        let data = try JSONEncoder().encode(payload)
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? NSDictionary)
    }

    // MARK: The kinds and the starting values

    func testAGroupCanBeAnyKindButAnIncident() {
        XCTAssertEqual(BatchCases.types.count, 8)
        XCTAssertFalse(BatchCases.types.contains(CaseKinds.incident))
        XCTAssertEqual(BatchCases.types, CaseKinds.types.filter { $0 != "الوقائع والإسعافات" })
        XCTAssertEqual(BatchCases.studentsMax, 200)
    }

    func testTheGroupWordingOfTheActionIsThePlural() {
        XCTAssertEqual(BatchCases.defaultAction("التأخر الصباحي"), "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم")
        XCTAssertEqual(BatchCases.defaultAction("التأخر عن دخول الحصة"), "تسجيل التأخر والسماح للطلاب بدخول الحصة")
        XCTAssertEqual(BatchCases.defaultAction("الاستئذان"), "اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور")
        XCTAssertEqual(BatchCases.defaultAction("الملاحظات"), "")
        XCTAssertEqual(BatchCases.defaultAction("المخالفات السلوكية"), "")
    }

    func testANewGroupIsMorningLatenessStartingNow() {
        let draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        XCTAssertEqual(draft.type, "التأخر الصباحي")
        XCTAssertEqual(draft.shared.extra, ["arrivalTime": "07:30", "schoolStartTime": "07:15"])
        XCTAssertEqual(draft.shared.action, "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم")
        XCTAssertEqual(draft.shared.followStatus, "none")
        XCTAssertEqual(draft.studentIds, [])
        XCTAssertEqual(draft.day, "2026-12-11")
        XCTAssertEqual(draft.requestId, requestID)
    }

    func testARequestIdIsALowercaseUUID() {
        let id = BatchCaseDraft.makeRequestID()
        XCTAssertEqual(id.count, 36)
        XCTAssertEqual(id, id.lowercased())
        XCTAssertNotNil(UUID(uuidString: id))
        XCTAssertNotEqual(id, BatchCaseDraft.makeRequestID())
    }

    func testAnotherKindStartsOverAndClearsTheStudents() {
        var draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        draft.studentIds = ["s1", "s2"]
        draft.shared.answer("reason", "عارض صحي")
        draft.start(type: "الملاحظات", now: now)
        XCTAssertEqual(draft.studentIds, [])
        XCTAssertEqual(draft.shared.extra, [:])
        XCTAssertEqual(draft.shared.action, "")
        draft.start(type: "التأخر عن دخول الحصة", now: now)
        XCTAssertEqual(draft.shared.extra, ["lateTime": "07:30", "entryTime": "07:30"])
        XCTAssertEqual(draft.shared.action, "تسجيل التأخر والسماح للطلاب بدخول الحصة")
        XCTAssertEqual(draft.requestId, requestID, "the request id only changes after a save")
    }

    func testChoosingTheSameKindAgainChangesNothing() {
        var draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        draft.studentIds = ["s1"]
        draft.shared.answer("reason", "عارض صحي")
        let before = draft
        draft.start(type: "التأخر الصباحي", now: now)
        XCTAssertEqual(draft, before)
    }

    func testAnotherDayClearsTheStudentsButTheSameTimeDoesNot() {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.studentIds = ["s1", "s2"]
        draft.move(to: now)
        XCTAssertEqual(draft.studentIds, ["s1", "s2"])
        draft.move(to: now.addingTimeInterval(-86_400))
        XCTAssertEqual(draft.studentIds, [])
        XCTAssertEqual(draft.day, "2026-12-10")
    }

    func testAfterASaveTheGroupIsEmptyAndHasANewRequestId() {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.studentIds = ["s1"]
        draft.shared.answer("reason", "ازدحام الطريق")
        draft.finish()
        XCTAssertEqual(draft.studentIds, [])
        XCTAssertNotEqual(draft.requestId, requestID)
        XCTAssertEqual(draft.shared.extra["reason"], "ازدحام الطريق", "the shared answers stay for the next group")
    }

    // MARK: What is missing

    func testWhatIsMissingIsSaidInTheWebsitesOrder() {
        let lang = TestLanguage.make(.ar, for: self)
        var draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        XCTAssertEqual(draft.problem(lang, now: now), "حدد الطلاب أولًا")
        draft.studentIds = ["s1"]
        XCTAssertEqual(draft.problem(lang, now: now), "أكمل: سبب التأخر")
        draft.shared.answer("reason", "ازدحام الطريق")
        XCTAssertNil(draft.problem(lang, now: now))
        draft.start(type: "الملاحظات", now: now)
        draft.studentIds = ["s1"]
        XCTAssertEqual(draft.problem(lang, now: now), "اكتب تفاصيل الحالة")
        draft.shared.details = "ملاحظة"
        XCTAssertEqual(draft.problem(lang, now: now), "اكتب الإجراء المتخذ")
        draft.shared.action = "توجيه"
        XCTAssertNil(draft.problem(lang, now: now))
    }

    func testAFutureTimeIsRefusedAndTheWordsFollowTheLanguage() {
        let lang = TestLanguage.make(.en, for: self)
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.studentIds = ["s1"]
        draft.shared.answer("reason", "عارض صحي")
        draft.shared.occurredAt = now.addingTimeInterval(600)
        XCTAssertEqual(draft.problem(lang, now: now), "The case cannot be dated in the future")
        draft.shared.occurredAt = now.addingTimeInterval(120)
        XCTAssertNil(draft.problem(lang, now: now), "up to five minutes ahead is allowed, as on the server")
        draft.studentIds = []
        XCTAssertEqual(draft.problem(lang, now: now), "Select students first")
    }

    // MARK: What is sent

    func testAMorningLateGroupIsWhatTheWebsiteSends() throws {
        var draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        draft.studentIds = ["s1", "s2"]
        draft.shared.answer("reason", "ازدحام الطريق")
        let expected: NSDictionary = [
            "requestId": requestID,
            "studentIds": ["s1", "s2"],
            "type": "التأخر الصباحي",
            "occurredAt": "2026-12-11T04:30:00.000Z",
            "extra": ["arrivalTime": "07:30", "schoolStartTime": "07:15", "reason": "ازدحام الطريق"],
            "details": "",
            "action": "تسجيل التأخر والسماح للطلاب بالدخول إلى فصولهم",
            "followStatus": "none",
        ]
        XCTAssertEqual(try json(draft.payload), expected)
    }

    func testAnEarlyLeaveGroupLeavesTheDetailsForTheServerToWrite() throws {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.start(type: "الاستئذان", now: now)
        draft.studentIds = ["s1", "s2"]
        draft.shared.answer("reason", "موعد")
        draft.shared.answer("exitTime", "10:00")
        draft.shared.answer("recipientName", "أحمد")
        draft.shared.answer("relationship", "الأب")
        draft.shared.details = "نص قديم لا يُرسل"
        let expected: NSDictionary = [
            "requestId": requestID,
            "studentIds": ["s1", "s2"],
            "type": "الاستئذان",
            "occurredAt": "2026-12-11T04:30:00.000Z",
            "extra": ["reason": "موعد", "exitTime": "10:00", "recipientName": "أحمد", "relationship": "الأب"],
            "details": "",
            "action": "اعتماد الاستئذان وتسليم الطلاب للمستلم المذكور",
            "followStatus": "none",
        ]
        XCTAssertEqual(try json(draft.payload), expected)
        XCTAssertEqual(CaseKinds.summary("الاستئذان", CaseKinds.cleaned("الاستئذان", draft.shared.extra)), "سبب الاستئذان: موعد • وقت الخروج: 10:00 • اسم المستلم: أحمد • صلة القرابة: الأب", "the review shows what the website's summary writes")
    }

    func testANoteGroupSendsItsDetailsAndFollowUp() throws {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.start(type: "الملاحظات", now: now)
        draft.studentIds = ["s1", "s2"]
        draft.shared.details = "  ملاحظة للمجموعة  "
        draft.shared.action = "توجيه الطلاب"
        draft.shared.followStatus = "open"
        let expected: NSDictionary = [
            "requestId": requestID,
            "studentIds": ["s1", "s2"],
            "type": "الملاحظات",
            "occurredAt": "2026-12-11T04:30:00.000Z",
            "extra": [String: String](),
            "details": "ملاحظة للمجموعة",
            "action": "توجيه الطلاب",
            "followStatus": "open",
        ]
        XCTAssertEqual(try json(draft.payload), expected)
    }

    func testALessonLateGroupIsWhatTheWebsiteSends() throws {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.start(type: "التأخر عن دخول الحصة", now: now)
        draft.studentIds = ["s1", "s2"]
        draft.shared.answer("lesson", "الثالثة")
        draft.shared.answer("reason", "دورة المياه")
        draft.shared.answer("teacherName", "خالد")
        draft.shared.answer("lateTime", "09:10")
        draft.shared.answer("entryTime", "09:15")
        let expected: NSDictionary = [
            "requestId": requestID,
            "studentIds": ["s1", "s2"],
            "type": "التأخر عن دخول الحصة",
            "occurredAt": "2026-12-11T04:30:00.000Z",
            "extra": ["lesson": "الثالثة", "reason": "دورة المياه", "teacherName": "خالد", "lateTime": "09:10", "entryTime": "09:15"],
            "details": "",
            "action": "تسجيل التأخر والسماح للطلاب بدخول الحصة",
            "followStatus": "none",
        ]
        XCTAssertEqual(try json(draft.payload), expected)
        XCTAssertEqual(CaseKinds.summary("التأخر عن دخول الحصة", CaseKinds.cleaned("التأخر عن دخول الحصة", draft.shared.extra)), "الحصة: الثالثة • سبب التأخر: دورة المياه • اسم المعلم: خالد • وقت التأخر: 09:10 • وقت إذن الدخول: 09:15")
    }

    func testAViolationGroupTakesItsActionFromTheChoice() throws {
        var draft = BatchCaseDraft.new(now: now, requestId: requestID)
        draft.start(type: "المخالفات السلوكية", now: now)
        draft.studentIds = ["s1"]
        draft.shared.answer("violation", CaseKinds.violations[0])
        draft.shared.answer("actionChoice", CaseKinds.behaviorActions[0])
        draft.shared.details = "مخالفة جماعية"
        XCTAssertEqual(draft.payload.action, CaseKinds.behaviorActions[0])
        XCTAssertNil(draft.problem(TestLanguage.make(.ar, for: self), now: now))
    }

    // MARK: The list of students

    func testTheListIsActiveStudentsByGradeThenClassThenName() throws {
        let students = try roster().students
        let ids = BatchCases.visible(students, grade: "", classroom: "", query: "").map { $0.id }
        XCTAssertEqual(ids, ["s1", "s2", "s5", "s7", "s3", "s6"], "the archived student is not listed")
        XCTAssertEqual(BatchCases.visible(students, grade: "الأول", classroom: "ب", query: "").map { $0.id }, ["s7", "s3"])
        XCTAssertEqual(BatchCases.visible(students, grade: "الثاني", classroom: "", query: "").map { $0.id }, ["s6"])
        XCTAssertEqual(BatchCases.visible(students, grade: "", classroom: "", query: " منى ").map { $0.id }, ["s2"])
        XCTAssertEqual(BatchCases.visible(students, grade: "", classroom: "", query: "لا أحد").count, 0)
    }

    func testOnlyMorningLatenessMarksStudentsAsAlreadyRecordedOnThatRiyadhDay() throws {
        let cases = try roster().cases
        XCTAssertEqual(BatchCases.alreadyLate(cases, type: "التأخر الصباحي", day: "2026-12-11"), ["s1", "s2"], "s2 came at 00:30 Riyadh time; the deleted case and the other kind do not count")
        XCTAssertEqual(BatchCases.alreadyLate(cases, type: "التأخر الصباحي", day: "2026-12-10"), ["s6"])
        XCTAssertEqual(BatchCases.alreadyLate(cases, type: "الاستئذان", day: "2026-12-11"), [])
        XCTAssertEqual(BatchCases.alreadyLate(cases, type: "الملاحظات", day: "2026-12-11"), [])
    }

    func testSelectingTheShownStudentsSkipsTheRecordedOnesAndKeepsTheOrder() throws {
        let students = try roster().students
        let shown = BatchCases.visible(students, grade: "", classroom: "", query: "")
        let picked = BatchCases.adding(["s6"], shown: shown, already: ["s1", "s2"])
        XCTAssertEqual(picked, ["s6", "s5", "s7", "s3"])
        XCTAssertEqual(BatchCases.adding(picked, shown: shown, already: ["s1", "s2"]), picked, "doing it twice adds nobody twice")
    }

    func testAtMostTwoHundredStudentsCanBeChosen() throws {
        let rows = (0..<205).map { #"{"id":"x\#($0)","name":"طالب \#($0)","grade":"الأول","classroom":"أ","active":1}"# }
        let students = try decode([StaffStudent].self, "[" + rows.joined(separator: ",") + "]")
        let all = BatchCases.adding([], shown: students, already: [])
        XCTAssertEqual(all.count, 200)
        XCTAssertEqual(all.last, "x199")
        XCTAssertEqual(BatchCases.toggled(all, "x200", already: []), all, "a 201st student is not added")
        XCTAssertFalse(BatchCases.canPick(all, "x200", already: []))
        XCTAssertTrue(BatchCases.canPick(all, "x5", already: []), "a chosen student can always be unticked")
        XCTAssertEqual(BatchCases.toggled(all, "x5", already: []).count, 199)
        XCTAssertEqual(BatchCases.toggled(Array(all.prefix(199)), "x200", already: []).count, 200)
    }

    func testAStudentAlreadyRecordedCannotBeTicked() {
        XCTAssertEqual(BatchCases.toggled(["s3"], "s1", already: ["s1"]), ["s3"])
        XCTAssertFalse(BatchCases.canPick(["s3"], "s1", already: ["s1"]))
        XCTAssertEqual(BatchCases.toggled(["s3"], "s5", already: ["s1"]), ["s3", "s5"])
        XCTAssertEqual(BatchCases.toggled(["s3", "s5"], "s3", already: []), ["s5"])
    }

    // MARK: Words

    func testTheResultLineIsTheWebsitesSentence() {
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BatchCases.resultLine(saved: 3, skipped: 0, ar), "تم تسجيل: 3 طالب")
        XCTAssertEqual(BatchCases.resultLine(saved: 3, skipped: 2, ar), "تم تسجيل: 3 طالب • تم تجاوز الطلاب المسجلين مسبقًا: 2")
        let en = TestLanguage.make(.en, for: self)
        XCTAssertEqual(BatchCases.resultLine(saved: 2, skipped: 0, en), "Recorded: 2 students")
        XCTAssertEqual(BatchCases.resultLine(saved: 1, skipped: 1, en), "Recorded: 1 student • Previously recorded students skipped: 1")
    }

    func testTheSharedListHasTheKindTheDayAndOneLinePerStudent() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let students = try roster().students.filter { ["s1", "s2"].contains($0.id) }
        let text = BatchCases.listText(type: "التأخر الصباحي", day: "2026-12-11", students: students, lang)
        XCTAssertEqual(text, "التأخر الصباحي — 2026-12-11\n1. سارة أحمد — الأول / أ\n2. منى خالد — الأول / أ")
    }

    // MARK: Saving

    private let savedAnswer = #"{"ok":true,"records":[{"id":"b1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-11T04:30:00.000Z","details":"d","action":"a","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"2026-12-11T04:31:00.000Z","deletedAt":""}],"skipped":1,"skippedNames":["منى خالد"]}"#

    private func lateGroup() -> BatchCaseDraft {
        var draft = BatchCaseDraft.new(schoolStart: "07:15", now: now, requestId: requestID)
        draft.studentIds = ["s1", "s2"]
        draft.shared.answer("reason", "ازدحام الطريق")
        return draft
    }

    func testSavingAGroupSendsCaseBatchAndReloads() async throws {
        let store = stubbedStore()
        let answer = savedAnswer
        let roster = BatchCasesTests.rosterJSON
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, answer) }
            return (200, roster)
        }
        let outcome = await store.saveBatch(lateGroup())
        XCTAssertEqual(outcome?.saved.map { $0.id }, ["b1"])
        XCTAssertEqual(outcome?.skipped, 1)
        XCTAssertEqual(outcome?.skippedNames, ["منى خالد"])
        let posts = StubProtocol.seen.filter { $0.httpMethod == "POST" }
        XCTAssertEqual(posts.count, 1)
        XCTAssertEqual(posts.first?.url?.path, "/api/data")
        let sent = body(of: try XCTUnwrap(posts.first))
        XCTAssertEqual(sent?["op"] as? String, "case-batch")
        let data = sent?["data"] as? [String: Any]
        XCTAssertEqual(data?["requestId"] as? String, requestID)
        XCTAssertEqual(data?["studentIds"] as? [String], ["s1", "s2"])
        XCTAssertEqual(store.allCases.count, 4, "the list was reloaded")
        XCTAssertFalse(store.saving)
    }

    func testAGroupWhereEveryoneWasSkippedIsStillAnAnswer() async {
        let store = stubbedStore()
        let roster = BatchCasesTests.rosterJSON
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"records":[],"skipped":2,"skippedNames":["سارة أحمد","منى خالد"]}"#) }
            return (200, roster)
        }
        let outcome = await store.saveBatch(lateGroup())
        XCTAssertEqual(outcome?.saved.count, 0)
        XCTAssertEqual(outcome?.skipped, 2)
        XCTAssertEqual(outcome?.skippedNames, ["سارة أحمد", "منى خالد"])
    }

    func testAnAnswerWithoutTheListsStillCounts() async {
        let store = stubbedStore()
        let roster = BatchCasesTests.rosterJSON
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, roster)
        }
        let outcome = await store.saveBatch(lateGroup())
        XCTAssertEqual(outcome, BatchOutcome(saved: [], skipped: 0, skippedNames: []))
    }

    func testARefusedGroupShowsTheReasonAndRetriesWithTheSameRequestId() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (409, #"{"error":"تغيرت قائمة الطلاب. اختر طلابًا نشطين فقط."}"#) }
        let draft = lateGroup()
        let first = await store.saveBatch(draft)
        XCTAssertNil(first)
        XCTAssertEqual(store.actionError, "تغيرت قائمة الطلاب. اختر طلابًا نشطين فقط.")
        XCTAssertEqual(StubProtocol.seen.count, 1, "nothing was reloaded")
        let second = await store.saveBatch(draft)
        XCTAssertNil(second)
        let ids = StubProtocol.seen.compactMap { body(of: $0) }.compactMap { ($0["data"] as? [String: Any])?["requestId"] as? String }
        XCTAssertEqual(ids, [requestID, requestID], "a retry is the same request, so no student is recorded twice")
    }

    func testTheModelDecodesWhatTheServerSends() throws {
        let saved = try decode(StaffBatchSaved.self, savedAnswer)
        XCTAssertEqual(saved.ok, true)
        XCTAssertEqual(saved.records?.first?.studentId, "s1")
        XCTAssertEqual(saved.skipped, 1)
        XCTAssertEqual(saved.skippedNames, ["منى خالد"])
    }
}
