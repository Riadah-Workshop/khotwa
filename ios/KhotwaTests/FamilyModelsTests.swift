import XCTest
@testable import Khotwa

/// The shapes the website's parent routes send for absence notices, activities, emergency contacts and notes, and complaints, and what the app
/// sends back (app/api/parent/absence, activities, child-info, complaints).
@MainActor
final class FamilyModelsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func object<T: Encodable>(_ value: T) throws -> [String: Any] {
        let data = try JSONEncoder().encode(value)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    func testAbsenceNoticesDecodeAndTheBodiesCarryTheirOperation() throws {
        let list = try decode(AbsenceNoticeList.self, #"""
        {"now":"2026-12-15T09:00:00.000Z","today":"2026-12-15","lastDay":"2027-01-28","schoolDaysAhead":30,"holidays":[],
         "notices":[{"id":"n1","schoolId":"s1","schoolName":"مدرسة","studentId":"st1","studentName":"سالم","grade":"الثالث","classroom":"أ","from":"2026-12-16","to":"2026-12-17",
         "kind":"hospital","note":"موعد","file":null,"status":"active","seen":false,"createdAt":"x","updatedAt":"y","can":{"change":true,"cancel":true,"end":"cancel","attach":true}}]}
        """#)
        XCTAssertEqual(list.lastDay, "2027-01-28")
        XCTAssertEqual(list.notices.first?.kind, "hospital")
        XCTAssertEqual(list.notices.first?.can.cancel, true)
        XCTAssertEqual(list.notices.first?.seen, false)

        let create = try object(AbsenceCreate(schoolId: "s1", studentId: "st1", from: "2026-12-16", to: "2026-12-17", kind: "sick", note: ""))
        XCTAssertEqual(create["op"] as? String, "create")
        XCTAssertEqual(create["kind"] as? String, "sick")
        XCTAssertEqual(try object(AbsenceCancel(id: "n1"))["op"] as? String, "cancel")
        XCTAssertEqual(AbsenceKinds.all.count, 5)
    }

    func testActivitiesDecodeAndAnswersAreShapedLikeTheWebsite() throws {
        let list = try decode(ActivityList.self, #"""
        {"today":"2026-12-15","waiting":1,"items":[{"answerId":"a1","schoolId":"s1","schoolName":"مدرسة","studentId":"st1","studentName":"سالم","grade":"الثالث","classroom":"أ",
         "offer":{"id":"o1","tripId":"t1","kind":"trip","title":"رحلة المتحف","destination":"المتحف الوطني","date":"2026-12-20","meetingTime":"07:00","departureTime":"07:30",
         "returnTime":"13:00","supervisor":"أ. خالد","details":"","bring":"ماء","priceHalalas":4550,"paymentNote":"","replyBy":"","status":"open","sentAt":"x"},
         "answer":"pending","declineKind":"","declineNote":"","answeredAt":"","window":"open"}]}
        """#)
        let item = try XCTUnwrap(list.items.first)
        XCTAssertEqual(item.id, "a1")
        XCTAssertTrue(item.isOpen)
        XCTAssertEqual(list.waiting, 1)
        XCTAssertEqual(item.offer.priceHalalas, 4550)

        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(item.offer.price(english), "45.50 SAR")
        let whole = try decode(ActivityOffer.self, #"{"id":"o","title":"t","destination":"","date":"2026-12-20","meetingTime":"07:00","departureTime":"","returnTime":"13:00","supervisor":"","details":"","bring":"","priceHalalas":4500,"paymentNote":"","replyBy":"","status":"open"}"#)
        XCTAssertEqual(whole.price(english), "45 SAR")
        let free = try decode(ActivityOffer.self, #"{"id":"o","title":"t","destination":"","date":"2026-12-20","meetingTime":"07:00","departureTime":"","returnTime":"13:00","supervisor":"","details":"","bring":"","priceHalalas":0,"paymentNote":"","replyBy":"","status":"open"}"#)
        XCTAssertEqual(free.price(english), "Free")

        let declined = try object(ActivityAnswer(answerId: "a1", answer: "declined", declineKind: "price", note: "غالٍ"))
        XCTAssertEqual(declined["op"] as? String, "answer")
        XCTAssertEqual(declined["answer"] as? String, "declined")
        XCTAssertEqual(declined["declineKind"] as? String, "price")
        XCTAssertEqual(DeclineKinds.all, ["price", "type", "other"])
    }

    func testEmergencyContactsAndNotesDecodeAndTheBodiesNameTheChild() throws {
        let info = try decode(FamilyInfo.self, #"""
        {"limits":{"contacts":6,"notes":20},
         "contacts":[{"id":"c1","schoolId":"s1","studentId":"st1","name":"فاطمة","relation":"mother","relationText":"","phone":"0555000001","updatedAt":"x"}],
         "notes":[{"id":"n1","schoolId":"s1","studentId":"st1","category":"allergy","text":"حساسية","share":true,"seen":false,"updatedAt":"x"}]}
        """#)
        XCTAssertEqual(info.contacts.first?.relation, "mother")
        XCTAssertEqual(info.notes.first?.share, true)

        let add = try object(ContactAdd(children: [FamilyChildRef(schoolId: "s1", studentId: "st1")], name: "فاطمة", relation: "mother", relationText: "", phone: "0555000001"))
        XCTAssertEqual(add["op"] as? String, "contact_add")
        let children = add["children"] as? [[String: Any]]
        XCTAssertEqual(children?.first?["studentId"] as? String, "st1")
        let note = try object(NoteAdd(children: [FamilyChildRef(schoolId: "s1", studentId: "st1")], category: "allergy", text: "حساسية", share: true))
        XCTAssertEqual(note["op"] as? String, "note_add")
        XCTAssertEqual(note["share"] as? Bool, true)
        XCTAssertEqual(try object(FamilyRemove(op: "note_remove", id: "n1"))["op"] as? String, "note_remove")
        XCTAssertEqual(FamilyKinds.relations.count, 10)
        XCTAssertEqual(FamilyKinds.categories.count, 8)
        XCTAssertEqual(FamilyKinds.food, ["allergy", "diet"])
    }

    func testComplaintsDecodeAndRepliesAreShapedLikeTheWebsite() throws {
        let list = try decode(ComplaintList.self, #"""
        {"limits":{"openPerChild":5},"unread":1,"complaints":[{"id":"t1","kind":"hit","status":"answered","details":"ضربه زميله","eventDay":"2026-12-14","place":"الساحة","people":"",
         "messages":1,"createdAt":"2026-12-14T08:00:00.000Z","updatedAt":"2026-12-14T09:00:00.000Z","closedAt":"","closedBy":"","schoolId":"s1","studentId":"st1","unread":true}]}
        """#)
        XCTAssertEqual(list.unread, 1)
        XCTAssertEqual(list.complaints.first?.status, "answered")
        XCTAssertEqual(list.complaints.first?.unread, true)

        let detail = try decode(ComplaintDetail.self, #"""
        {"complaint":{"id":"t1","kind":"hit","status":"answered","details":"ضربه زميله","eventDay":"","place":"","people":"","messages":1,"createdAt":"x","updatedAt":"y","closedAt":"","closedBy":"",
         "schoolId":"s1","studentId":"st1","unread":false},
         "messages":[{"id":"m1","by":"school","name":"الوكيل","text":"تم التحقيق","at":"2026-12-14T09:00:00.000Z"},{"id":"m2","by":"parent","name":"","text":"شكرًا","at":"2026-12-14T10:00:00.000Z"}]}
        """#)
        XCTAssertEqual(detail.messages.map { $0.by }, ["school", "parent"])

        XCTAssertEqual(try object(ComplaintCreate(schoolId: "s1", studentId: "st1", kind: "verbal", details: "قال له كلامًا سيئًا", eventDay: "", place: "", people: ""))["op"] as? String, "create")
        XCTAssertEqual(try object(ComplaintReply(id: "t1", text: "شكرًا"))["op"] as? String, "reply")
        XCTAssertEqual(try object(ComplaintAct(op: "close", id: "t1"))["op"] as? String, "close")
        let made = try decode(ComplaintMade.self, #"{"ok":true,"id":"t9"}"#)
        XCTAssertEqual(made.id, "t9")
    }

    func testComplaintLabelsAndTonesCoverEveryStatus() {
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(ComplaintKinds.all.count, 6)
        for kind in ComplaintKinds.all { XCTAssertFalse(ComplaintKinds.label(kind, english).isEmpty, kind) }
        XCTAssertEqual(ComplaintKinds.status("open", english), "Waiting for the school")
        XCTAssertEqual(ComplaintKinds.status("investigating", english), "Being investigated")
        XCTAssertEqual(ComplaintKinds.status("answered", english), "Answered")
        XCTAssertEqual(ComplaintKinds.status("closed", english), "Closed")
        XCTAssertEqual(ComplaintKinds.tone("closed"), Tone.slate)
        XCTAssertEqual(ComplaintKinds.tone("open"), Tone.amber)
    }
}
