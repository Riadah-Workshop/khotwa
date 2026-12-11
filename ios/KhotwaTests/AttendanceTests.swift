import XCTest
@testable import Khotwa

@MainActor
final class AttendanceTests: XCTestCase {
    private let day = "2026-12-10"
    private let grade = "الأول"
    private let classroom = "أ"

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func data() throws -> StaffData {
        try decode(StaffData.self, Fixtures.staffAttendance)
    }

    private func loadedStore() throws -> StaffStore {
        let store = StaffStore()
        store.data = try data()
        return store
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

    private func stubbedStore() -> StaffStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return StaffStore(api: api)
    }

    private func posts() -> [[String: Any]] {
        StubProtocol.seen.filter { $0.httpMethod == "POST" }.compactMap { body(of: $0) }
    }

    // MARK: Data

    func testRoundsEventsAndRowsDecode() throws {
        let value = try data()
        XCTAssertEqual(value.attendanceRounds?.count, 2)
        XCTAssertEqual(value.attendanceRounds?.first?.revision, 2)
        XCTAssertEqual(value.attendanceRounds?.first?.completed, 1)
        XCTAssertEqual(value.absenceEvents?.count, 5)
        XCTAssertEqual(value.attendance.first?.roundId, AttendanceLogic.roundID(day, grade, classroom))
        XCTAssertEqual(value.attendance.first?.rowID, "2026-12-10:s1")
    }

