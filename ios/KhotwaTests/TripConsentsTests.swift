import XCTest
import PDFKit
@testable import Khotwa

/// «موافقات الرحلات والأنشطة»: the rules, the parent message and the requests. The expected times, messages and refusals
/// were produced by running the website's own `tripInput`, `formatTripTime` and `tripMessage` (lib/school-work.ts).
@MainActor
final class TripConsentsTests: XCTestCase {
    private static let fixture = #"""
    {"trips":[
       {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","kind":"trip","goal":"","executionStatus":"planning","actualDate":"","results":"","teacherNotes":"","completedAt":"","completedBy":"","activityToken":"secret","title":"رحلة إلى المتحف","destination":"","eventDate":"2026-12-20","meetingTime":"07:30","departureTime":"08:00","returnTime":"13:05","supervisor":"أحمد خالد","details":"يرجى إحضار وجبة خفيفة","status":"open","revision":1,"createdAt":"2026-12-11T05:00:00.000Z","actor":"وكيل"},
       {"id":"9a8b7c6d-1111-4222-8333-444455556666","kind":"activity","goal":"","executionStatus":"planning","title":"نشاط رياضي","destination":"الملعب","eventDate":"2026-12-15","meetingTime":"09:00","departureTime":"","returnTime":"11:00","supervisor":"سعد","details":"","status":"closed","revision":2,"createdAt":"2026-12-12T05:00:00.000Z","actor":"وكيل"}],
     "participants":[
       {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s3","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","phone":"0507654321","response":"declined","source":"whatsapp","notes":"سفر","recordedAt":"x","actor":"وكيل","revision":3,"participation":"pending","participationAt":"","participationBy":""},
       {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s2","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","phone":"","response":"pending","source":"","notes":"","recordedAt":"","actor":"","revision":1},
       {"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c:s1","tripId":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c","studentId":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","response":"approved","source":"paper","notes":"","recordedAt":"x","actor":"وكيل","revision":2},
       {"id":"9a8b7c6d-1111-4222-8333-444455556666:s1","tripId":"9a8b7c6d-1111-4222-8333-444455556666","studentId":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","response":"pending","source":"","notes":"","recordedAt":"","actor":"","revision":1}],
     "tasks":[],"evidence":[]}
    """#
    private let tripID = "3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"

    private func data() throws -> StaffTripData {
        try JSONDecoder().decode(StaffTripData.self, from: Data(TripConsentsTests.fixture.utf8))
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
        guard let value = bytes else { return nil }
        return (try? JSONSerialization.jsonObject(with: value)) as? [String: Any]
    }

    private func stubbedStore() -> TripStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        return TripStore(api: api)
    }

    private func draft() -> TripDraft {
        var value = TripDraft.new(now: DateText.instant(fromISO: "2026-12-11T04:30:00.000Z")!, id: tripID)
        value.title = "  رحلة إلى المتحف  "
        value.eventDate = DateText.date(fromDay: "2026-12-20")!
        value.meetingTime = "07:30"
        value.departureTime = "08:00"
        value.returnTime = "13:05"
        value.supervisor = "أحمد خالد"
        value.details = "يرجى إحضار وجبة خفيفة"
        value.studentIds = ["s1", "s2"]
        return value
    }

    // MARK: Words

    func testTheWordsOfKindsAnswersAndSources() {
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(TripLogic.kindName("trip", ar), "رحلة")
        XCTAssertEqual(TripLogic.kindName("activity", ar), "نشاط")
        XCTAssertEqual(TripLogic.responseName("pending", ar), "بانتظار الرد")
        XCTAssertEqual(TripLogic.responseName("approved", ar), "موافق")
        XCTAssertEqual(TripLogic.responseName("declined", ar), "غير موافق")
        XCTAssertEqual(TripLogic.sourceName("paper", ar), "ورقي")
        XCTAssertEqual(TripLogic.sourceName("whatsapp", ar), "واتساب")
        XCTAssertEqual(TripLogic.sourceName("other", ar), "أخرى")
        let en = TestLanguage.make(.en, for: self)
        XCTAssertEqual(TripLogic.kindName("trip", en), "Trip")
        XCTAssertEqual(TripLogic.responseName("pending", en), "Awaiting response")
        XCTAssertEqual(TripLogic.responseName("approved", en), "Approved")
        XCTAssertEqual(TripLogic.responseName("declined", en), "Declined")
        XCTAssertEqual(TripLogic.sourceName("paper", en), "Paper")
        XCTAssertEqual(TripLogic.studentsMax, 500)
    }

    func testArabicTimesAreWrittenWithArabicIndicDigitsAsOnTheWebsite() {
        let table: [(String, String, String)] = [
            ("00:05", "١٢:٠٥ صباحًا", "12:05 AM"),
            ("07:30", "٧:٣٠ صباحًا", "7:30 AM"),
            ("12:00", "١٢:٠٠ مساءً", "12:00 PM"),
            ("12:45", "١٢:٤٥ مساءً", "12:45 PM"),
            ("13:05", "١:٠٥ مساءً", "1:05 PM"),
            ("23:59", "١١:٥٩ مساءً", "11:59 PM"),
            ("00:00", "١٢:٠٠ صباحًا", "12:00 AM"),
        ]
        for (value, arabic, english) in table {
            XCTAssertEqual(TripLogic.formatTime(value, arabic: true), arabic, value)
            XCTAssertEqual(TripLogic.formatTime(value, arabic: false), english, value)
        }
        XCTAssertEqual(TripLogic.formatTime("", arabic: true), "")
        XCTAssertEqual(TripLogic.formatTime("غير وقت", arabic: true), "غير وقت")
    }

    func testTheScreensKeepTheArabicWordsButWriteLatinDigits() {
        XCTAssertEqual(TripLogic.formatTime("13:05", arabic: true, latinDigits: true), "1:05 مساءً")
        XCTAssertEqual(TripLogic.formatTime("07:30", arabic: true, latinDigits: true), "7:30 صباحًا")
        XCTAssertEqual(TripLogic.formatTime("07:30", arabic: false, latinDigits: true), "7:30 AM")
    }

    // MARK: Rules

    func testTheDateMustBeARealDayBetween2020And2100() {
        XCTAssertTrue(TripLogic.isSchoolDate("2026-12-20"))
        XCTAssertTrue(TripLogic.isSchoolDate("2020-01-01"))
        XCTAssertTrue(TripLogic.isSchoolDate("2100-12-31"))
        XCTAssertTrue(TripLogic.isSchoolDate("2028-02-29"))
        XCTAssertFalse(TripLogic.isSchoolDate("2026-02-30"))
        XCTAssertFalse(TripLogic.isSchoolDate("2027-02-29"))
        XCTAssertFalse(TripLogic.isSchoolDate("2019-12-31"))
        XCTAssertFalse(TripLogic.isSchoolDate("2101-01-01"))
        XCTAssertFalse(TripLogic.isSchoolDate("20261220"))
        XCTAssertFalse(TripLogic.isSchoolDate("2026-12-20T00:00"))
    }

    func testTheTimesMustBeInOrderOnTheSameDay() {
        XCTAssertTrue(TripLogic.timesInOrder(meeting: "07:30", departure: "08:00", returning: "13:05"))
        XCTAssertTrue(TripLogic.timesInOrder(meeting: "07:30", departure: "07:30", returning: "13:05"), "leaving at the meeting time is allowed")
        XCTAssertTrue(TripLogic.timesInOrder(meeting: "07:30", departure: "", returning: "13:05"), "the server allows no departure time")
        XCTAssertFalse(TripLogic.timesInOrder(meeting: "07:30", departure: "08:00", returning: "07:30"), "back at the meeting time is refused")
        XCTAssertFalse(TripLogic.timesInOrder(meeting: "07:30", departure: "07:00", returning: "13:05"))
        XCTAssertFalse(TripLogic.timesInOrder(meeting: "07:30", departure: "13:05", returning: "13:05"), "leaving when he is back is refused")
        XCTAssertEqual(TripLogic.orderProblem, "راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه")
    }

    func testWhatIsMissingIsSaidInTheWebsitesOrder() {
        let lang = TestLanguage.make(.ar, for: self)
        var value = draft()
        XCTAssertNil(value.problem(lang))
        value.title = " ر "
        XCTAssertEqual(value.problem(lang), "أدخل عنوان الرحلة أو النشاط")
        value.title = "رحلة"
        value.meetingTime = ""
        XCTAssertEqual(value.problem(lang), "حدد موعد التجمع")
        value.meetingTime = "07:30"
        value.departureTime = ""
        XCTAssertEqual(value.problem(lang), "حدد موعد الانطلاق")
        value.departureTime = "07:00"
        XCTAssertEqual(value.problem(lang), "راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه")
        value.departureTime = "08:00"
        value.supervisor = "س"
        XCTAssertEqual(value.problem(lang), "أدخل اسم المشرف المسؤول")
        value.supervisor = "سعد"
        value.studentIds = []
        XCTAssertEqual(value.problem(lang), "اختر الطلاب أولًا")
        let en = TestLanguage.make(.en, for: self)
        XCTAssertEqual(value.problem(en), "Select students first")
    }

    func testTheRequestIsWhatTheWebsiteSends() throws {
        let value = draft()
        let data = try JSONEncoder().encode(value.payload)
        let sent = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? NSDictionary)
        let expected: NSDictionary = [
            "id": tripID,
            "kind": "trip",
            "goal": "",
            "title": "رحلة إلى المتحف",
            "destination": "",
            "eventDate": "2026-12-20",
            "meetingTime": "07:30",
            "departureTime": "08:00",
            "returnTime": "13:05",
            "supervisor": "أحمد خالد",
            "details": "يرجى إحضار وجبة خفيفة",
            "studentIds": ["s1", "s2"],
        ]
        XCTAssertEqual(sent, expected)
    }

    func testAnotherTripStartsEmptyWithANewId() {
        var value = draft()
        value.finish()
        XCTAssertNotEqual(value.id, tripID)
        XCTAssertEqual(value.title, "")
        XCTAssertEqual(value.studentIds, [])
        XCTAssertEqual(value.meetingTime, "")
        XCTAssertEqual(value.kind, "trip")
    }

    // MARK: The parent message

    func testTheParentMessageIsTheWebsitesText() throws {
        let trip = try XCTUnwrap(try data().trips.first)
        let expected = [
            "السلام عليكم ورحمة الله وبركاته",
            "ولي أمر الطالب: سارة أحمد",
            "مدرسة النور",
            "نرجو موافقتكم على مشاركة ابنكم في: رحلة إلى المتحف",
            "الوجهة: ",
            "التاريخ: 2026-12-20",
            "التجمع: ٧:٣٠ صباحًا",
            "الانطلاق: ٨:٠٠ صباحًا",
            "العودة: ١:٠٥ مساءً",
            "المشرف: أحمد خالد",
            "يرجى إحضار وجبة خفيفة",
            "يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.",
            "تُسجّل المدرسة الاستجابة بعد استلامها.",
        ].joined(separator: "\n")
        XCTAssertEqual(TripLogic.message(trip: trip, studentName: "سارة أحمد", school: "مدرسة النور"), expected)
    }

    func testTheMessageLeavesOutTheDepartureAndNotesWhenThereAreNone() throws {
        let trip = try XCTUnwrap(try data().trips.last)
        let text = TripLogic.message(trip: trip, studentName: "منى", school: "مدرسة")
        let expected = [
            "السلام عليكم ورحمة الله وبركاته",
            "ولي أمر الطالب: منى",
            "مدرسة",
            "نرجو موافقتكم على مشاركة ابنكم في: نشاط رياضي",
            "الوجهة: الملعب",
            "التاريخ: 2026-12-15",
            "التجمع: ٩:٠٠ صباحًا",
            "العودة: ١١:٠٠ صباحًا",
            "المشرف: سعد",
            "يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.",
            "تُسجّل المدرسة الاستجابة بعد استلامها.",
        ].joined(separator: "\n")
        XCTAssertEqual(text, expected)
        XCTAssertFalse(text.contains("الانطلاق"))
    }

    // MARK: Lists

    func testTheDataDecodesAndIgnoresWhatTheAppDoesNotRead() throws {
        let value = try data()
        XCTAssertEqual(value.trips.count, 2)
        XCTAssertEqual(value.participants.count, 4)
        XCTAssertEqual(value.trips[0].title, "رحلة إلى المتحف")
        XCTAssertEqual(value.trips[1].departureTime, "")
        XCTAssertEqual(value.participants[0].revision, 3)
    }

    func testTripsAreNewestSavedFirst() throws {
        let trips = TripLogic.newestFirst(try data().trips)
        XCTAssertEqual(trips.map { $0.title }, ["نشاط رياضي", "رحلة إلى المتحف"])
    }

    func testStudentsAreListedByGradeThenClassThenNameForTheirOwnTrip() throws {
        let rows = TripLogic.participants(try data().participants, of: tripID)
        XCTAssertEqual(rows.map { $0.studentId }, ["s1", "s2", "s3"])
    }

    func testAnAnswerThatIsNotApprovedOrDeclinedCountsAsWaiting() throws {
        let rows = TripLogic.participants(try data().participants, of: tripID)
        XCTAssertEqual(TripLogic.counts(rows), TripLogic.Counts(approved: 1, declined: 1, pending: 1))
        XCTAssertEqual(TripLogic.counts(rows).total, 3)
        XCTAssertEqual(TripLogic.counts([]), TripLogic.Counts(approved: 0, declined: 0, pending: 0))
    }

    func testAnswersCanBeRecordedOnlyWhileTheTripIsOpenAndPlanned() throws {
        let trips = try data().trips
        XCTAssertTrue(TripLogic.acceptsAnswers(trips[0]))
        XCTAssertFalse(TripLogic.acceptsAnswers(trips[1]), "a closed trip takes no more answers")
    }

    // MARK: The answer being written

    func testAnAnswerOtherThanWaitingNeedsItsSource() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let row = try XCTUnwrap(try data().participants.first(where: { $0.studentId == "s2" && $0.tripId == tripID }))
        var reply = TripReplyDraft(row)
        XCTAssertEqual(reply.response, "pending")
        XCTAssertNil(reply.problem(lang))
        reply.response = "approved"
        XCTAssertEqual(reply.problem(lang), "حدد مصدر الاستجابة")
        reply.source = "paper"
        XCTAssertNil(reply.problem(lang))
    }

    func testTheAnswerCarriesTheRevisionOfTheStudentsRow() throws {
        let row = try XCTUnwrap(try data().participants.first(where: { $0.studentId == "s1" && $0.tripId == tripID }))
        var reply = TripReplyDraft(row)
        XCTAssertEqual(reply.response, "approved")
        XCTAssertEqual(reply.source, "paper")
        reply.notes = "  وصل الرد ورقيًا  "
        XCTAssertEqual(reply.payload(for: row), TripReplyPayload(id: row.id, revision: 2, response: "approved", source: "paper", notes: "وصل الرد ورقيًا"))
        reply.response = "pending"
        reply.source = "whatsapp"
        XCTAssertEqual(reply.payload(for: row).source, "", "a waiting answer has no source, as on the server")
    }

    // MARK: Requests

    func testLoadingReadsTheSchoolWorkAddress() async {
        let store = stubbedStore()
        let json = TripConsentsTests.fixture
        StubProtocol.handler = { _ in (200, json) }
        await store.load()
        XCTAssertEqual(store.data?.trips.count, 2)
        XCTAssertEqual(StubProtocol.seen.first?.url?.path, "/api/school-work")
        XCTAssertEqual(store.participants(of: tripID).count, 3)
        XCTAssertEqual(store.trip(tripID)?.supervisor, "أحمد خالد")
    }

    func testSavingATripSendsTripCreateAndReloads() async throws {
        let store = stubbedStore()
        let json = TripConsentsTests.fixture
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true,"id":"3f2b8c1e-6a4d-4e8b-9c3a-2d1e5f7a9b0c"}"#) }
            return (200, json)
        }
        let id = await store.create(draft())
        XCTAssertEqual(id, tripID)
        let posts = StubProtocol.seen.filter { $0.httpMethod == "POST" }
        XCTAssertEqual(posts.count, 1)
        XCTAssertEqual(posts.first?.url?.path, "/api/school-work")
        let sent = body(of: try XCTUnwrap(posts.first))
        XCTAssertEqual(sent?["op"] as? String, "trip-create")
        let payload = sent?["data"] as? [String: Any]
        XCTAssertEqual(payload?["id"] as? String, tripID)
        XCTAssertEqual(payload?["studentIds"] as? [String], ["s1", "s2"])
        XCTAssertEqual(store.data?.trips.count, 2, "the list was reloaded")
        XCTAssertFalse(store.saving)
    }

    func testARefusedTripShowsTheReasonAndRetriesWithTheSameId() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (400, #"{"error":"اختر طلابًا نشطين من القائمة"}"#) }
        let value = draft()
        let first = await store.create(value)
        XCTAssertNil(first)
        XCTAssertEqual(store.actionError, "اختر طلابًا نشطين من القائمة")
        _ = await store.create(value)
        let ids = StubProtocol.seen.compactMap { body(of: $0) }.compactMap { ($0["data"] as? [String: Any])?["id"] as? String }
        XCTAssertEqual(ids, [tripID, tripID], "a retry is the same trip, so the server makes no second one")
    }

    func testRecordingAnAnswerSendsTripResponseWithTheRevisionAndReloads() async throws {
        let store = stubbedStore()
        let json = TripConsentsTests.fixture
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (200, #"{"ok":true}"#) }
            return (200, json)
        }
        await store.load()
        let row = try XCTUnwrap(store.participants(of: tripID).first(where: { $0.studentId == "s2" }))
        var reply = TripReplyDraft(row)
        reply.response = "declined"
        reply.source = "whatsapp"
        reply.notes = "سفر"
        let saved = await store.record(row, reply)
        XCTAssertTrue(saved)
        let post = try XCTUnwrap(StubProtocol.seen.first(where: { $0.httpMethod == "POST" }))
        let sent = body(of: post)
        XCTAssertEqual(post.url?.path, "/api/school-work")
        XCTAssertEqual(sent?["op"] as? String, "trip-response")
        let data = sent?["data"] as? [String: Any]
        XCTAssertEqual(data?["id"] as? String, tripID + ":s2")
        XCTAssertEqual(data?["revision"] as? Int, 1)
        XCTAssertEqual(data?["response"] as? String, "declined")
        XCTAssertEqual(data?["source"] as? String, "whatsapp")
    }

    func testAStaleAnswerIsRefusedAndTheListIsReloaded() async throws {
        let store = stubbedStore()
        let json = TripConsentsTests.fixture
        StubProtocol.handler = { request in
            if request.httpMethod == "POST" { return (409, #"{"error":"تغير السجل لدى مستخدم آخر. حدّث البيانات وأعد المحاولة."}"#) }
            return (200, json)
        }
        await store.load()
        let row = try XCTUnwrap(store.participants(of: tripID).first)
        var reply = TripReplyDraft(row)
        reply.response = "approved"
        reply.source = "paper"
        let saved = await store.record(row, reply)
        XCTAssertFalse(saved)
        XCTAssertEqual(store.actionError, "تغير السجل لدى مستخدم آخر. حدّث البيانات وأعد المحاولة.")
        XCTAssertEqual(StubProtocol.seen.filter { $0.httpMethod == "GET" }.count, 2, "the list was loaded again so the screen shows what is saved")
    }

    // MARK: The printable forms

    func testTheFormsAreOneA4PagePerStudent() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let trip = try XCTUnwrap(try data().trips.first)
        let rows = TripLogic.participants(try data().participants, of: tripID)
        let url = try XCTUnwrap(TripConsentPDF.make(trip: trip, rows: rows, school: "مدرسة النور", principal: "", lang))
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(url.lastPathComponent, "consents-2026-12-20-3f2b8c1e.pdf")
        let document = try XCTUnwrap(PDFDocument(url: url))
        XCTAssertEqual(document.pageCount, 3)
        let size = try XCTUnwrap(document.page(at: 0)).bounds(for: .mediaBox).size
        XCTAssertEqual(size.width, 595.2, accuracy: 1)
        XCTAssertEqual(size.height, 841.8, accuracy: 1)
    }

    func testNoFormsAreWrittenForNobody() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let trip = try XCTUnwrap(try data().trips.first)
        XCTAssertNil(TripConsentPDF.make(trip: trip, rows: [], school: "مدرسة", principal: "", lang))
    }

    func testTheFormListsWhatTheWebsiteListsAndLeavesOutWhatIsEmpty() throws {
        let lang = TestLanguage.make(.ar, for: self)
        let data = try data()
        let row = try XCTUnwrap(data.participants.first(where: { $0.studentId == "s1" && $0.tripId == tripID }))
        let facts = TripConsentPDF.facts(trip: data.trips[0], row: row, arabic: true, lang)
        XCTAssertEqual(facts.map { $0.0 }, ["اسم الطالب", "الصف / الفصل", "التاريخ", "موعد التجمع", "موعد الانطلاق", "موعد العودة", "المشرف المسؤول"])
        XCTAssertEqual(facts[1].1, "الأول / أ")
        XCTAssertEqual(facts[3].1, "٧:٣٠ صباحًا")
        let activity = TripConsentPDF.facts(trip: data.trips[1], row: row, arabic: true, lang)
        XCTAssertEqual(activity.map { $0.0 }, ["اسم الطالب", "الصف / الفصل", "الوجهة", "التاريخ", "موعد التجمع", "موعد العودة", "المشرف المسؤول"])
    }
}
