import XCTest
@testable import Khotwa

/// What Student Affairs reads and writes about the families: complaints, absence notices, the parents' notes and emergency contacts.
@MainActor
final class StaffCommunicationTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func encoded<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    private let complaint = #"""
    {"id":"c1","kind":"bullying","status":"open","details":"يضايقه زميل","eventDay":"2026-12-06","place":"الساحة","people":"أحمد",
     "messages":2,"createdAt":"2026-12-06T07:00:00.000Z","updatedAt":"2026-12-07T08:00:00.000Z","closedAt":"","closedBy":"",
     "studentId":"s1","studentName":"سالم","grade":"الأول","classroom":"أ","unread":true,"lastBy":"parent"}
    """#

    func testTheComplaintListAndTheThreadDecode() throws {
        let list = try decode(StaffComplaintList.self, #"{"scope":"open","counts":{"total":5,"waiting":2,"open":3},"complaints":[\#(complaint)]}"#)
        XCTAssertEqual(list.counts.waiting, 2)
        XCTAssertEqual(list.complaints.first?.studentName, "سالم")
        XCTAssertEqual(list.complaints.first?.unread, true)
        let thread = try decode(StaffComplaintDetail.self, #"""
        {"complaint":\#(complaint),"messages":[
          {"id":"m1","by":"parent","name":"","text":"أرجو المتابعة","at":"2026-12-06T07:00:00.000Z"},
          {"id":"m2","by":"note","name":"الوكيل","text":"تواصلت مع المعلم","at":"2026-12-07T07:00:00.000Z"}]}
        """#)
        XCTAssertEqual(thread.messages.map { $0.by }, ["parent", "note"])
        XCTAssertEqual(thread.messages.last?.name, "الوكيل")
    }

    func testTheMenuNumbersDecode() throws {
        XCTAssertEqual(try decode(StaffComplaintCount.self, #"{"waiting":3,"open":4}"#).waiting, 3)
        XCTAssertEqual(try decode(StaffNoticeCount.self, #"{"today":6,"unseen":2}"#).unseen, 2)
        let withPast = try decode(StaffNoticeCount.self, #"{"today":6,"unseen":5,"past":3}"#)
        XCTAssertEqual(withPast.past, 3, "three of the five unread are excuses for days gone")
        XCTAssertNil(try decode(StaffNoticeCount.self, #"{"today":6,"unseen":2}"#).past, "an older server sends no such number")
        XCTAssertEqual(try decode(StaffNoteCount.self, #"{"unseen":5}"#).unseen, 5)
    }

    func testWhatTheAppSendsHasTheShapeTheRoutesRead() throws {
        let reply = try encoded(StaffComplaintReply(id: "c1", text: "تم", status: "answered"))
        XCTAssertEqual(reply["op"] as? String, "reply")
        XCTAssertEqual(reply["id"] as? String, "c1")
        XCTAssertEqual(reply["status"] as? String, "answered")
        XCTAssertEqual(try encoded(StaffComplaintNote(id: "c1", text: "x"))["op"] as? String, "note")
        let status = try encoded(StaffComplaintSetStatus(id: "c1", status: "closed"))
        XCTAssertEqual(status["op"] as? String, "status")
        XCTAssertEqual(status["status"] as? String, "closed")
        XCTAssertEqual(try encoded(StaffComplaintSeen(id: "c1"))["op"] as? String, "seen")
        let notices = try encoded(StaffNoticesSeen(ids: ["a", "b"]))
        XCTAssertEqual(notices["op"] as? String, "seen")
        XCTAssertEqual(notices["ids"] as? [String], ["a", "b"])
        XCTAssertEqual(try encoded(StaffNotesSeen(ids: ["n"]))["ids"] as? [String], ["n"])
    }

    func testTheNoticesDecodeWithAndWithoutAnAttachment() throws {
        let json = #"""
        {"day":"2026-12-07","today":"2026-12-07","upcoming":false,"counts":{"total":2,"unseen":1},"notices":[
          {"id":"n1","studentId":"s1","studentName":"سالم","grade":"الأول","classroom":"أ","from":"2026-12-07","to":"2026-12-09","kind":"hospital","note":"موعد",
           "file":{"name":"report.pdf","mime":"application/pdf","size":1200},"status":"active","seen":false,"seenBy":"","createdAt":"2026-12-06T07:00:00.000Z","updatedAt":"2026-12-06T07:00:00.000Z"},
          {"id":"n2","studentId":"s2","studentName":"ليلى","grade":"الأول","classroom":"ب","from":"2026-12-07","to":"2026-12-07","kind":"sick","note":"",
           "file":null,"status":"active","seen":true,"seenBy":"الوكيل","createdAt":"2026-12-06T07:00:00.000Z","updatedAt":"2026-12-06T07:00:00.000Z"}]}
        """#
        let list = try decode(StaffNoticeList.self, json)
        XCTAssertEqual(list.notices.count, 2)
        XCTAssertEqual(list.notices[0].file?.name, "report.pdf")
        XCTAssertNil(list.notices[1].file)
        XCTAssertEqual(list.notices[1].seenBy, "الوكيل")
        let upcoming = try decode(StaffNoticeList.self, #"{"day":null,"today":"2026-12-07","upcoming":true,"counts":{"total":0,"unseen":0},"notices":[]}"#)
        XCTAssertNil(upcoming.day)
        XCTAssertTrue(upcoming.upcoming)
        let past = try decode(StaffNoticeList.self, #"{"day":null,"today":"2026-12-07","upcoming":false,"past":true,"counts":{"total":1,"unseen":1},"notices":[]}"#)
        XCTAssertNil(past.day)
        XCTAssertEqual(past.past, true, "the excuses for days already gone")
        XCTAssertNil(list.past, "a list from an older server does not say")
    }

    func testTheFamilyFileHasTheContactsAndTheNotes() throws {
        let file = try decode(StaffFamilyFile.self, #"""
        {"contacts":[{"id":"k1","studentId":"s1","studentName":"سالم","grade":"الأول","classroom":"أ","name":"محمد","relation":"uncle","relationText":"","phone":"0501234567","updatedAt":"2026-12-01T07:00:00.000Z"}],
         "notes":[{"id":"t1","studentId":"s1","studentName":"سالم","grade":"الأول","classroom":"أ","category":"allergy","text":"حساسية الفول","share":true,"seen":false,"seenBy":"",
                   "createdAt":"2026-12-01T07:00:00.000Z","updatedAt":"2026-12-01T07:00:00.000Z"}]}
        """#)
        XCTAssertEqual(file.contacts.first?.phone, "0501234567")
        XCTAssertEqual(file.notes.first?.share, true)
        XCTAssertEqual(file.notes.first?.category, "allergy")
    }

    func testAClassIsNamedFromItsGradeAndClassroomAndNeverWithAStrayDash() {
        XCTAssertEqual(classLabel("الأول", "أ"), "الأول - أ")
        XCTAssertEqual(classLabel("الأول", ""), "الأول")
        XCTAssertEqual(classLabel("  ", "أ"), "أ")
        XCTAssertEqual(classLabel("", ""), "")
    }

    func testEveryComplaintStatusHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for status in ["open", "investigating", "answered", "closed"] {
            XCTAssertFalse(StaffComplaintLabels.status(status, english).isEmpty, status)
            XCTAssertNotEqual(StaffComplaintLabels.status(status, arabic), StaffComplaintLabels.status(status, english), status)
        }
    }

    func testTheRepliesLimitsAreTheWebsites() {
        XCTAssertEqual(CommunicationStore.minText, 2)
        XCTAssertEqual(CommunicationStore.maxText, 2000)
    }

    func testTheMenuNumberAddsTheThreeKinds() {
        let store = CommunicationStore()
        XCTAssertEqual(store.waiting, 0)
        XCTAssertEqual(store.complaintScope, "open")
        XCTAssertEqual(store.noticeMode, "today")
        XCTAssertEqual(store.unseenPastNotices, 0)
        XCTAssertEqual(store.noteScope, "new")
    }
}
