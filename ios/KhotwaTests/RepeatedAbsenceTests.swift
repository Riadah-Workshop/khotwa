import XCTest
@testable import Khotwa

@MainActor
final class RepeatedAbsenceTests: XCTestCase {
    // 2026-12-06 is a Sunday, so 06…10 are school days, 11 is Friday, 12 Saturday and 13 a Sunday again.

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func student(_ id: String, active: Int = 1) -> String {
        #"{"id":"\#(id)","name":"طالب \#(id)","grade":"الأول","classroom":"أ","guardian":"","phone":"0501234567","active":\#(active)}"#
    }

    private func row(_ student: String, _ date: String, _ status: String = "absent", round: String = "r1", stamp: String = "2026-12-01T05:00:00.000Z") -> String {
        #"{"id":"\#(date):\#(student)","roundId":"\#(round)","studentId":"\#(student)","date":"\#(date)","name":"x","grade":"الأول","classroom":"أ","status":"\#(status)","notes":"","updatedAt":"\#(stamp)"}"#
    }

    private func data(students: [String], rows: [String], approved: Bool = true) throws -> StaffData {
        let completed = approved ? 1 : 0
        let round = #"{"id":"r1","date":"2026-12-06","grade":"الأول","classroom":"أ","revision":1,"completed":\#(completed),"total":1}"#
        let other = #"{"id":"r2","date":"2026-12-07","grade":"الأول","classroom":"أ","revision":1,"completed":0,"total":1}"#
        let json = #"{"students":[\#(students.joined(separator: ","))],"attendance":[\#(rows.joined(separator: ","))],"cases":[],"attendanceRounds":[\#(round),\#(other)]}"#
        return try decode(StaffData.self, json)
    }

    private func pattern(_ value: StaffData, _ id: String) throws -> RepeatedAbsence.Pattern {
        let all = RepeatedAbsence.patterns(students: value.students, attendance: value.attendance, rounds: value.attendanceRounds ?? [])
        return try XCTUnwrap(all.first(where: { $0.studentId == id }))
    }

    // MARK: School days

    func testFridayAndSaturdayAreNotSchoolDays() {
        XCTAssertTrue(RepeatedAbsence.isSchoolDay("2026-12-06"))
        XCTAssertTrue(RepeatedAbsence.isSchoolDay("2026-12-10"))
        XCTAssertFalse(RepeatedAbsence.isSchoolDay("2026-12-11"))
        XCTAssertFalse(RepeatedAbsence.isSchoolDay("2026-12-12"))
        XCTAssertFalse(RepeatedAbsence.isSchoolDay("2026-02-30"), "a day that does not exist")
        XCTAssertFalse(RepeatedAbsence.isSchoolDay("12/10/2026"))
    }

    func testAThursdayIsFollowedByTheSunday() {
        XCTAssertEqual(RepeatedAbsence.nextSchoolDay("2026-12-06"), "2026-12-07")
        XCTAssertEqual(RepeatedAbsence.nextSchoolDay("2026-12-10"), "2026-12-13")
        XCTAssertEqual(RepeatedAbsence.nextSchoolDay("2026-12-31"), "2027-01-03", "across the new year")
    }

    // MARK: Who qualifies

    func testThreeSchoolDaysInARowQualify() throws {
        let value = try data(students: [student("a")], rows: [row("a", "2026-12-06"), row("a", "2026-12-07"), row("a", "2026-12-08")])
        let found = try pattern(value, "a")
        XCTAssertEqual(found.longest, 3)
        XCTAssertTrue(found.consecutive)
        XCTAssertFalse(found.intermittent)
        XCTAssertEqual(found.lastAbsent, "2026-12-08")
        XCTAssertEqual(RepeatedAbsence.eligibleIDs(value), ["a"])
    }

    func testTheWeekendDoesNotBreakARun() throws {
        let value = try data(students: [student("b")], rows: [row("b", "2026-12-09"), row("b", "2026-12-10"), row("b", "2026-12-13")])
        let found = try pattern(value, "b")
        XCTAssertEqual(found.longest, 3, "Wednesday, Thursday and the next Sunday follow each other")
        XCTAssertTrue(found.consecutive)
    }

    func testAGapBreaksTheRun() throws {
        let value = try data(students: [student("c")], rows: [row("c", "2026-12-06"), row("c", "2026-12-07"), row("c", "2026-12-09")])
        let found = try pattern(value, "c")
        XCTAssertEqual(found.longest, 2)
        XCTAssertFalse(found.eligible)
        XCTAssertEqual(found.total, 3)
    }

    func testTenAbsencesQualifyEvenWithGaps() throws {
        var rows: [String] = []
        for date in ["2026-11-01", "2026-11-03", "2026-11-08", "2026-11-10", "2026-11-15", "2026-11-17", "2026-11-22", "2026-11-24", "2026-11-29", "2026-12-01"] { rows.append(row("d", date)) }
        let value = try data(students: [student("d")], rows: rows)
        let found = try pattern(value, "d")
        XCTAssertEqual(found.total, 10)
        XCTAssertEqual(found.longest, 1)
        XCTAssertTrue(found.intermittent)
        XCTAssertFalse(found.consecutive)
        XCTAssertTrue(found.eligible)
    }

    func testFridayRecordsAreIgnored() throws {
        let value = try data(students: [student("e")], rows: [row("e", "2026-12-10"), row("e", "2026-12-11"), row("e", "2026-12-13")])
        let found = try pattern(value, "e")
        XCTAssertEqual(found.total, 2, "the Friday row is not counted")
        XCTAssertEqual(found.longest, 2)
    }

