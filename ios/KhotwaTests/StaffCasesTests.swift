import XCTest
@testable import Khotwa

@MainActor
final class StaffCasesTests: XCTestCase {
    private let lang = LanguageStore()

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func loadedStore() throws -> StaffStore {
        let store = StaffStore()
        store.data = try decode(StaffData.self, Fixtures.staffCases)
        return store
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

    // MARK: Data

    func testCasesContactsAndSettingsDecode() throws {
        let data = try decode(StaffData.self, Fixtures.staffCases)
        XCTAssertEqual(data.cases.count, 3)
        XCTAssertEqual(data.cases[0].revision, 1)
        XCTAssertEqual(data.cases[1].outcome, "تمت المعالجة")
        XCTAssertEqual(data.contacts?.count, 3)
        XCTAssertEqual(data.followups?.first?.status, "done")
        XCTAssertEqual(data.settings?["schoolStartTime"], "07:30")
    }

    func testTheOlderStaffDataStillDecodes() throws {
        let data = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertNil(data.contacts?.first)
        XCTAssertEqual(data.cases[0].type, "التأخر الصباحي")
    }

    func testStoreOrdersCasesAndKnowsWhoWasNotified() throws {
        let store = try loadedStore()
        // The deleted case is never listed; the newest comes first.
        XCTAssertEqual(store.allCases.map { $0.id }, ["c2", "c1"])
        XCTAssertEqual(store.followUpCount, 1)
        // Opening WhatsApp alone is not «notified»; a confirmed send is.
        XCTAssertTrue(store.isNotified("c2"))
        XCTAssertFalse(store.isNotified("c1"))
        XCTAssertEqual(store.contactsByCase["c2"]?.first?.status, "sent")
        XCTAssertEqual(store.schoolName, "مدرسة النور")
        XCTAssertEqual(store.schoolStart, "07:30")
        XCTAssertEqual(store.student("s2")?.name, "منى خالد")
    }

    func testSchoolStartFallsBackToTheWebsiteDefault() throws {
        let store = StaffStore()
        store.data = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertEqual(store.schoolStart, "07:15")
    }

    // MARK: The nine kinds

    func testThereAreNineKindsAndEachKnowsItsFields() {
        XCTAssertEqual(CaseKinds.types.count, 9)
        XCTAssertEqual(CaseKinds.typesEnglish.count, 9)
        XCTAssertEqual(CaseKinds.fields(for: CaseKinds.morningLate).map { $0.key }, ["reason", "arrivalTime", "schoolStartTime", "customReason"])
        XCTAssertTrue(CaseKinds.fields(for: "الملاحظات").isEmpty)
        XCTAssertTrue(CaseKinds.fields(for: "السلوك الإيجابي").isEmpty)
        XCTAssertEqual(CaseKinds.fields(for: CaseKinds.incident).count, 9)
    }

    func testMorningLateNeedsAReasonAndArrivalTime() {
        var values: CaseValues = ["arrivalTime": "07:20"]
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.morningLate, values, lang))
        values["reason"] = "أخرى"
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.morningLate, values, lang), "«other» needs its explanation")
        values["customReason"] = "تعطل السيارة"
        XCTAssertNil(CaseKinds.problem(CaseKinds.morningLate, values, lang))
        values["reason"] = "ازدحام الطريق"
        values["customReason"] = ""
        XCTAssertNil(CaseKinds.problem(CaseKinds.morningLate, values, lang))
        values["arrivalTime"] = "7:20"
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.morningLate, values, lang), "a time is HH:MM")
    }

    func testEarlyLeaveNeedsWhoCollectsAndTheirRelation() {
        var values: CaseValues = ["reason": "مريض", "exitTime": "10:00", "recipientName": "أحمد"]
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.earlyLeave, values, lang))
        values["relationship"] = "أخرى"
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.earlyLeave, values, lang))
        values["customRelationship"] = "جار"
        XCTAssertNil(CaseKinds.problem(CaseKinds.earlyLeave, values, lang))
    }

    func testIncidentNeedsKindAndPlaceOnly() {
        var values: CaseValues = ["incidentKind": "سقوط"]
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.incident, values, lang))
        values["incidentLocation"] = "الساحة"
        XCTAssertNil(CaseKinds.problem(CaseKinds.incident, values, lang))
        // The time of a contact that did not happen is not kept.
        values["parentContact"] = "تعذر التواصل"
        values["parentContactTime"] = "09:10"
        XCTAssertNil(CaseKinds.cleaned(CaseKinds.incident, values)["parentContactTime"])
        values["parentContact"] = "تم التواصل"
        XCTAssertEqual(CaseKinds.cleaned(CaseKinds.incident, values)["parentContactTime"], "09:10")
    }

    func testLessonLateEntryCannotBeBeforeTheLateTime() {
        let values: CaseValues = ["lesson": "الثالثة", "reason": "دورة المياه", "teacherName": "علي", "lateTime": "09:30", "entryTime": "09:10"]
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.lessonLate, values, lang))
        var fixed = values
        fixed["entryTime"] = "09:35"
        XCTAssertNil(CaseKinds.problem(CaseKinds.lessonLate, fixed, lang))
    }

    func testBehaviourAndVisitRules() {
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.violation, ["violation": "أخرى", "actionChoice": "تنبيه شفهي"], lang))
        XCTAssertNil(CaseKinds.problem(CaseKinds.violation, ["violation": "الغش في مهمة أو اختبار", "actionChoice": "تنبيه شفهي"], lang))
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.visit, ["visitorName": "أحمد", "visitReason": "استفسار", "meetingWith": "الوكيل"], lang))
        XCTAssertNil(CaseKinds.problem(CaseKinds.visit, ["visitorName": "أحمد", "visitReason": "استفسار", "meetingWith": "الوكيل", "visitTime": "08:00"], lang))
    }

    func testAChoiceOutsideTheListIsRefused() {
        XCTAssertNotNil(CaseKinds.problem(CaseKinds.morningLate, ["reason": "سبب غير معروف", "arrivalTime": "07:20"], lang))
    }

    func testSavedExtraReadsBackAsText() {
        let values = CaseKinds.values(fromJSON: "{\"reason\":\"ازدحام الطريق\",\"durationMinutes\":5,\"studentName\":\"سارة\"}")
        XCTAssertEqual(values["reason"], "ازدحام الطريق")
        XCTAssertEqual(values["durationMinutes"], "5")
        XCTAssertTrue(CaseKinds.values(fromJSON: "not json").isEmpty)
        XCTAssertTrue(CaseKinds.values(fromJSON: nil).isEmpty)
    }

    func testRowsShowTheOtherReasonInPlaceOfTheWordOther() {
        let values: CaseValues = ["reason": "أخرى", "customReason": "تعطل السيارة", "arrivalTime": "07:20", "schoolStartTime": "07:15", "durationMinutes": "5"]
        let rows = CaseKinds.rows(CaseKinds.morningLate, values, english: false)
        XCTAssertEqual(rows.first?.1, "تعطل السيارة")
        XCTAssertEqual(rows.last?.0, "مدة التأخر بالدقائق")
        XCTAssertEqual(CaseKinds.summary(CaseKinds.morningLate, values), "سبب التأخر: تعطل السيارة • وقت الوصول: 07:20 • بداية الحصة الأولى: 07:15 • مدة التأخر بالدقائق: 5")
        let english = CaseKinds.rows(CaseKinds.earlyLeave, ["reason": "مريض", "exitTime": "10:00", "recipientName": "أحمد", "relationship": "الأب"], english: true)
        XCTAssertEqual(english.first?.1, "Sick")
        XCTAssertEqual(english.last?.1, "Father")
    }

    // MARK: The draft

    func testANewCaseStartsAsTheWebsiteStartsIt() {
        let now = DateText.instant(fromISO: "2026-12-10T04:20:00.000Z") ?? Date()
        let late = CaseDraft.new(studentID: "s1", schoolStart: "07:30", now: now)
        XCTAssertEqual(late.type, CaseKinds.morningLate)
        XCTAssertEqual(late.action, "تسجيل التأخر والسماح للطالب بالدخول إلى الفصل")
        XCTAssertEqual(late.extra["arrivalTime"], "07:20")
        XCTAssertEqual(late.extra["schoolStartTime"], "07:30")

        let incident = CaseDraft.new(type: CaseKinds.incident, now: now)
        XCTAssertEqual(incident.followStatus, "open")
        XCTAssertEqual(incident.action, "")

        let visit = CaseDraft.new(studentID: "s1", type: CaseKinds.visit, guardian: "أحمد", now: now)
        XCTAssertEqual(visit.extra["visitorName"], "أحمد")
        XCTAssertEqual(visit.extra["visitTime"], "07:20")

        let leave = CaseDraft.new(type: CaseKinds.earlyLeave, now: now)
        XCTAssertEqual(leave.action, "اعتماد الاستئذان وتسليم الطالب للمستلم المذكور")
    }

    func testChangingTheKindDropsTheOldAnswers() {
        var draft = CaseDraft.new(studentID: "s1")
        draft.answer("reason", "ازدحام الطريق")
        draft.details = "كتبت شيئًا"
        draft.start(type: "الملاحظات")
        XCTAssertTrue(draft.extra.isEmpty)
        XCTAssertEqual(draft.details, "")
        XCTAssertEqual(draft.action, "")
    }

    func testBehaviourActionChoiceBecomesTheAction() {
        var draft = CaseDraft.new(studentID: "s1", type: CaseKinds.violation)
        draft.answer("violation", "الغش في مهمة أو اختبار")
        draft.answer("actionChoice", "توجيه وإرشاد")
        XCTAssertEqual(draft.actionText, "توجيه وإرشاد")
        draft.details = "تفاصيل المخالفة"
        XCTAssertNil(draft.problem(lang))
        draft.answer("actionChoice", "أخرى")
        XCTAssertEqual(draft.actionText, "")
        XCTAssertEqual(draft.problem(lang), lang.t("اكتب الإجراء المتخذ", "Write the action taken"))
        draft.action = "استدعاء ولي الأمر"
        XCTAssertEqual(draft.actionText, "استدعاء ولي الأمر")
        XCTAssertNil(draft.problem(lang))
    }

    func testTheFormAsksForWhatIsMissing() {
        var draft = CaseDraft.new(type: "الملاحظات")
        XCTAssertNotNil(draft.problem(lang), "no student yet")
        draft.studentId = "s1"
        XCTAssertNotNil(draft.problem(lang), "details are missing")
        draft.details = "ملاحظة"
        XCTAssertNotNil(draft.problem(lang), "the action is missing")
        draft.action = "توجيه"
        XCTAssertNil(draft.problem(lang))
        draft.occurredAt = Date().addingTimeInterval(3600)
        XCTAssertNotNil(draft.problem(lang), "a case cannot be dated in the future")
    }

    func testKindsWithoutAFreeTextBoxWriteTheirOwnDetails() {
        var draft = CaseDraft.new(studentID: "s1", schoolStart: "07:15")
        draft.answer("reason", "ازدحام الطريق")
        draft.answer("arrivalTime", "07:20")
        XCTAssertNil(draft.problem(lang))
        XCTAssertEqual(draft.detailsText, "سبب التأخر: ازدحام الطريق • وقت الوصول: 07:20 • بداية الحصة الأولى: 07:15")
    }

    func testPayloadMatchesWhatTheServerReads() throws {
        var draft = CaseDraft.new(studentID: "s1", schoolStart: "07:15", now: DateText.instant(fromISO: "2026-12-10T04:20:00.000Z") ?? Date())
        draft.answer("reason", "ازدحام الطريق")
        draft.occurredAt = DateText.instant(fromISO: "2026-12-10T04:20:00.000Z") ?? Date()
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(draft.payload)) as? [String: Any]
        XCTAssertEqual(json?["studentId"] as? String, "s1")
        XCTAssertEqual(json?["occurredAt"] as? String, "2026-12-10T04:20:00.000Z")
        XCTAssertEqual(json?["followStatus"] as? String, "none")
        XCTAssertNil(json?["id"], "a new case has no id")
        XCTAssertNil(json?["revision"])
        let extra = json?["extra"] as? [String: String]
        XCTAssertEqual(extra?["reason"], "ازدحام الطريق")
        XCTAssertNil(extra?["customReason"])
    }

    func testEditingKeepsTheIdAndTheRevisionItWasLoadedWith() throws {
        let data = try decode(StaffData.self, Fixtures.staffCases)
        let draft = CaseDraft.editing(data.cases[1])
        XCTAssertTrue(draft.isEditing)
        XCTAssertEqual(draft.revision, 3)
        XCTAssertEqual(draft.followStatus, "done")
        XCTAssertEqual(draft.details, "ملاحظة على الدفتر")
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(draft.payload)) as? [String: Any]
        XCTAssertEqual(json?["id"] as? String, "c2")
        XCTAssertEqual(json?["revision"] as? Int, 3)
        // The server's own fields (the student's name) are not sent back.
        let late = CaseDraft.editing(data.cases[0])
        XCTAssertEqual(late.extra["reason"], "ازدحام الطريق")
        XCTAssertNil(late.payload.extra["studentName"])
    }

    // MARK: The parent notice

    func testWhatsappNumbersFollowTheWebsiteRule() {
        XCTAssertEqual(StaffFigures.whatsappNumber("0501234567"), "966501234567")
        XCTAssertEqual(StaffFigures.whatsappNumber("050 123 4567"), "966501234567")
        XCTAssertEqual(StaffFigures.whatsappNumber("501234567"), "966501234567")
        XCTAssertEqual(StaffFigures.whatsappNumber("00966501234567"), "966501234567")
        XCTAssertEqual(StaffFigures.whatsappNumber("+966501234567"), "966501234567")
        XCTAssertNil(StaffFigures.whatsappNumber("123"))
        XCTAssertNil(StaffFigures.whatsappNumber(""))
        XCTAssertNil(StaffFigures.whatsappNumber(nil))
    }

    func testTheMessageAndTheLink() throws {
        let store = try loadedStore()
        let saved = try XCTUnwrap(store.savedCase("c1"))
        let student = try XCTUnwrap(store.student("s1"))
        let text = CaseMessage.text(saved, student: student, school: store.schoolName)
        XCTAssertTrue(text.hasPrefix("ولي أمر الطالب سارة أحمد، السلام عليكم.\nمدرسة النور\nنوع الحالة: التأخر الصباحي\n"))
        XCTAssertTrue(text.contains("الإجراء: تسجيل التأخر والسماح للطالب بالدخول إلى الفصل"))
        XCTAssertTrue(text.hasSuffix("مع تحيات شؤون الطلاب."))
        let url = try XCTUnwrap(CaseMessage.whatsappURL(number: "966501234567", text: "a b\nج&"))
        XCTAssertEqual(url.absoluteString, "https://wa.me/966501234567?text=a%20b%0A%D8%AC%26")
    }

    // MARK: Saving

    func testSavingANewCaseSendsTheCaseOpAndReloads() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"id":"c9"}"#) }
            return (200, Fixtures.staffCases)
        }
        var draft = CaseDraft.new(studentID: "s1", type: "الملاحظات")
        draft.details = "ملاحظة"
        draft.action = "توجيه"
        let id = await store.save(draft)
        XCTAssertEqual(id, "c9")
        let posts = StubProtocol.seen.filter { $0.httpMethod == "POST" }
        XCTAssertEqual(posts.count, 1)
        XCTAssertEqual(posts.first?.url?.path, "/api/data")
        let sent = body(of: try XCTUnwrap(posts.first))
        XCTAssertEqual(sent?["op"] as? String, "case")
        XCTAssertEqual((sent?["data"] as? [String: Any])?["details"] as? String, "ملاحظة")
        XCTAssertEqual(store.allCases.count, 2, "the list was reloaded")
        XCTAssertFalse(store.saving)
    }

    func testAnEditSendsCaseEditWithTheRevision() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"id":"c2"}"#) }
            return (200, Fixtures.staffCases)
        }
        let data = try decode(StaffData.self, Fixtures.staffCases)
        var draft = CaseDraft.editing(data.cases[1])
        draft.details = "ملاحظة معدلة"
        _ = await store.save(draft)
        let sent = body(of: try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" })))
        XCTAssertEqual(sent?["op"] as? String, "case-edit")
        let payload = sent?["data"] as? [String: Any]
        XCTAssertEqual(payload?["id"] as? String, "c2")
        XCTAssertEqual(payload?["revision"] as? Int, 3)
    }

    func testAServerRefusalIsShownAndNothingIsReloaded() async {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (409, #"{"error":"تغيرت الحالة لدى مستخدم آخر. أعد تحميلها قبل التعديل."}"#) }
        let draft = CaseDraft.new(studentID: "s1", type: "الملاحظات")
        let id = await store.save(draft)
        XCTAssertNil(id)
        XCTAssertNotNil(store.actionError)
        XCTAssertEqual(StubProtocol.seen.count, 1)
    }

    func testFollowUpAndContactOps() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, Fixtures.staffCases)
        }
        let closed = await store.follow("c1", status: "done", outcome: "  تم التواصل  ")
        XCTAssertTrue(closed)
        let sentContact = await store.contact("c1", status: "sent", message: "نص")
        XCTAssertTrue(sentContact)
        let posts = StubProtocol.seen.filter { $0.httpMethod == "POST" }.compactMap { body(of: $0) }
        XCTAssertEqual(posts.count, 2)
        XCTAssertEqual(posts[0]["op"] as? String, "follow")
        let follow = posts[0]["data"] as? [String: Any]
        XCTAssertEqual(follow?["outcome"] as? String, "تم التواصل")
        XCTAssertEqual(follow?["status"] as? String, "done")
        XCTAssertEqual(posts[1]["op"] as? String, "contact")
        XCTAssertEqual((posts[1]["data"] as? [String: Any])?["caseId"] as? String, "c1")
    }

    // MARK: Times

    func testTimeHelpersUseRiyadhTime() throws {
        let moment = try XCTUnwrap(DateText.instant(fromISO: "2026-12-10T21:30:00.000Z"))
        XCTAssertEqual(DateText.clock(moment), "00:30")
        XCTAssertEqual(DateText.iso(moment), "2026-12-10T21:30:00.000Z")
        let atClock = try XCTUnwrap(DateText.date(atClock: "07:20", on: moment))
        XCTAssertEqual(DateText.clock(atClock), "07:20")
        XCTAssertNil(DateText.date(atClock: "bad"))
        XCTAssertEqual(DateText.stamp(fromISO: "2026-12-10T21:30:00.000Z", .en), "11 Dec 2026 • 00:30")
    }
}
