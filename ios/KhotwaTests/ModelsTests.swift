import XCTest
@testable import Khotwa

final class ModelsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    func testSessionAnswers() throws {
        let ready = try decode(SessionAnswer.self, Fixtures.ready(role: "parent", name: "", school: "", tail: "567"))
        XCTAssertEqual(ready.status, "ready")
        XCTAssertEqual(ready.account?.kind, .parent)
        XCTAssertEqual(ready.account?.phoneTail, "567")

        let choose = try decode(SessionAnswer.self, Fixtures.choose)
        XCTAssertEqual(choose.accounts?.count, 2)
        XCTAssertEqual(choose.accounts?[1].kind, .parent)
        XCTAssertEqual(choose.accounts?[0].labelEn, "Student Affairs Agent")

        let unsupported = try decode(SessionAnswer.self, Fixtures.unsupported)
        XCTAssertEqual(unsupported.role, "main_admin")
        XCTAssertNil(unsupported.account)
    }

    func testTemporaryPasswordFlag() throws {
        // The server adds mustChangePassword only for a parent still on the school's temporary password; otherwise it is absent.
        let plain = try decode(SessionAnswer.self, Fixtures.ready(role: "parent", name: "", school: "", tail: "567"))
        XCTAssertNil(plain.account?.mustChangePassword)
        let temporary = try decode(SessionAnswer.self, #"{"status":"ready","account":{"role":"parent","name":"","school":"","phoneTail":"567","mustChangePassword":true}}"#)
        XCTAssertEqual(temporary.account?.mustChangePassword, true)
    }

    func testEveryRoleTheServerSendsHasAHome() {
        let roles = ["parent", "manager", "deputy", "absence_officer", "bus_staff", "fushati_admin", "fushati_agent", "main_admin"]
        for role in roles {
            XCTAssertNotEqual(Account(role: role, name: "", school: "", phoneTail: "").kind, .unknown, role)
        }
        XCTAssertEqual(Account(role: "something_new", name: "", school: "", phoneTail: "").kind, .unknown)
    }

    func testParentStatus() throws {
        let status = try decode(ParentStatus.self, Fixtures.parentStatus)
        XCTAssertEqual(status.students.count, 1)
        let child = status.students[0]
        XCTAssertEqual(child.name, "سارة أحمد")
        XCTAssertEqual(child.listID, "a3f9c19bb2ef:s1")
        XCTAssertEqual(child.status(on: "2026-12-10"), "present")
        XCTAssertNil(child.status(on: "2026-12-11"))
        XCTAssertEqual(child.attendanceCounts["present"], 10)
        XCTAssertEqual(child.cases[0].followStatus, "open")
        XCTAssertEqual(child.cases[0].arrivalTime, "07:20")
    }

    func testLeaveListFromAnOlderServerStillDecodes() throws {
        let list = try decode(LeaveList.self, #"{"today":"2026-12-10","daysAhead":30,"requests":[]}"#)
        XCTAssertNil(list.schools)
        XCTAssertNil(list.holidays)
        XCTAssertEqual(list.today, "2026-12-10")
    }

    func testLeaveList() throws {
        let list = try decode(LeaveList.self, Fixtures.leaves)
        XCTAssertEqual(list.daysAhead, 30)
        // The school's hours for a leave and the first day one can still be asked for: it is evening, so today is out and Sunday is next.
        let hours = try XCTUnwrap(list.schools?["a3f9c19bb2ef"])
        XCTAssertEqual(hours.start, "08:00")
        XCTAssertEqual(hours.end, "12:30")
        XCTAssertEqual(hours.earliest, "2026-12-13")
        XCTAssertEqual(list.requests[0].time, "10:30")
        XCTAssertNil(list.requests[1].time, "a request made before the time existed has none")
        XCTAssertEqual(list.holidays?.first?.nameEn, "Mid-year break")
        XCTAssertEqual(list.requests.map { $0.status }, ["pending", "approved"])
        XCTAssertEqual(list.requests[1].note, "تمت الموافقة")
    }

    func testLeaveBodiesMatchWhatTheServerReads() throws {
        let create = try JSONEncoder().encode(LeaveCreate(schoolId: "sch", studentId: "s1", date: "2026-12-14", time: "10:30", reason: "موعد"))
        let object = try JSONSerialization.jsonObject(with: create) as? [String: Any]
        XCTAssertEqual(object?["op"] as? String, "create")
        XCTAssertEqual(object?["schoolId"] as? String, "sch")
        XCTAssertEqual(object?["studentId"] as? String, "s1")
        XCTAssertEqual(object?["date"] as? String, "2026-12-14")
        XCTAssertEqual(object?["time"] as? String, "10:30")
        XCTAssertEqual(object?["reason"] as? String, "موعد")

        let cancel = try JSONEncoder().encode(LeaveCancel(id: "r1"))
        let cancelObject = try JSONSerialization.jsonObject(with: cancel) as? [String: Any]
        XCTAssertEqual(cancelObject?["op"] as? String, "cancel")
        XCTAssertEqual(cancelObject?["id"] as? String, "r1")
    }

    func testRollBodies() throws {
        let set = try JSONSerialization.jsonObject(with: JSONEncoder().encode(RollSet(studentId: "s2", status: "late"))) as? [String: Any]
        XCTAssertEqual(set?["op"] as? String, "set")
        XCTAssertEqual(set?["studentId"] as? String, "s2")
        XCTAssertEqual(set?["status"] as? String, "late")
        let settle = try JSONSerialization.jsonObject(with: JSONEncoder().encode(RollSettle(grade: "g", classroom: "c"))) as? [String: Any]
        XCTAssertEqual(settle?["op"] as? String, "settle")
        XCTAssertEqual(settle?["grade"] as? String, "g")
        XCTAssertEqual(settle?["classroom"] as? String, "c")
    }

    func testManagerOverviewAndFigures() throws {
        let overview = try decode(ManagerOverview.self, Fixtures.overview)
        XCTAssertEqual(overview.students, 412)
        XCTAssertEqual(overview.trend.count, 2)
        XCTAssertEqual(ManagerFigures.recorded(overview.attendance), 1000)
        XCTAssertEqual(ManagerFigures.attendancePercent(overview.attendance), 96)
        XCTAssertNil(ManagerFigures.attendancePercent([]))
        XCTAssertEqual(ManagerFigures.count(overview.attendance, "absent"), 40)
        XCTAssertEqual(ManagerFigures.count(overview.attendance, "nothing"), 0)
    }

    func testRollDayAndWrite() throws {
        let day = try decode(RollDay.self, Fixtures.roll)
        XCTAssertTrue(day.window.open)
        XCTAssertEqual(day.window.minutesLeft, 95)
        XCTAssertEqual(day.classes.count, 1)
        XCTAssertEqual(day.classes[0].marked, 2)
        XCTAssertEqual(day.counts.unmarked, 1)

        let write = try decode(RollWrite.self, Fixtures.rollWrite)
        XCTAssertEqual(write.revision, 3)
        XCTAssertEqual(write.students[1].status, "late")
    }

    @MainActor
    func testRollStoreAppliesTheServersAnswer() throws {
        let store = AbsenceStore()
        store.day = try decode(RollDay.self, Fixtures.roll)
        let rolled = try XCTUnwrap(store.classes.first)
        store.apply(try decode(RollWrite.self, Fixtures.rollWrite), to: rolled)
        // The class and the day's counts follow what the server saved, not a guess made on the phone.
        XCTAssertEqual(store.classes[0].students[1].status, "late")
        XCTAssertEqual(store.classes[0].revision, 3)
        XCTAssertEqual(store.day?.counts.late, 1)
        XCTAssertEqual(store.day?.counts.unmarked, 0)
        XCTAssertEqual(store.day?.counts.absent, 1)
    }

    func testStaffData() throws {
        let data = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertEqual(data.students.count, 2)
        XCTAssertEqual(data.cases.count, 2)
        XCTAssertEqual(data.attendance[0].status, "absent")
    }

    func testStaffDataWindowDecodes() throws {
        let plain = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertNil(plain.window, "a whole-school answer has no window")
        XCTAssertNil(plain.attendanceCounts)
        let windowed = try decode(StaffData.self, Fixtures.staffDataWindowed)
        XCTAssertEqual(windowed.window, StaffDataWindow(days: 21, since: "2026-11-23"))
        XCTAssertEqual(windowed.attendanceCounts?.count, 3)
        XCTAssertEqual(windowed.attendanceCounts?.first(where: { $0.status == "absent" })?.count, 7)
    }

    @MainActor
    func testAttendanceTotalsComeFromTheServerWhenWindowed() throws {
        let store = StaffStore()
        store.data = try decode(StaffData.self, Fixtures.staffDataWindowed)
        let rows = store.attendanceByStudent["s1"] ?? []
        XCTAssertEqual(rows.count, 2, "only the window's rows are held")
        XCTAssertEqual(store.attendanceTotal("s1", "present", rows: rows), 58, "the total is the server's, not the two rows")
        XCTAssertEqual(store.attendanceTotal("s1", "late", rows: rows), 4)
        XCTAssertEqual(store.attendanceTotal("s1", "absent", rows: rows), 7)
        XCTAssertEqual(store.attendanceTotal("s1", "excused", rows: rows), 0, "a status the server did not count is none")
    }

    @MainActor
    func testAttendanceTotalsFallBackToRowsWithoutAWindow() throws {
        let store = StaffStore()
        store.data = try decode(StaffData.self, Fixtures.staffData)
        let rows = store.attendanceByStudent["s1"] ?? []
        XCTAssertEqual(store.attendanceTotal("s1", "absent", rows: rows), 1)
        XCTAssertEqual(store.attendanceTotal("s1", "present", rows: rows), 1, "counted from the rows")
        XCTAssertEqual(store.attendanceTotal("s1", "late", rows: rows), 0)
        store.data = try decode(StaffData.self, Fixtures.staffDataWindowed)
        store.data = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertEqual(store.attendanceTotal("s1", "present", rows: store.attendanceByStudent["s1"] ?? []), 1, "totals of an earlier window are not kept (that was 58)")
    }

    @MainActor
    func testStaffStoreIndexingAndSearch() throws {
        let store = StaffStore()
        store.data = try decode(StaffData.self, Fixtures.staffData)
        XCTAssertEqual(store.activeStudents.map { $0.id }, ["s1"])
        XCTAssertEqual(store.search("سارة").map { $0.id }, ["s1"])
        XCTAssertEqual(store.search("").count, 1)
        XCTAssertTrue(store.search("غير موجود").isEmpty)
        XCTAssertEqual(store.todayMarks("2026-12-10").count, 1)
        XCTAssertEqual(StaffFigures.dialable("0501234567"), "0501234567")
        XCTAssertEqual(StaffFigures.dialable(""), "")
        XCTAssertEqual(StaffFigures.dialable("12"), "")
    }
}
