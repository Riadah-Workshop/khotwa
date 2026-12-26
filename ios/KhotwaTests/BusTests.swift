import MapKit
import XCTest
@testable import Khotwa

/// A network that is not there: every call fails the way a phone without a signal does.
final class OfflineProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)) }
    override func stopLoading() {}
}

/// The school bus (docs/SCHOOL-BUS.md): what the server sends, the words, how a trip's children are grouped, the queue of scans kept without a signal, and the
/// steps the app sends.
@MainActor
final class BusTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    override func setUp() {
        super.setUp()
        UserDefaults.standard.removeObject(forKey: BusQueue.key)
    }

    override func tearDown() {
        UserDefaults.standard.removeObject(forKey: BusQueue.key)
        super.tearDown()
    }

    private static let tripJSON = #"""
    {"id":"t1","busId":"b1","busName":"الحافلة ١","routeId":"r1","routeName":"مسار الشمال","direction":"to_school","date":"2026-12-22","status":"open",
     "startedAt":"2026-12-22T03:30:00.000Z","startedByName":"سائق","rearCheckAt":"","closedAt":"","closedByName":"",
     "stops":[{"id":"s1","seq":1,"name":"المحطة الأولى","arrivedAt":"2026-12-22T03:40:00.000Z","riders":1,"lat":null,"lng":null},
              {"id":"s2","seq":2,"name":"المحطة الثانية","arrivedAt":"","riders":1,"lat":24.7,"lng":46.7}],
     "riders":[{"studentId":"a","name":"أحمد علي","grade":"الأول","classroom":"أ","stopId":"s1","status":"on_bus","lastAt":"2026-12-22T03:41:00.000Z","method":"qr","flags":[],"onList":true},
               {"studentId":"b","name":"سارة خالد","grade":"الأول","classroom":"ب","stopId":"s2","status":"pending","lastAt":"","method":"","flags":[],"onList":true},
               {"studentId":"c","name":"عمر","grade":"الثاني","classroom":"أ","stopId":"gone","status":"pending","lastAt":"","method":"","flags":[],"onList":true},
               {"studentId":"d","name":"ليلى","grade":"الثاني","classroom":"ب","stopId":"","status":"on_bus","lastAt":"2026-12-22T03:50:00.000Z","method":"manual","flags":["late_upload"],"onList":false}],
     "counts":{"riders":3,"pending":2,"onBus":1,"off":0,"skipped":0,"extras":1},
     "due":[{"studentId":"b","name":"سارة خالد","stopId":"s2","stopName":"المحطة الثانية","need":"board","since":"2026-12-22T03:45:00.000Z"}],
     "problems":[{"code":"still_on_bus","students":[{"studentId":"a","name":"أحمد علي"}]},{"code":"no_rear_check","students":[]}],
     "log":[{"id":"e1","kind":"board","studentId":"a","studentName":"أحمد علي","stopName":"المحطة الأولى","method":"qr","reason":"","flags":[],"at":"2026-12-22T03:41:00.000Z","actorName":"سائق (سائق)","voided":false}]}
    """#

    private func trip() throws -> BusTrip {
        try decode(BusTrip.self, BusTests.tripJSON)
    }

    // MARK: What the server sends

    func testTheDayOfBusStaffDecodes() throws {
        let home = try decode(BusHomeData.self, #"""
        {"me":{"name":"سائق","kind":"driver","kindLabel":"سائق","runsTrips":true},"school":"مدرسة","day":"2026-12-22","now":"2026-12-22T03:00:00.000Z",
         "buses":[{"id":"b1","name":"الحافلة ١","plate":"أ ب ج 1234","capacity":30,"active":true,"rearVersion":1,"crew":[{"accountId":"x","name":"سائق","kind":"driver"}],"devices":[],
           "routes":[{"id":"r1","name":"مسار","direction":"from_school","plannedStart":"13:00","active":true,
             "stops":[{"id":"s1","seq":1,"name":"م","plannedTime":"13:20","lat":null,"lng":null,"riders":1}],
             "riders":[{"id":"d1","studentId":"a","name":"أحمد","grade":"الأول","classroom":"أ","stopId":"s1"}],
             "trip":{"id":"t1","status":"open","startedAt":"2026-12-22T10:00:00.000Z","closedAt":""}},
            {"id":"r2","name":"مسار آخر","direction":"to_school","plannedStart":"06:30","active":true,"stops":[],"riders":[],"trip":null}]}],
         "staff":[],"alerts":[]}
        """#)
        XCTAssertFalse(home.me.isOperator)
        XCTAssertTrue(home.me.runsTrips)
        XCTAssertEqual(home.buses.first?.routes.count, 2)
        XCTAssertEqual(home.buses.first?.routes.first?.trip?.isOpen, true)
        XCTAssertNil(home.buses.first?.routes.last?.trip)
        XCTAssertNil(home.buses.first?.routes.first?.stops.first?.lat)
    }

    func testATripDecodesWithItsCountsDueAndProblems() throws {
        let value = try trip()
        XCTAssertTrue(value.isOpen)
        XCTAssertEqual(value.counts.onBus, 1)
        XCTAssertEqual(value.counts.extras, 1)
        XCTAssertEqual(value.due.first?.need, "board")
        XCTAssertEqual(value.problems.map { $0.code }, ["still_on_bus", "no_rear_check"])
        XCTAssertEqual(value.problems.first?.students.first?.name, "أحمد علي")
        XCTAssertEqual(value.riders.last?.flags, ["late_upload"])
        XCTAssertEqual(value.stops.last?.lat, 24.7)
    }

    func testAWrittenRowAnswersWithItsTripAndWhetherItWasAlreadyThere() throws {
        let answer = try decode(BusWritten.self, #"""
        {"ok":true,"duplicate":true,"event":{"id":"e9","kind":"board","studentId":"a","studentName":"أحمد علي","stopId":"s1","stopName":"المحطة الأولى","method":"qr","reason":"","flags":[],
          "occurredAt":"2026-12-22T03:41:00.000Z","actorName":"سائق"},"trip":null}
        """#)
        XCTAssertTrue(answer.duplicate)
        XCTAssertNil(answer.trip)
        XCTAssertEqual(answer.event.kind, "board")
    }

    func testAChildOnTheWrongBusAndABreakdownDecodeAndAreTold() throws {
        let answer = try decode(BusWritten.self, #"""
        {"ok":true,"duplicate":false,"event":{"id":"e9","kind":"board","studentId":"a","studentName":"أحمد علي","stopId":"","stopName":"","method":"qr","reason":"","flags":["not_on_route"],
          "occurredAt":"2026-12-22T03:41:00.000Z","actorName":"سائق"},"trip":null,
         "wrongBus":{"eventId":"e9","studentId":"a","studentName":"أحمد علي","routes":[{"busName":"باص 2","routeName":"الشمال","direction":"to_school"}]}}
        """#)
        XCTAssertEqual(answer.wrongBus?.routes.first?.busName, "باص 2")
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BusText.scanLine(answer, arabic), "أحمد: هذا الطالب ليس من مسارك")
        XCTAssertEqual(BusText.wrongBusRoutes(answer.wrongBus!, arabic), "مساره الصحيح: باص 2 / الشمال")
        XCTAssertTrue(BusReasons.void.contains("wrong_bus"), "taking him off has its own reason")
        XCTAssertEqual(BusReasons.label("wrong_bus", arabic), "أُنزل لأنه في الباص الخطأ")
        XCTAssertEqual(BusText.alert("breakdown", arabic), "تعطّلت الحافلة أثناء الرحلة")
        // An older server sends neither list nor breakdown: the trip still decodes, with nobody wrong and no breakdown.
        let plain = try trip()
        XCTAssertEqual(plain.wrongList.count, 0)
        XCTAssertFalse(plain.isBrokenDown)
    }

    func testStudentAffairsAndAParentDecode() throws {
        let day = try decode(BusSchoolDay.self, #"""
        {"day":"2026-12-22","today":"2026-12-22","trips":[{"id":"t1","busName":"ب","routeName":"م","direction":"to_school","status":"closed","startedAt":"2026-12-22T03:30:00.000Z",
          "startedByName":"سائق","closedAt":"2026-12-22T04:10:00.000Z","boarded":10,"onBus":0,"pending":0,"skipped":1,"riders":11,"problems":[]}],
         "alerts":[{"id":"al1","tripId":"t1","kind":"left_on_bus","studentId":"a","studentName":"أحمد","detail":"","createdAt":"2026-12-22T04:00:00.000Z","resolvedAt":"","resolvedByName":"","resolution":""}]}
        """#)
        XCTAssertEqual(day.trips.first?.isOpen, false)
        XCTAssertEqual(day.alerts.first?.kind, "left_on_bus")
        let parent = try decode(ParentBusAnswer.self, #"""
        {"day":"2026-12-22","schools":[{"id":"sc","name":"مدرسة","children":[{"id":"a","name":"أحمد","grade":"الأول","classroom":"أ",
          "bus":{"studentId":"a","assignments":[{"routeName":"م","direction":"to_school","busName":"ب","plate":"1234","stopName":"س","plannedTime":"06:40"}],
                 "today":{"state":"on_bus","lines":[{"kind":"board","at":"2026-12-22T03:41:00.000Z","clock":"06:41 ص","busName":"ب","stopName":"س"}]}},"cardCode":"KB1.x"}]}]}
        """#)
        XCTAssertEqual(parent.schools.first?.children.first?.bus.today.state, "on_bus")
        XCTAssertEqual(parent.schools.first?.children.first?.cardCode, "KB1.x")
        let history = try decode(BusHistory.self, #"""
        {"student":{"id":"a","name":"أحمد","grade":"الأول","classroom":"أ"},"history":[{"id":"e1","day":"2026-12-22","busName":"ب","routeName":"م","direction":"to_school","kind":"board",
          "at":"2026-12-22T03:41:00.000Z","stopName":"س","method":"qr","reason":"","flags":[],"actorName":"سائق","voided":true}]}
        """#)
        XCTAssertEqual(history.history.first?.voided, true)
    }

    // MARK: The words

    func testTheLinesAreTheDriversInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BusText.line(kind: "board", name: "أحمد علي", stop: "المحطة", arabic), "صعد أحمد عند المحطة")
        XCTAssertEqual(BusText.line(kind: "alight", name: "أحمد علي", stop: "", arabic), "نزل أحمد")
        XCTAssertEqual(BusText.line(kind: "skip", name: "أحمد علي", stop: "", arabic), "أحمد لا يركب اليوم")
        XCTAssertEqual(BusText.line(kind: "void", name: "أحمد علي", stop: "", arabic), "أُلغي تسجيل أحمد")
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(BusText.line(kind: "board", name: "Ahmed Ali", stop: "North", english), "Ahmed got on at North")
        XCTAssertEqual(BusText.line(kind: "alight", name: "Ahmed Ali", stop: "", english), "Ahmed got off")
        XCTAssertEqual(BusText.line(kind: "void", name: "Ahmed Ali", stop: "", english), "A row for Ahmed was taken back")
    }

    func testTheRefusalsAreToldInEnglishByTheirCode() {
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(BusText.problem("bad_code", serverText: "الرمز غير صالح", english), "The code is not valid.")
        XCTAssertEqual(BusText.problem("card_revoked", serverText: nil, english), "This card was cancelled.")
        XCTAssertEqual(BusText.problem("something_new", serverText: "نص", english), "نص", "a code the app does not know shows the server's own words")
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BusText.problem("bad_code", serverText: "الرمز غير صالح", arabic), "الرمز غير صالح")
    }

    func testAReasonShowsItsWordsAndTheNote() {
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BusText.reason("card_forgotten", arabic), "نسي البطاقة")
        XCTAssertEqual(BusText.reason("other: تعطلت البطاقة", arabic), "سبب آخر: تعطلت البطاقة")
        XCTAssertTrue(BusReasons.ready(code: "card_damaged", note: "", among: BusReasons.manual))
        XCTAssertFalse(BusReasons.ready(code: "other", note: "ab", among: BusReasons.manual), "«other» needs three letters")
        XCTAssertTrue(BusReasons.ready(code: "other", note: "  abc ", among: BusReasons.manual))
        XCTAssertFalse(BusReasons.ready(code: "absent", note: "", among: BusReasons.manual), "a code from another list is not accepted")
    }

    func testTheClockIsRiyadhTime() {
        XCTAssertEqual(BusText.clock("2026-12-22T03:41:00.000Z"), "06:41")
        XCTAssertEqual(BusText.clock("nonsense"), "")
    }

    // MARK: The trip's children

    func testTheChildrenSitUnderTheirStopsWithTheStrangersLast() throws {
        let value = try trip()
        let groups = BusGroups.byStop(value)
        XCTAssertEqual(groups.map { $0.id }, ["s1", "s2", "", "#extras"])
        XCTAssertEqual(groups[0].riders.map { $0.studentId }, ["a"])
        XCTAssertEqual(groups[2].riders.map { $0.studentId }, ["c"], "a child whose stop left the route is shown, never dropped")
        XCTAssertEqual(groups[3].riders.map { $0.studentId }, ["d"])
        XCTAssertEqual(BusGroups.nextStop(value)?.id, "s2")
        XCTAssertEqual(BusGroups.waiting(value).map { $0.studentId }, ["b", "c"])
    }

    // MARK: Scans kept without a signal

    private func scan(_ id: String, at: String = DateText.iso(Date()), wish: String = "toggle") -> BusQueuedScan {
        BusQueuedScan(requestId: id, tripId: "t1", code: "KB1.x.y.z.m", wish: wish, stopId: "", deviceAt: at)
    }

    func testTheQueueKeepsEachScanOnceAndTheLastOnes() {
        var list: [BusQueuedScan] = []
        list = BusQueue.add(scan("request-0001"), to: list)
        list = BusQueue.add(scan("request-0001"), to: list)
        XCTAssertEqual(list.count, 1, "the same request is not kept twice")
        for number in 0..<(BusQueue.limit + 20) { list = BusQueue.add(scan(String(format: "request-%05d", number + 10)), to: list) }
        XCTAssertEqual(list.count, BusQueue.limit)
        XCTAssertEqual(list.last?.requestId, String(format: "request-%05d", BusQueue.limit + 29))
        XCTAssertEqual(BusQueue.drop(list.last!.requestId, from: list).count, BusQueue.limit - 1)
    }

    func testAScanADayOldIsSeparatedNotSentAsFresh() {
        let now = DateText.instant(fromISO: "2026-12-22T12:00:00.000Z")!
        let parts = BusQueue.split([scan("request-0001", at: "2026-12-22T11:00:00.000Z"), scan("request-0002", at: "2026-12-21T11:59:00.000Z")], now: now)
        XCTAssertEqual(parts.fresh.map { $0.requestId }, ["request-0001"])
        XCTAssertEqual(parts.stale.map { $0.requestId }, ["request-0002"])
    }

    func testWhatIsReadBackIsOnlyWhatTheAppCouldHaveWritten() throws {
        let good = scan("request-0001")
        let badWish = BusQueuedScan(requestId: "request-0002", tripId: "t1", code: "c", wish: "fly", stopId: "", deviceAt: DateText.iso(Date()))
        let shortId = scan("abc")
        let badTime = scan("request-0004", at: "yesterday")
        let data = try JSONEncoder().encode([good, badWish, shortId, badTime, good])
        XCTAssertEqual(BusQueue.read(data).map { $0.requestId }, ["request-0001"])
        XCTAssertEqual(BusQueue.read(Data("not json".utf8)), [])
        XCTAssertEqual(BusQueue.read(nil), [])
        XCTAssertTrue(BusQueue.validRequestId(BusQueue.newRequestId()), "a fresh request id is one the server accepts")
    }

    func testTheQueueIsSavedAndRemoved() throws {
        let suite = UserDefaults(suiteName: "khotwa.test.bus")!
        suite.removePersistentDomain(forName: "khotwa.test.bus")
        BusQueue.save([scan("request-0001")], suite)
        XCTAssertEqual(BusQueue.load(suite).count, 1)
        BusQueue.save([], suite)
        XCTAssertNil(suite.data(forKey: BusQueue.key))
        suite.removePersistentDomain(forName: "khotwa.test.bus")
    }

    // MARK: What the app sends

    func testAStepSendsOnlyTheFieldsItNeeds() throws {
        let data = try JSONEncoder().encode(BusCall(op: "scan", tripId: "t1", requestId: "request-0001", code: "KB1.x", wish: "toggle"))
        let sent = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        XCTAssertEqual(Set(sent.keys), ["op", "tripId", "requestId", "code", "wish"])
        XCTAssertEqual(sent["op"] as? String, "scan")
    }

    // MARK: Live position, pick-up places and absences

    func testTheLivePositionTheHomesAndTheAbsencesDecode() throws {
        let live = try decode(BusLiveAnswer.self, #"""
        {"live":[{"tripId":"t1","busId":"b1","busName":"الحافلة ١","routeName":"مسار الشمال","direction":"to_school","startedAt":"2026-12-22T03:30:00.000Z",
          "position":{"lat":24.7136,"lng":46.6753,"speedKmh":42.5,"heading":90,"accuracyM":8,"at":"2026-12-22T03:41:00.000Z","ageSec":12,"stale":false}},
         {"tripId":"t2","busId":"b2","busName":"الحافلة ٢","routeName":"مسار الجنوب","direction":"from_school","startedAt":"2026-12-22T10:30:00.000Z","position":null}]}
        """#)
        XCTAssertEqual(live.live.count, 2)
        XCTAssertEqual(live.live.first?.position?.lat, 24.7136)
        XCTAssertEqual(live.live.first?.position?.stale, false)
        XCTAssertNil(live.live.last?.position, "a trip whose phone has not sent a point yet has no position")

        let withHomes = try decode(BusTripAnswer.self, #"{"trip":null,"homes":{"b":{"lat":24.70112,"lng":46.70223,"label":"البيت"}}}"#)
        XCTAssertEqual(withHomes.homes?["b"]?.label, "البيت")
        let without = try decode(BusTripAnswer.self, #"{"trip":null}"#)
        XCTAssertNil(without.homes, "Student Affairs is not sent the places")

        let absences = try decode(BusAbsences.self, #"""
        {"today":"2026-12-22","next":"2026-12-23","list":[{"studentId":"a","name":"أحمد علي","busName":"ب","routeName":"م","direction":"to_school","stopName":"س","days":["2026-12-23"]}]}
        """#)
        XCTAssertEqual(absences.list.first?.days, ["2026-12-23"])
        let school = try decode(BusSchoolAbsences.self, #"{"today":"2026-12-22","next":"2026-12-23","absences":[]}"#)
        XCTAssertEqual(school.next, "2026-12-23")

        let parent = try decode(ParentBusAnswer.self, #"""
        {"day":"2026-12-22","schools":[{"id":"sc","name":"مدرسة","children":[{"id":"a","name":"أحمد","grade":"الأول","classroom":"أ",
          "bus":{"studentId":"a","assignments":[],"today":{"state":"waiting","lines":[]},
                 "live":{"direction":"to_school","busName":"ب","position":{"lat":24.7,"lng":46.7,"speedKmh":null,"at":"2026-12-22T03:41:00.000Z","ageSec":200,"stale":true}}},
          "cardCode":"","home":{"lat":24.70112,"lng":46.70223,"label":"البيت"}}]}]}
        """#)
        let child = parent.schools.first?.children.first
        XCTAssertEqual(child?.bus.live?.position?.stale, true)
        XCTAssertNil(child?.bus.live?.position?.speedKmh)
        XCTAssertEqual(child?.home?.label, "البيت")
    }

    func testTheParentIsToldWhenTheBusIsNearAndWhereTheChildGotOff() throws {
        let json = #"""
        {"day":"2026-12-22","schools":[{"id":"sc","name":"مدرسة","children":[{"id":"a","name":"أحمد","grade":"الأول","classroom":"أ",
          "bus":{"studentId":"a","assignments":[],
                 "today":{"state":"on_bus","lines":[{"kind":"board","at":"2026-12-22T03:41:00.000Z","clock":"06:41 ص","busName":"ب","stopName":"س","byCard":true},
                                                    {"kind":"alight","at":"2026-12-22T03:55:00.000Z","clock":"06:55 ص","busName":"ب","stopName":"","byCard":true,"placeCheck":"school"}]},
                 "live":{"direction":"to_school","busName":"ب","position":null,"expectedInMin":2,"lateByMin":0,"brokenDown":false,"nearBy":"door"}},
          "cardCode":"","home":null}]}]}
        """#
        let child = try decode(ParentBusAnswer.self, json).schools.first?.children.first
        XCTAssertEqual(child?.bus.live?.nearBy, "door")
        XCTAssertEqual(child?.bus.today.lines.map { $0.placeCheck }, [nil, "school"])
        XCTAssertEqual(child?.bus.today.lines.map { $0.byCard }, [true, true])
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        let live = try XCTUnwrap(child?.bus.live)
        XCTAssertEqual(BusText.liveStatus(live, arabic)?.text, "الحافلة ستصل بعد نحو 30 ثانية.")
        XCTAssertEqual(BusText.liveStatus(live, english)?.text, "The bus will be there in about 30 seconds.")
        let line = try XCTUnwrap(child?.bus.today.lines.last)
        XCTAssertEqual(BusText.lineExtra(line, english), " • card scanned • confirmed: got off at the school")
        // An older answer without any of the new fields still decodes and says nothing extra.
        let older = try decode(ParentBusAnswer.self, #"""
        {"day":"2026-12-22","schools":[{"id":"sc","name":"مدرسة","children":[{"id":"a","name":"أحمد","grade":"الأول","classroom":"أ",
          "bus":{"studentId":"a","assignments":[],"today":{"state":"waiting","lines":[{"kind":"board","at":"2026-12-22T03:41:00.000Z","clock":"06:41 ص","busName":"ب","stopName":"س"}]},
                 "live":{"direction":"to_school","busName":"ب","position":null}},"cardCode":"","home":null}]}]}
        """#).schools.first?.children.first
        XCTAssertNil(older?.bus.live?.nearBy)
        XCTAssertNil(BusText.liveStatus(try XCTUnwrap(older?.bus.live), english))
        XCTAssertEqual(BusText.lineExtra(try XCTUnwrap(older?.bus.today.lines.first), english), "")
    }

    func testATripTellsWhenEveryChildIsAccountedFor() throws {
        XCTAssertFalse(try trip().isAllAccounted, "an older answer without the flag is not «all counted»")
        let counted = try decode(BusTrip.self, BusTests.tripJSON.replacingOccurrences(of: #""log":["#, with: #""allAccounted":true,"log":["#))
        XCTAssertTrue(counted.isAllAccounted)
    }

    func testThePositionStepSendsItsFieldsAndOnlyThose() throws {
        let data = try JSONEncoder().encode(BusCall(op: "position", tripId: "t1", lat: 24.7136, lng: 46.6753, speed: 11.5, accuracy: 8, at: "2026-12-22T03:41:00.000Z"))
        let sent = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        XCTAssertEqual(Set(sent.keys), ["op", "tripId", "lat", "lng", "speed", "accuracy", "at"], "a heading the phone does not know is left out, not sent as a number")
        XCTAssertEqual(sent["lat"] as? Double, 24.7136)
    }

    func testAParentsPlaceCarriesHisAgreementAndTakingItAwayDoesNot() throws {
        let save = try JSONEncoder().encode(ParentHomeCall(op: "save-home", schoolId: "sc", studentId: "a", lat: 24.70112, lng: 46.70223, label: "البيت", consent: true))
        let saved = (try JSONSerialization.jsonObject(with: save) as? [String: Any]) ?? [:]
        XCTAssertEqual(Set(saved.keys), ["op", "schoolId", "studentId", "lat", "lng", "label", "consent"])
        XCTAssertEqual(saved["consent"] as? Bool, true)
        let remove = try JSONEncoder().encode(ParentHomeCall(op: "remove-home", schoolId: "sc", studentId: "a"))
        let removed = (try JSONSerialization.jsonObject(with: remove) as? [String: Any]) ?? [:]
        XCTAssertEqual(Set(removed.keys), ["op", "schoolId", "studentId"])
    }

    func testHowLongAgoIsToldInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(BusText.ago(5, arabic), "الآن")
        XCTAssertEqual(BusText.ago(40, arabic), "قبل 40 ث")
        XCTAssertEqual(BusText.ago(200, arabic), "قبل 3 د")
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(BusText.ago(5, english), "now")
        XCTAssertEqual(BusText.ago(40, english), "40 s ago")
        XCTAssertEqual(BusText.ago(200, english), "3 min ago")
        XCTAssertEqual(BusText.problem("no_consent", serverText: nil, english), "The parent's agreement is needed to save the place.")
    }

    func testTheMapShowsEveryPinAndKnowsWhenOneIsOutside() {
        let one = [BusMapPin(id: "a", kind: .bus, title: "", latitude: 24.7, longitude: 46.7)]
        let region = BusMapMath.region(for: one)
        XCTAssertEqual(region.center.latitude, 24.7, accuracy: 0.000001)
        XCTAssertGreaterThanOrEqual(region.span.latitudeDelta, 0.006, "one pin is not shown from the sky")
        let two = one + [BusMapPin(id: "b", kind: .home, title: "", latitude: 24.8, longitude: 46.9)]
        let both = BusMapMath.region(for: two)
        XCTAssertEqual(both.center.latitude, 24.75, accuracy: 0.000001)
        XCTAssertTrue(BusMapMath.contains(both, latitude: 24.7, longitude: 46.7))
        XCTAssertTrue(BusMapMath.contains(both, latitude: 24.8, longitude: 46.9))
        XCTAssertFalse(BusMapMath.contains(both, latitude: 25.5, longitude: 46.8))
        XCTAssertEqual(BusMapMath.region(for: []).center.latitude, BusMapMath.fallback.center.latitude, "nothing to show: Riyadh")
        XCTAssertNotNil(BusMapLinks.directions(latitude: 24.70112, longitude: 46.70223))
    }

    // MARK: The store

    private func stubbedStore(offline: Bool = false) -> BusStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [offline ? OfflineProtocol.self : StubProtocol.self]
        let api = APIClient(session: URLSession(configuration: configuration), baseURL: URL(string: "https://example.test")!, origin: "https://example.test")
        StubProtocol.seen = []
        let store = BusStore(api: api)
        let lang = TestLanguage.make(.ar, for: self)
        store.attach(session: SessionStore(api: api, lang: lang), lang: lang)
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

    private static func written() -> String {
        #"{"ok":true,"duplicate":false,"event":{"id":"e1","kind":"board","studentId":"a","studentName":"أحمد علي","stopId":"s1","stopName":"المحطة الأولى","method":"qr","reason":"","flags":[],"occurredAt":"2026-12-22T03:41:00.000Z","actorName":"سائق"},"trip":"#
            + tripJSON + "}"
    }

    func testAScanTellsWhatWasRecordedAndKeepsTheTripItGets() async throws {
        let store = stubbedStore()
        StubProtocol.handler = { request in
            if request.httpMethod == "GET" { return (200, "{\"trip\":" + BusTests.tripJSON + "}") }
            return (200, BusTests.written())
        }
        await store.openTrip("t1")
        XCTAssertEqual(store.trip?.id, "t1")
        let line = await store.scan(code: "KB1.x.y.z.m", wish: "toggle", stopId: "")
        XCTAssertEqual(line, "صعد أحمد عند المحطة الأولى")
        let sent = StubProtocol.seen.last.flatMap { body(of: $0) }
        XCTAssertEqual(sent?["op"] as? String, "scan")
        XCTAssertEqual(sent?["tripId"] as? String, "t1")
        XCTAssertEqual(sent?["wish"] as? String, "toggle")
        XCTAssertNil(sent?["deviceAt"], "a scan sent at once carries no device time")
        XCTAssertTrue(BusQueue.validRequestId(sent?["requestId"] as? String ?? ""))
        XCTAssertTrue(store.queue.isEmpty)
    }

    func testAScanWithoutASignalIsKeptAndSentLaterWithItsOwnTime() async throws {
        let offline = stubbedStore(offline: true)
        offline.trip = try trip()
        let line = await offline.scan(code: "KB1.x.y.z.m", wish: "board", stopId: "")
        XCTAssertTrue(line.contains("حُفظ المسح"), "the driver is told it is kept")
        XCTAssertEqual(offline.queue.count, 1)
        XCTAssertEqual(offline.queue.first?.wish, "board")
        XCTAssertNotNil(DateText.instant(fromISO: offline.queue.first?.deviceAt ?? ""))
        XCTAssertNil(offline.actionError, "no alert in front of the camera")
        XCTAssertEqual(BusQueue.load().count, 1, "it is on the phone, not only in memory")

        let online = stubbedStore()
        online.trip = try trip()
        StubProtocol.handler = { _ in (200, BusTests.written()) }
        XCTAssertEqual(online.queue.count, 1, "a store opened later finds what was kept")
        await online.flushQueue()
        XCTAssertTrue(online.queue.isEmpty)
        XCTAssertEqual(BusQueue.load().count, 0)
        let sent = StubProtocol.seen.last.flatMap { body(of: $0) }
        XCTAssertEqual(sent?["op"] as? String, "scan")
        XCTAssertNotNil(sent?["deviceAt"], "the time the child showed the card goes with it")
    }

    func testAKeptScanTheServerRefusesIsDroppedAndCounted() async throws {
        let store = stubbedStore()
        store.queue = [scan("request-0001")]
        BusQueue.save(store.queue)
        StubProtocol.handler = { _ in (400, #"{"error":"الرمز غير صالح","problem":"bad_code"}"#) }
        await store.flushQueue()
        XCTAssertTrue(store.queue.isEmpty, "sending it again would change nothing")
        XCTAssertEqual(store.droppedScans, 1)
        XCTAssertNil(store.actionError)
    }

    func testTheTripThatCannotCloseIsReadAgainAndSaysWhatIsMissing() async throws {
        let store = stubbedStore()
        store.trip = try trip()
        StubProtocol.handler = { request in
            if request.httpMethod == "GET" { return (200, "{\"trip\":" + BusTests.tripJSON + "}") }
            return (400, "{\"error\":\"لا يمكن إغلاق الرحلة قبل استيفاء الشروط\",\"problem\":\"cannot_close\",\"problems\":[],\"trip\":" + BusTests.tripJSON + "}")
        }
        let closed = await store.close()
        XCTAssertFalse(closed)
        XCTAssertNil(store.actionError, "no alert: the close card lists what is missing")
        XCTAssertNotNil(store.stepError)
        XCTAssertEqual(store.trip?.problems.count, 2)
    }

    func testAHandEntrySendsItsReasonAndAFailureStaysInTheForm() async throws {
        let store = stubbedStore()
        store.trip = try trip()
        StubProtocol.handler = { _ in (400, #"{"error":"اختر السبب","problem":"reason"}"#) }
        let done = await store.enter(studentId: "b", wish: "board", reason: "other", note: "  ", stopId: "")
        XCTAssertFalse(done)
        XCTAssertEqual(store.stepError, "اختر السبب")
        XCTAssertNil(store.actionError)
        let sent = StubProtocol.seen.last.flatMap { body(of: $0) }
        XCTAssertEqual(sent?["op"] as? String, "manual")
        XCTAssertEqual(sent?["studentId"] as? String, "b")
        XCTAssertEqual(sent?["reason"] as? String, "other")
    }

    func testEnglishRefusalsComeFromTheirCode() async throws {
        let store = stubbedStore()
        let english = TestLanguage.make(.en, for: self)
        store.attach(session: SessionStore(api: APIClient(), lang: english), lang: english)
        store.trip = try trip()
        StubProtocol.handler = { _ in (400, #"{"error":"الرمز غير صالح","problem":"bad_code"}"#) }
        let line = await store.scan(code: "junk", wish: "toggle", stopId: "")
        XCTAssertEqual(line, "The code is not valid.")
    }
}
