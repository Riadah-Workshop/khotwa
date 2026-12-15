import XCTest
@testable import Khotwa

/// Parents' messages: what is read, what is sent, and the reply the website suggests.
@MainActor
final class ParentMessagesTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func json<T: Encodable>(_ value: T) throws -> [String: Any] {
        (try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any]) ?? [:]
    }

    private func message(_ id: String = "m1", kind: String = "استفسار", teacher: String? = nil, phone: String? = "0501234567", status: String = "new") -> ParentMessage {
        ParentMessage(id: id, studentName: "سالم أحمد", teacherName: teacher, senderRole: "الأب", phone: phone, grade: "الثالث", kind: kind, details: "أرجو التواصل", status: status, notes: "", createdAt: "2026-12-14T07:00:00.000Z", updatedAt: "2026-12-14T07:00:00.000Z", actor: "", revision: 2, attachmentKey: nil, replyCount: 0, lastReplyAt: nil)
    }

    func testTheListDecodesWithTheInboxsRows() throws {
        let list = try decode(ParentMessageList.self, #"""
        {"messages":[{"id":"m1","studentName":"سالم","teacherName":null,"senderRole":"الأب","phone":"0501234567","grade":"الثالث","kind":"شكر لمعلم","details":"شكرًا","status":"new","notes":"","createdAt":"2026-12-14T07:00:00.000Z","updatedAt":"2026-12-14T07:00:00.000Z","actor":"","revision":1,"attachmentKey":"k","replyCount":1,"lastReplyAt":"2026-12-15T07:00:00.000Z"}],
         "counts":{"new":3,"processing":1,"done":9},"formUrl":"https://example.com/contact","truncated":false}
        """#)
        XCTAssertEqual(list.messages.count, 1)
        XCTAssertTrue(list.messages[0].hasAttachment)
        XCTAssertEqual(list.counts?["new"], 3)
        let events = try decode(ParentMessageEvents.self, #"{"events":[{"id":"e1","kind":"reply","replyText":"شكرًا","phone":"0501234567","status":"new","notes":"","at":"2026-12-15T07:00:00.000Z","actor":"الوكيل"}]}"#)
        XCTAssertEqual(events.events[0].replyText, "شكرًا")
    }

    func testTheUpdateAndTheReplyAreTheWebsitesOperations() throws {
        let update = try json(ParentMessageUpdate(id: "m1", revision: 2, status: "done", notes: "تم الاتصال"))
        XCTAssertEqual(update["op"] as? String, "update")
        XCTAssertEqual(update["revision"] as? Int, 2)
        XCTAssertEqual(update["status"] as? String, "done")
        let reply = try json(ParentMessageReply(id: "m1", replyId: "r1", stage: "opened", text: "نص"))
        XCTAssertEqual(reply["op"] as? String, "reply")
        XCTAssertEqual(reply["replyId"] as? String, "r1")
        XCTAssertEqual(reply["stage"] as? String, "opened")
    }

    func testOnlyASaudiMobileCanBeAnsweredOnWhatsApp() {
        XCTAssertTrue(MessageRules.validPhone("0501234567"))
        XCTAssertFalse(MessageRules.validPhone("501234567"))
        XCTAssertFalse(MessageRules.validPhone("0601234567"))
        XCTAssertFalse(MessageRules.validPhone("05012345678"))
        XCTAssertFalse(MessageRules.validPhone("05012a4567"))
        XCTAssertFalse(MessageRules.validPhone(nil))
        XCTAssertEqual(MessageRules.whatsappNumber("0501234567"), "966501234567")
        XCTAssertNil(MessageRules.whatsappNumber("12345"))
    }

    func testThePlaceholdersAreFilledAsOnTheWebsite() {
        let text = MessageRules.render("{{اسم الطالب}}|{{الصف}}|{{اسم المعلم}}|{{المدرسة}}|{{الوكيل}}", message: message(teacher: "أ. خالد"), school: "مدرستي", deputy: "فهد")
        XCTAssertEqual(text, "سالم أحمد|الثالث|أ. خالد|مدرستي|فهد")
        let bare = MessageRules.render("{{اسم المعلم}}|{{المدرسة}}|{{الوكيل}}", message: message(), school: "", deputy: "")
        XCTAssertEqual(bare, "المعلم|" + AttendanceLogic.fallbackSchool + "|________________")
    }

    func testThanksGetTheThanksReplyAndTheRestTheReceivedOne() {
        XCTAssertEqual(MessageRules.defaultPreset(for: MessageRules.thanksKind).id, "thanks")
        XCTAssertEqual(MessageRules.defaultPreset(for: MessageRules.traceKind).id, "thanks")
        XCTAssertEqual(MessageRules.defaultPreset(for: "شكوى").id, "received")
        XCTAssertEqual(MessageRules.presets.count, 4)
        for preset in MessageRules.presets { XCTAssertTrue(preset.body.contains("{{اسم الطالب}}"), preset.id) }
    }

    func testTheSearchLooksEverywhere() {
        let rows = [message("1"), message("2", kind: "شكر لمعلم", teacher: "أ. خالد"), message("3", phone: "0559999999")]
        XCTAssertEqual(MessageRules.filter(rows, query: "").count, 3)
        XCTAssertEqual(MessageRules.filter(rows, query: "خالد").map { $0.id }, ["2"])
        XCTAssertEqual(MessageRules.filter(rows, query: "0559").map { $0.id }, ["3"])
        XCTAssertEqual(MessageRules.filter(rows, query: " شكر ").map { $0.id }, ["2"])
    }

    func testAReplyNeedsTextAndHasALimit() {
        XCTAssertNil(MessageRules.replyProblem("شكرًا لكم", arabic: true))
        XCTAssertNotNil(MessageRules.replyProblem("  ", arabic: true))
        XCTAssertNotNil(MessageRules.replyProblem(String(repeating: "ا", count: 3001), arabic: false))
    }

    func testEveryStatusHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for status in MessageRules.statuses { XCTAssertNotEqual(MessageRules.statusName(status, arabic), MessageRules.statusName(status, english), status) }
    }

    func testTheStoreRefusesAReplyItCannotSend() async {
        let store = ParentMessagesStore()
        let noPhone = await store.record(message(phone: nil), replyId: "r", stage: "opened", text: "نص")
        XCTAssertFalse(noPhone)
        let empty = await store.record(message(), replyId: "r", stage: "opened", text: "  ")
        XCTAssertFalse(empty)
        let badStatus = await store.update(message(), status: "archived", notes: "")
        XCTAssertFalse(badStatus)
        XCTAssertFalse(store.saving)
        XCTAssertNil(store.actionError)
    }
}