    func testOnlyApprovedRoundsAndActiveStudentsCount() throws {
        let rows = [row("f", "2026-12-06"), row("f", "2026-12-07", round: "r2"), row("f", "2026-12-08"), row("g", "2026-12-06"), row("g", "2026-12-07"), row("g", "2026-12-08")]
        let value = try data(students: [student("f"), student("g", active: 0)], rows: rows)
        let found = try pattern(value, "f")
        XCTAssertEqual(found.dates, ["2026-12-06", "2026-12-08"], "the row of a round that was never approved is left out")
        let all = RepeatedAbsence.patterns(students: value.students, attendance: value.attendance, rounds: value.attendanceRounds ?? [])
        XCTAssertNil(all.first(where: { $0.studentId == "g" }), "an archived student has no follow-up")
        let none = try data(students: [student("f")], rows: rows, approved: false)
        XCTAssertTrue(RepeatedAbsence.eligibleIDs(none).isEmpty)
    }

    func testTheLatestSaveOfADayWins() throws {
        let rows = [
            row("h", "2026-12-06", "absent", stamp: "2026-12-06T05:00:00.000Z"),
            row("h", "2026-12-06", "late", stamp: "2026-12-06T06:00:00.000Z"),
            row("h", "2026-12-07", "absent", stamp: "2026-12-07T05:00:00.000Z"),
            row("h", "2026-12-07", "present", stamp: "2026-12-07T05:00:00.000Z"),
        ]
        let value = try data(students: [student("h")], rows: rows)
        let found = try pattern(value, "h")
        XCTAssertEqual(found.total, 0, "a later «late» and a tie won by «present» both cancel the absence")
    }

    // MARK: The parent's message

    func testThePhoneRuleIsTheWebsites() {
        XCTAssertEqual(RepeatedAbsence.phone("0501234567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("501234567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("+966 50 123 4567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("00966501234567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("966 0501234567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("٠٥٠١٢٣٤٥٦٧"), "966501234567", "Arabic-Indic digits")
        XCTAssertEqual(RepeatedAbsence.phone("۰۵۰۱۲۳۴۵۶۷"), "966501234567", "Persian digits")
        XCTAssertEqual(RepeatedAbsence.phone("(050) 123-4567"), "966501234567")
        XCTAssertEqual(RepeatedAbsence.phone("447911123456"), "447911123456", "another country's number stays")
        XCTAssertEqual(RepeatedAbsence.phone("05012"), "")
        XCTAssertEqual(RepeatedAbsence.phone("0501234567 ext 5"), "", "letters make it invalid")
        XCTAssertEqual(RepeatedAbsence.phone(""), "")
        XCTAssertEqual(RepeatedAbsence.phone("0123456789012345678"), "", "too long")
    }

    func testTheMessageIsTheWebsitesText() {
        let text = RepeatedAbsence.message(name: "سارة أحمد", total: 4, lastAbsent: "2026-12-10", school: "مدرسة النور")
        XCTAssertEqual(text, "ولي أمر الطالب سارة أحمد، السلام عليكم.\nمدرسة النور\nبلغ غياب الطالب 4 أيام، وآخر غياب بتاريخ 2026-12-10. نأمل التواصل مع شؤون الطلاب لتوضيح الأسباب ومتابعة انتظام الطالب.\nمع تحيات شؤون الطلاب.")
    }

    func testTheWhatsAppLinkNeedsAValidNumber() throws {
        XCTAssertNil(RepeatedAbsence.whatsappURL(phone: "abc", message: "x"))
        let url = try XCTUnwrap(RepeatedAbsence.whatsappURL(phone: "0501234567", message: "a b"))
        XCTAssertEqual(url.absoluteString, "https://wa.me/966501234567?text=a%20b")
    }

    // MARK: Writing

    private func stubbedStore() -> StaffStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return StaffStore(api: api)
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

    func testTheFollowUpsAndTheirHistoryDecode() throws {
        let value = try decode(StaffData.self, Fixtures.staffFollowUps)
        XCTAssertEqual(value.absenceFollowups?.count, 2)
        let store = StaffStore()
        store.data = value
        XCTAssertEqual(store.absenceFollow(of: "s1")?.totalCount, 4)
        XCTAssertNil(store.absenceFollow(of: "nobody"))
        let history = RepeatedAbsence.history(value.absenceEvents ?? [], studentID: "s1")
        XCTAssertEqual(history.map { $0.id }, ["e3", "e1"], "newest first, and a day-by-day notice is not part of it")
    }

    func testSavingAFollowUpSendsTheStatusContactNotesAndKind() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, Fixtures.staffFollowUps)
        }
        let saved = await store.absenceFollow("s1", status: "done", contact: "sent", notes: "  تم التواصل مع ولي الأمر  ", kind: "sent")
        XCTAssertTrue(saved)
        let sent = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }).flatMap { body(of: $0) })
        XCTAssertEqual(sent["op"] as? String, "absence-follow")
        let payload = sent["data"] as? [String: Any]
        XCTAssertEqual(payload?["studentId"] as? String, "s1")
        XCTAssertEqual(payload?["status"] as? String, "done")
        XCTAssertEqual(payload?["contactStatus"] as? String, "sent")
        XCTAssertEqual(payload?["notes"] as? String, "تم التواصل مع ولي الأمر")
        XCTAssertEqual(payload?["kind"] as? String, "sent")
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 1, "the data was reloaded")
    }

    func testAServerRefusalIsShown() async {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (404, #"{"error":"حالة المتابعة غير موجودة"}"#) }
        let saved = await store.absenceFollow("zz", status: "open", contact: "none", notes: "x", kind: "update")
        XCTAssertFalse(saved)
        XCTAssertEqual(store.actionError, "حالة المتابعة غير موجودة")
    }
}