    func testARowWithoutAnIdUsesTheWebsiteId() throws {
        let row = try decode(StaffAttendance.self, #"{"studentId":"s9","date":"2026-12-01","status":"present"}"#)
        XCTAssertEqual(row.rowID, "2026-12-01:s9")
    }

    func testTheOlderStaffDataStillDecodes() throws {
        let value = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertNil(value.attendanceRounds)
        XCTAssertNil(value.absenceEvents)
    }

    // MARK: The round and its id

    func testARoundIdIsTheWebsitesJSONArray() {
        XCTAssertEqual(AttendanceLogic.roundID(day, grade, classroom), "[\"2026-12-10\",\"الأول\",\"أ\"]")
        XCTAssertFalse(AttendanceLogic.roundID(day, "الصف/1", classroom).contains("\\"), "a slash is not escaped, as JSON.stringify does")
    }

    func testGradesAndClassesComeFromActiveStudentsAndRounds() throws {
        let value = try data()
        XCTAssertEqual(AttendanceLogic.grades(value), [grade], "a grade with only an inactive student is not offered")
        XCTAssertEqual(AttendanceLogic.classrooms(value, grade: grade, date: day), ["أ", "ب"])
    }

    func testTheRosterOfASavedRoundIsWhoWasSavedAndOtherwiseTheActiveClass() throws {
        let value = try data()
        let saved = AttendanceLogic.roster(value, date: day, grade: grade, classroom: classroom)
        XCTAssertEqual(saved.map { $0.id }, ["s1", "s2"], "a student who joined later is not in an approved round")
        XCTAssertEqual(saved.map { $0.name }, ["سارة أحمد", "منى خالد"])
        let fresh = AttendanceLogic.roster(value, date: "2026-12-11", grade: grade, classroom: classroom)
        XCTAssertEqual(fresh.map { $0.id }, ["s1", "s2", "s5"], "an unsaved day lists the class's active students by name")
    }

    func testTheDraftStartsFromWhatWasSavedAndEverybodyElsePresent() throws {
        let value = try data()
        let roster = AttendanceLogic.roster(value, date: day, grade: grade, classroom: classroom)
        let rows = AttendanceLogic.saved(value, roundID: AttendanceLogic.roundID(day, grade, classroom))
        let draft = AttendanceLogic.startingDraft(roster: roster, saved: rows)
        XCTAssertEqual(draft["s1"], RoundMark(status: "absent", notes: "مريضة"))
        XCTAssertEqual(draft["s2"]?.status, "present")
        let blank = AttendanceLogic.startingDraft(roster: roster, saved: [])
        XCTAssertEqual(blank.values.map { $0.status }, ["present", "present"])
    }

    func testTheRosterIsOutdatedOnlyTodayAndOnlyWhenTheClassChanged() throws {
        let value = try data()
        XCTAssertTrue(AttendanceLogic.isOutdated(value, date: day, grade: grade, classroom: classroom, today: day), "s5 joined after the round was approved")
        XCTAssertFalse(AttendanceLogic.isOutdated(value, date: day, grade: grade, classroom: classroom, today: "2026-12-11"), "an earlier day is never outdated")
        XCTAssertFalse(AttendanceLogic.isOutdated(value, date: "2026-12-11", grade: grade, classroom: classroom, today: "2026-12-11"), "a day without a round has nothing to update")
    }

    func testCountsTreatLateAsPresent() {
        let roster = [RosterEntry(id: "a", name: "أ"), RosterEntry(id: "b", name: "ب"), RosterEntry(id: "c", name: "ج"), RosterEntry(id: "d", name: "د")]
        let draft: [String: RoundMark] = [
            "a": RoundMark(status: "present", notes: ""),
            "b": RoundMark(status: "late", notes: ""),
            "c": RoundMark(status: "absent", notes: ""),
        ]
        let counts = AttendanceLogic.counts(roster: roster, draft: draft)
        XCTAssertEqual(counts, AttendanceLogic.Counts(total: 4, present: 3, late: 1, absent: 1))
    }

    func testThePayloadCoversTheWholeRosterAndNeverSendsUnmarked() {
        let roster = [RosterEntry(id: "a", name: "أ"), RosterEntry(id: "b", name: "ب")]
        let payload = AttendanceLogic.payload(date: day, grade: grade, classroom: classroom, revision: 4, roster: roster, draft: ["a": RoundMark(status: "late", notes: "زحام")])
        XCTAssertEqual(payload.revision, 4)
        XCTAssertEqual(payload.records.map { $0.studentId }, ["a", "b"])
        XCTAssertEqual(payload.records.map { $0.status }, ["late", "present"])
        XCTAssertEqual(payload.records.first?.notes, "زحام")
    }

    // MARK: The parent's notice

    func testNoticeStateFollowsTheWebsiteRule() throws {
        let value = try data()
        let events = value.absenceEvents ?? []
        let s1 = try XCTUnwrap(value.attendance.first(where: { $0.rowID == "2026-12-10:s1" }))
        let s3 = try XCTUnwrap(value.attendance.first(where: { $0.rowID == "2026-12-09:s3" }))
        XCTAssertEqual(AttendanceLogic.notice(for: s1, events: events).status, "sent", "a confirmed send wins over an opened one")
        XCTAssertEqual(AttendanceLogic.notice(for: s3, events: events).status, "opened", "a send for another day does not count")
        XCTAssertEqual(AttendanceLogic.notice(for: s3, events: []).status, "none")
    }

    func testTheAbsenceMessageIsTheWebsitesText() throws {
        let value = try data()
        let s1 = try XCTUnwrap(value.attendance.first(where: { $0.rowID == "2026-12-10:s1" }))
        let today = AttendanceLogic.absenceMessage(s1, today: day, deputy: "أ. خالد", school: "مدرسة النور")
        XCTAssertEqual(today, "السلام عليكم،\nابنكم سارة أحمد غائب اليوم الموافق 2026-12-10.\nالصف: الأول — الفصل: أ\nوكيل شؤون الطلاب: أ. خالد\nمدرسة النور")
        let later = AttendanceLogic.absenceMessage(s1, today: "2026-12-11", deputy: " ", school: "")
        XCTAssertTrue(later.contains("غائب بتاريخ 2026-12-10."))
        XCTAssertTrue(later.contains("وكيل شؤون الطلاب: ________________"))
        XCTAssertTrue(later.hasSuffix("مدرسة الحرمين الابتدائية بالخبر"))
    }

    // MARK: The draft of a class

    private func model(_ value: StaffData) -> RoundModel {
        let result = RoundModel()
        result.date = day
        result.sync(value)
        return result
    }

    func testTheFirstVisitChoosesTheFirstGradeAndClass() throws {
        let value = try data()
        let result = model(value)
        XCTAssertEqual(result.grade, grade)
        XCTAssertEqual(result.classroom, classroom)
        XCTAssertEqual(result.status(of: "s1"), "absent")
        XCTAssertEqual(result.notes(of: "s1"), "مريضة")
        XCTAssertFalse(result.dirty)
        XCTAssertEqual(result.baseRevision, 2)
    }

    func testMarkingMakesTheDraftDirtyAndALaterSyncKeepsIt() throws {
        let value = try data()
        let result = model(value)
        result.mark("s2", "late")
        XCTAssertTrue(result.dirty)
        result.sync(value)
        XCTAssertEqual(result.status(of: "s2"), "late", "fresh data does not erase unsaved marks")
        let counts = result.counts(result.roster(value))
        XCTAssertEqual(counts, AttendanceLogic.Counts(total: 2, present: 1, late: 1, absent: 1))
    }

    func testAColleaguesSaveIsNoticedAndTheDraftCanBeReloaded() throws {
        let value = try data()
        let result = model(value)
        result.mark("s2", "absent")
        XCTAssertFalse(result.changedElsewhere(value))
        let newer = try decode(StaffData.self, Fixtures.staffAttendance.replacingOccurrences(of: "\"revision\":2", with: "\"revision\":3"))
        XCTAssertTrue(result.changedElsewhere(newer))
        result.reload(newer)
        XCTAssertFalse(result.dirty)
        XCTAssertEqual(result.baseRevision, 3)
        XCTAssertFalse(result.changedElsewhere(newer))
        XCTAssertEqual(result.status(of: "s2"), "present")
    }

    func testEverybodyPresentKeepsTheLateOnes() throws {
        let value = try data()
        let result = model(value)
        result.mark("s2", "late")
        result.allPresent(value)
        XCTAssertEqual(result.status(of: "s1"), "present")
        XCTAssertEqual(result.status(of: "s2"), "late")
    }

    func testSearchAndAbsentOnlyNarrowTheList() throws {
        let value = try data()
        let result = model(value)
        let roster = result.roster(value)
        result.search = "منى"
        XCTAssertEqual(result.visible(roster).map { $0.id }, ["s2"])
        result.search = ""
        result.absentsOnly = true
        XCTAssertEqual(result.visible(roster).map { $0.id }, ["s1"])
    }

    func testMovingToAnotherClassDropsTheDraftAndLoadsTheOther() throws {
        let value = try data()
        let result = model(value)
        result.mark("s2", "absent")
        result.move(classroom: "ب", value)
        XCTAssertEqual(result.classroom, "ب")
        XCTAssertFalse(result.dirty)
        XCTAssertEqual(result.roster(value).map { $0.id }, ["s3"])
        result.move(date: "2026-12-09", value)
        XCTAssertEqual(result.status(of: "s3"), "absent", "the saved round of that day is shown")
        XCTAssertEqual(result.baseRevision, 1)
    }

    func testSavingQuotesTheRevisionTheDraftWasLoadedAt() throws {
        let value = try data()
        let result = model(value)
        result.mark("s2", "absent")
        let payload = result.payload(value)
        XCTAssertEqual(payload.revision, 2)
        XCTAssertEqual(payload.records.map { $0.status }, ["absent", "absent"])
    }

    // MARK: Writing

    func testApprovingARoundSendsTheAttendanceOpAndReloads() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"total":2,"present":1,"late":0,"absent":1}"#) }
            return (200, Fixtures.staffAttendance)
        }
        let value = try data()
        store.data = value
        let result = model(value)
        result.mark("s2", "absent")
        let saved = await store.saveRound(result.payload(value))
        XCTAssertTrue(saved)
        let sent = try XCTUnwrap(posts().first)
        XCTAssertEqual(sent["op"] as? String, "attendance")
        let payload = sent["data"] as? [String: Any]
        XCTAssertEqual(payload?["date"] as? String, day)
        XCTAssertEqual(payload?["grade"] as? String, grade)
        XCTAssertEqual(payload?["classroom"] as? String, classroom)
        XCTAssertEqual(payload?["revision"] as? Int, 2)
        XCTAssertEqual((payload?["records"] as? [[String: Any]])?.count, 2)
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 1, "the data was reloaded")
        XCTAssertFalse(store.saving)
    }

    func testAStaleRevisionIsShownAndTheDataIsReloaded() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (409, #"{"error":"تغير الحصر لدى مستخدم آخر. أعد تحميله قبل الاعتماد."}"#) }
            return (200, Fixtures.staffAttendance)
        }
        let value = try data()
        store.data = value
        let saved = await store.saveRound(model(value).payload(value))
        XCTAssertFalse(saved)
        XCTAssertNotNil(store.actionError)
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 1, "what is really saved is shown again")
    }

    func testMarkingAnAbsentStudentLateQuotesTheRoundsRevision() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, Fixtures.staffAttendance)
        }
        store.data = try data()
        let record = try XCTUnwrap(store.attendanceRecord("2026-12-10:s1"))
        let done = await store.markLate(record)
        XCTAssertTrue(done)
        let sent = try XCTUnwrap(posts().first)
        XCTAssertEqual(sent["op"] as? String, "attendance-late")
        let payload = sent["data"] as? [String: Any]
        XCTAssertEqual(payload?["roundId"] as? String, AttendanceLogic.roundID(day, grade, classroom))
        XCTAssertEqual(payload?["studentId"] as? String, "s1")
        XCTAssertEqual(payload?["revision"] as? Int, 2)
    }

    func testARowWithoutARoundCannotBeCorrectedAndNothingIsSent() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (200, #"{"ok":true}"#) }
        store.data = try data()
        let row = try decode(StaffAttendance.self, #"{"studentId":"s1","date":"2026-12-10","status":"absent"}"#)
        let done = await store.markLate(row)
        XCTAssertFalse(done)
        XCTAssertNotNil(store.actionError)
        XCTAssertTrue(StubProtocol.seen.isEmpty)
    }

    func testAScanSendsTheDayAndTheTrimmedCode() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"scanned":true,"name":"سارة أحمد","total":2,"present":2,"late":0,"absent":0}"#) }
            return (200, Fixtures.staffAttendance)
        }
        let answer = await store.scan(date: day, code: " 0000123456789012 ")
        XCTAssertEqual(answer?.name, "سارة أحمد")
        XCTAssertNil(answer?.duplicate)
        let sent = try XCTUnwrap(posts().first)
        XCTAssertEqual(sent["op"] as? String, "attendance-scan")
        let payload = sent["data"] as? [String: Any]
        XCTAssertEqual(payload?["date"] as? String, day)
        XCTAssertEqual(payload?["code"] as? String, "0000123456789012")
    }

    func testADuplicateScanIsRecognised() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"duplicate":true,"name":"سارة أحمد"}"#) }
            return (200, Fixtures.staffAttendance)
        }
        let answer = await store.scan(date: day, code: "1")
        XCTAssertEqual(answer?.duplicate, true)
    }

    func testAUnknownCodeShowsTheServersMessage() async {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (400, #"{"error":"لم يُعثر على طالب نشط بهذا الباركود."}"#) }
        let answer = await store.scan(date: day, code: "9")
        XCTAssertNil(answer)
        XCTAssertEqual(store.actionError, "لم يُعثر على طالب نشط بهذا الباركود.")
    }

    func testTheNoticeIsRecordedAsOpenedThenSent() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, Fixtures.staffAttendance)
        }
        store.data = try data()
        let record = try XCTUnwrap(store.attendanceRecord("2026-12-09:s3"))
        let first = await store.absenceNotice(record, status: "opened", message: " نص ")
        let second = await store.absenceNotice(record, status: "sent", message: "نص")
        XCTAssertTrue(first && second)
        let sent = posts()
        XCTAssertEqual(sent.count, 2)
        XCTAssertEqual(sent[0]["op"] as? String, "attendance-notification")
        let payload = sent[0]["data"] as? [String: Any]
        XCTAssertEqual(payload?["attendanceId"] as? String, "2026-12-09:s3")
        XCTAssertEqual(payload?["status"] as? String, "opened")
        XCTAssertEqual(payload?["message"] as? String, "نص")
        XCTAssertEqual((sent[1]["data"] as? [String: Any])?["status"] as? String, "sent")
    }

    func testUpdatingTheClassListsSendsAnEmptyBody() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, Fixtures.staffAttendance)
        }
        store.data = try data()
        let done = await store.syncRoster()
        XCTAssertTrue(done)
        let sent = try XCTUnwrap(posts().first)
        XCTAssertEqual(sent["op"] as? String, "attendance-roster-sync")
        XCTAssertEqual((sent["data"] as? [String: Any])?.count, 0)
    }

    func testTheStoreKnowsTheDeputyAndTheNoticeState() throws {
        let store = try loadedStore()
        XCTAssertEqual(store.deputyName, "أ. خالد")
        let record = try XCTUnwrap(store.attendanceRecord("2026-12-10:s1"))
        XCTAssertEqual(store.noticeStatus(record), "sent")
        XCTAssertNil(store.attendanceRecord("missing"))
    }
}
