import XCTest
import PDFKit
@testable import Khotwa

/// The student report («تقرير الطالب», docs/STUDENT-REPORT.md): the card the routes send, how the app asks for a period, the screen's store, and the PDF.
/// The sample is invented; no real child's data is in these tests.
@MainActor
final class StudentReportTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private static func cardJSON(audience: String = "parent", detail: String? = nil) -> String {
        let rows: String = detail ?? #"{"day":"2026-12-03","hijri":"1448/6/23","status":"late","note":null}"#
        return #"""
        {"version":1,"audience":"\#(audience)","school":"مدرسة تجريبية","student":{"name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"},
         "period":{"kind":"month","from":"2026-12-01","to":"2026-12-20","label":{"ar":"ديسمبر 2026","en":"December 2026"},"fromHijri":"1448/6/21","toHijri":"1448/7/11"},
         "issued":{"day":"2026-12-20","time":"09:07","hijri":"1448/7/11"},
         "stats":{"records":6,"positive":2,"negative":1,"warnings":2,"daysWithRecords":5,"leaves":1,"notes":1},
         "summary":{"level":"watch","text":{"ar":"يحتاج إلى متابعة","en":"Needs a little follow-up"},"reasons":[{"ar":"غاب يومين دون عذر","en":"2 days absent without an excuse"}]},
         "indicators":{"positivePct":66.7,"negativePct":33.3,"attendancePct":80,"lastRecord":{"day":"2026-12-07","hijri":"1448/6/27"},
           "mostFrequent":{"label":{"ar":"سلوك إيجابي","en":"Positive behaviour"},"tone":"good","count":2}},
         "log":[{"key":"positive","label":{"ar":"سلوك إيجابي","en":"Positive behaviour"},"tone":"good","count":2,
           "days":[{"day":"2026-12-02","hijri":"1448/6/22"},{"day":"2026-12-09","hijri":"1448/6/29"}]}],
         "notes":[{"day":"2026-12-07","hijri":"1448/6/27","time":"07:15","tone":"info","label":{"ar":"ملاحظة من المدرسة","en":"A note from the school"},"text":null}],
         "attendance":{"recorded":10,"present":8,"late":1,"absent":1,"excused":0,"leaves":1,
           "groups":[{"status":"late","count":1,"days":[{"day":"2026-12-03","hijri":"1448/6/23"}]}],"detail":[\#(rows)]},
         "previous":{"label":{"ar":"نوفمبر 2026","en":"November 2026"},"attendancePct":90,"positive":1,"negative":0,"attendanceChange":-10},
         "signatures":{"deputy":"وكيل تجريبي","principal":"مدير تجريبي"}}
        """#
    }

    private static let calendarJSON = #"{"year":{"from":"2026-08-01","to":"2027-06-30"},"terms":[{"from":"2026-08-01","to":"2026-12-31"},{"from":"2027-01-01","to":"2027-06-30"}]}"#

    private static func oneAnswer() -> String {
        #"{"card":\#(cardJSON()),"today":"2026-12-20","custom":false,"calendar":\#(calendarJSON)}"#
    }

    private static func manyAnswer(_ count: Int) -> String {
        let cards: String = Array(repeating: cardJSON(audience: "staff"), count: count).joined(separator: ",")
        return #"{"cards":[\#(cards)],"today":"2026-12-20","custom":true,"calendar":\#(calendarJSON)}"#
    }

    private func stubbedStore() -> StudentReportStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = StudentReportStore(api: api)
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
        return store
    }

    private func queryOf(_ request: URLRequest?) -> [String: String] {
        guard let url = request?.url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return [:] }
        var out: [String: String] = [:]
        for item in parts.queryItems ?? [] { out[item.name] = item.value ?? "" }
        return out
    }

    private func words(_ items: [URLQueryItem]) -> [String: String] {
        var out: [String: String] = [:]
        for item in items { out[item.name] = item.value ?? "" }
        return out
    }

    // MARK: The card

    func testTheCardDecodesWithEveryPartTheSiteDraws() throws {
        let card = try decode(StudentReportCard.self, Self.cardJSON())
        XCTAssertEqual(card.version, 1)
        XCTAssertTrue(card.isParentCopy)
        XCTAssertEqual(card.student.name, "سارة أحمد")
        XCTAssertEqual(card.period.fromHijri, "1448/6/21")
        XCTAssertEqual(card.issued.time, "09:07")
        XCTAssertEqual(card.stats.negative, 1)
        XCTAssertEqual(card.summary.level, "watch")
        XCTAssertEqual(card.summary.reasons.count, 1)
        XCTAssertEqual(card.indicators.positivePct, 66.7)
        XCTAssertEqual(card.indicators.attendancePct, 80)
        XCTAssertEqual(card.indicators.lastRecord?.hijri, "1448/6/27")
        XCTAssertEqual(card.indicators.mostFrequent?.tone, .good)
        XCTAssertEqual(card.log.first?.days.count, 2)
        XCTAssertNil(card.notes.first?.text, "a parent's copy has no free text")
        XCTAssertEqual(card.attendance.groups.first?.status, "late")
        XCTAssertNil(card.attendance.detail.first?.note)
        XCTAssertEqual(card.previous?.attendanceChange, -10)
        XCTAssertEqual(card.signatures.principal, "مدير تجريبي")
    }

    func testAMissingShareOrPreviousPeriodIsAllowedAndANewToneReadsAsInformation() throws {
        var json = Self.cardJSON(audience: "staff")
        json = json.replacingOccurrences(of: #""positivePct":66.7"#, with: #""positivePct":null"#)
        json = json.replacingOccurrences(of: #""tone":"good""#, with: #""tone":"something-new""#)
        if let start = json.range(of: #""previous":{"#), let end = json.range(of: #""signatures""#) {
            json.replaceSubrange(start.lowerBound..<end.lowerBound, with: #""previous":null,"#)
        }
        let card = try decode(StudentReportCard.self, json)
        XCTAssertFalse(card.isParentCopy)
        XCTAssertNil(card.indicators.positivePct)
        XCTAssertNil(card.previous)
        XCTAssertEqual(card.indicators.mostFrequent?.tone, .info)
        XCTAssertEqual(card.indicators.mostFrequent?.tone.tone, .blue)
    }

    func testTheAnswersCarryTheCalendarForTheTermPicker() throws {
        let one = try decode(StudentReportAnswer.self, Self.oneAnswer())
        XCTAssertEqual(one.today, "2026-12-20")
        XCTAssertFalse(one.custom)
        XCTAssertEqual(one.calendar.terms.count, 2)
        let many = try decode(StudentReportCards.self, Self.manyAnswer(3))
        XCTAssertEqual(many.cards.count, 3)
        XCTAssertTrue(many.custom)
        XCTAssertTrue(many.cards.allSatisfy { !$0.isParentCopy })
    }

    // MARK: Words

    func testShareClockAndStatusWords() throws {
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(StudentReportWords.percent(nil), "—")
        XCTAssertEqual(StudentReportWords.percent(80), "80%")
        XCTAssertEqual(StudentReportWords.percent(66.7), "66.7%")
        XCTAssertEqual(StudentReportWords.clock("09:07", ar), "9:07 ص")
        XCTAssertEqual(StudentReportWords.clock("13:05", ar), "1:05 م")
        XCTAssertEqual(StudentReportWords.clock("00:30", ar), "12:30 ص")
        XCTAssertEqual(StudentReportWords.clock("24:00", ar), "")
        XCTAssertEqual(StudentReportWords.clock("", ar), "")
        XCTAssertEqual(StudentReportWords.status("excused", ar), "غائب بعذر مقدّم")
        XCTAssertEqual(StudentReportWords.status("leave", ar), "مستأذن")
        XCTAssertEqual(StudentReportWords.statusTone("absent"), .bad)
        XCTAssertEqual(StudentReportWords.statusTone("late"), .warn)
        XCTAssertEqual(StudentReportWords.statusOrder.count, 5)
        let en = TestLanguage.make(.en, for: self)
        XCTAssertEqual(StudentReportWords.clock("09:07", en), "9:07 AM")
        XCTAssertEqual(StudentReportWords.status("present", en), "Present")
        XCTAssertEqual(StudentReportWords.text(ReportText(ar: "أ", en: "a"), en), "a")
    }

    // MARK: Asking for a period

    func testThePeriodIsAskedInTheWordsTheRoutesRead() {
        var pick = StudentReportQuery.fresh
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "year"])
        pick.kind = .term
        pick.term = 2
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "term", "term": "2"])
        pick.term = 0
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "term"], "no term chosen: the server takes the current one")
        pick.kind = .month
        pick.offset = -2
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "month", "offset": "-2"])
        pick.offset = 0
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "month"])
        pick.kind = .custom
        pick.from = "2026-12-01"
        pick.to = "2026-12-10"
        XCTAssertEqual(words(StudentReportQuery.period(pick)), ["kind": "custom", "from": "2026-12-01", "to": "2026-12-10"])
    }

    func testACustomRangeNeedsTwoDaysInOrderAndTheArrowsStayInside() {
        var pick = StudentReportQuery.fresh
        pick.kind = .custom
        XCTAssertFalse(StudentReportQuery.ready(pick))
        pick.from = "2026-12-10"
        pick.to = "2026-12-01"
        XCTAssertFalse(StudentReportQuery.ready(pick), "the second day is before the first")
        pick.to = "2026-12-12"
        XCTAssertTrue(StudentReportQuery.ready(pick))
        pick.to = "2026-02-30"
        XCTAssertFalse(StudentReportQuery.ready(pick), "not a real day")
        XCTAssertTrue(StudentReportQuery.ready(StudentReportQuery.fresh))

        var month = StudentReportQuery.fresh
        month.kind = .month
        XCTAssertEqual(StudentReportQuery.step(month, by: 1).offset, 0, "never past the present month")
        XCTAssertEqual(StudentReportQuery.step(StudentReportQuery.step(month, by: -1), by: -1).offset, -2)
        month.offset = -24
        XCTAssertEqual(StudentReportQuery.step(month, by: -1).offset, -24, "two years back at most")
        var week = StudentReportQuery.fresh
        week.kind = .week
        week.offset = -104
        XCTAssertEqual(StudentReportQuery.step(week, by: -1).offset, -104)
        XCTAssertEqual(StudentReportQuery.step(StudentReportQuery.fresh, by: -1), StudentReportQuery.fresh, "a year has no arrows")
    }

    func testEachSideAsksForItsOwnStudents() {
        let pick = StudentReportQuery.fresh
        XCTAssertEqual(words(StudentReportQuery.parent(schoolId: "s1", studentId: "st1", pick)), ["schoolId": "s1", "studentId": "st1", "kind": "year"])
        XCTAssertEqual(words(StudentReportQuery.student("st1", pick)), ["studentId": "st1", "kind": "year"])
        XCTAssertEqual(words(StudentReportQuery.classroom(grade: "الرابع", classroom: "1", pick)), ["grade": "الرابع", "classroom": "1", "kind": "year"])
    }

    // MARK: The store

    func testAParentAsksForOneOfHerChildrenAndGetsTheCardAndTheCalendar() async throws {
        let store = stubbedStore()
        let body = Self.oneAnswer()
        StubProtocol.handler = { _ in (200, body) }
        let child = try XCTUnwrap(decode(ParentStatus.self, Fixtures.parentStatus).students.first)
        var pick = StudentReportQuery.fresh
        pick.kind = .term
        pick.term = 1
        await store.loadParent(child: child, pick: pick)
        XCTAssertEqual(StubProtocol.seen.last?.url?.path, "/api/parent/report")
        let asked = queryOf(StubProtocol.seen.last)
        XCTAssertEqual([asked["schoolId"], asked["studentId"], asked["kind"], asked["term"]], ["a3f9c19bb2ef", "s1", "term", "1"])
        XCTAssertEqual(store.card?.student.name, "سارة أحمد")
        XCTAssertEqual(store.calendar?.terms.count, 2)
        XCTAssertEqual(store.today, "2026-12-20")
        XCTAssertNil(store.loadError)
        XCTAssertFalse(store.loading)
    }

    func testTheAgentAsksForOneStudentOrAClass() async throws {
        let store = stubbedStore()
        let body = Self.manyAnswer(2)
        StubProtocol.handler = { _ in (200, body) }
        await store.loadStudent(id: "st9", pick: StudentReportQuery.fresh)
        XCTAssertEqual(StubProtocol.seen.last?.url?.path, "/api/student-report")
        XCTAssertEqual(queryOf(StubProtocol.seen.last)["studentId"], "st9")
        await store.loadClass(grade: "الرابع", classroom: "1", pick: StudentReportQuery.fresh)
        let asked = queryOf(StubProtocol.seen.last)
        XCTAssertEqual([asked["grade"], asked["classroom"]], ["الرابع", "1"])
        XCTAssertNil(asked["studentId"])
        XCTAssertEqual(store.cards.count, 2)
        XCTAssertTrue(store.custom)
    }

    func testAnotherStudentNeverShowsTheOlderOnesReport() async throws {
        let store = stubbedStore()
        let body = Self.oneAnswer()
        StubProtocol.handler = { _ in (200, body) }
        let child = try XCTUnwrap(decode(ParentStatus.self, Fixtures.parentStatus).students.first)
        await store.loadParent(child: child, pick: StudentReportQuery.fresh)
        XCTAssertNotNil(store.card)
        StubProtocol.handler = { _ in (404, #"{"error":"الطالب غير موجود"}"#) }
        await store.loadStudent(id: "someone-else", pick: StudentReportQuery.fresh)
        XCTAssertTrue(store.cards.isEmpty, "what was on show belonged to another child")
        XCTAssertEqual(store.loadError, "الطالب غير موجود")
        XCTAssertFalse(store.loading)
    }

    func testAPeriodTheServerRefusesIsShownWithItsReason() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { _ in (400, #"{"error":"الفترة غير صحيحة"}"#) }
        var pick = StudentReportQuery.fresh
        pick.kind = .month
        pick.offset = -1
        await store.loadStudent(id: "st1", pick: pick)
        XCTAssertEqual(store.loadError, "الفترة غير صحيحة")
        XCTAssertTrue(store.cards.isEmpty)
        let body = Self.manyAnswer(1)
        StubProtocol.handler = { _ in (200, body) }
        await store.loadStudent(id: "st1", pick: StudentReportQuery.fresh)
        XCTAssertNil(store.loadError, "a good answer clears the old reason")
        XCTAssertEqual(store.cards.count, 1)
    }

    // MARK: The PDF

    private func pages(of url: URL) throws -> Int {
        let data = try Data(contentsOf: url)
        XCTAssertEqual(String(decoding: data.prefix(5), as: UTF8.self), "%PDF-")
        let document = try XCTUnwrap(PDFDocument(url: url))
        return document.pageCount
    }

    func testOneReportIsAnA4PdfAndALongOneRunsOntoMorePages() async throws {
        let lang = TestLanguage.make(.ar, for: self)
        let card = try decode(StudentReportCard.self, Self.cardJSON())
        let made = await StudentReportPDF.make([card], lang)
        let url = try XCTUnwrap(made)
        let count = try pages(of: url)
        XCTAssertGreaterThanOrEqual(count, 1)
        let page = try XCTUnwrap(PDFDocument(url: url)?.page(at: 0))
        let box = page.bounds(for: .mediaBox)
        XCTAssertEqual([box.width, box.height], [595, 842])

        let rows: String = (1...120).map { index in
            #"{"day":"2026-12-\#(String(format: "%02d", index % 28 + 1))","hijri":"1448/6/22","status":"absent","note":null}"#
        }.joined(separator: ",")
        let long = try decode(StudentReportCard.self, Self.cardJSON(detail: rows))
        let madeLong = await StudentReportPDF.make([long], lang)
        let longURL = try XCTUnwrap(madeLong)
        let longCount = try pages(of: longURL)
        XCTAssertGreaterThan(longCount, 2, "120 days of absence do not fit on one page")
    }

    func testAClassPrintStartsEachStudentOnANewPageAndSaysHowFarItIs() async throws {
        let lang = TestLanguage.make(.en, for: self)
        let card = try decode(StudentReportCard.self, Self.cardJSON(audience: "staff"))
        var done: [Int] = []
        let made = await StudentReportPDF.make([card, card, card], lang) { done.append($0) }
        let url = try XCTUnwrap(made)
        let count = try pages(of: url)
        XCTAssertGreaterThanOrEqual(count, 3)
        XCTAssertEqual(done, [1, 2, 3])
        let none = await StudentReportPDF.make([], lang)
        XCTAssertNil(none)
    }
}
