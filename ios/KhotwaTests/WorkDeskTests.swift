import XCTest
@testable import Khotwa

// The shared fixture of the desk and the harvest. scripts/test-ios-app.mjs reads both blocks from this file, runs the fixture through the website's
// buildWorkDesk and buildHarvest, and checks that the answers are the ones below; these tests check that the app gives the same.
private let deskFixtureJSON = #"""
{
 "data": {
  "students": [
   {
    "id": "s1",
    "name": "حسن",
    "grade": "الأول",
    "classroom": "أ",
    "guardian": "",
    "phone": "0501234567",
    "active": 1,
    "notes": ""
   },
   {
    "id": "s2",
    "name": "بدر",
    "grade": "الأول",
    "classroom": "أ",
    "guardian": "",
    "phone": "",
    "active": 1,
    "notes": ""
   },
   {
    "id": "s3",
    "name": "خالد",
    "grade": "الثاني",
    "classroom": "ب",
    "guardian": "",
    "phone": "٠٥٠١٢٣٤٥٦٧٨",
    "active": 1,
    "notes": ""
   },
   {
    "id": "s4",
    "name": "سالم",
    "grade": "الأول",
    "classroom": "أ",
    "guardian": "",
    "phone": "+966 50 123 4567",
    "active": 1,
    "notes": ""
   }
  ],
  "cases": [
   {
    "id": "c1",
    "studentId": "s1",
    "type": "الاستئذان",
    "occurredAt": "2026-12-15T05:00:00.000Z",
    "followStatus": "open",
    "details": "خرج مبكرًا",
    "deletedAt": "",
    "extra": "{}",
    "action": "تنبيه",
    "outcome": "",
    "revision": 2,
    "actor": "الوكيل",
    "createdAt": "2026-12-15T05:01:00.000Z"
   },
   {
    "id": "c2",
    "studentId": "s2",
    "type": "التأخر الصباحي",
    "occurredAt": "2026-12-15T04:00:00.000Z",
    "followStatus": "none",
    "details": "تأخر",
    "deletedAt": "",
    "extra": "{}",
    "action": "",
    "outcome": "",
    "revision": 1,
    "actor": "المعاون",
    "createdAt": "2026-12-15T04:01:00.000Z"
   },
   {
    "id": "c3",
    "studentId": "s3",
    "type": "الملاحظات",
    "occurredAt": "2026-12-14T06:00:00.000Z",
    "followStatus": "open",
    "details": "ملاحظة",
    "deletedAt": "",
    "extra": "{}",
    "action": "",
    "outcome": "",
    "revision": 1,
    "actor": "الوكيل",
    "createdAt": "2026-12-14T06:01:00.000Z"
   },
   {
    "id": "c4",
    "studentId": "s4",
    "type": "الاستئذان",
    "occurredAt": "2026-12-15T06:30:00.000Z",
    "followStatus": "done",
    "details": "تم",
    "deletedAt": "",
    "extra": "{}",
    "action": "",
    "outcome": "",
    "revision": 3,
    "actor": "الوكيل",
    "createdAt": "2026-12-15T06:31:00.000Z"
   },
   {
    "id": "c5",
    "studentId": "s1",
    "type": "السلوك الإيجابي",
    "occurredAt": "2026-12-15T03:30:00.000Z",
    "followStatus": "none",
    "details": "مشاركة",
    "deletedAt": "",
    "extra": "{}",
    "action": "",
    "outcome": "",
    "revision": 1,
    "actor": "الوكيل",
    "createdAt": "2026-12-15T03:31:00.000Z"
   },
   {
    "id": "c6",
    "studentId": "s2",
    "type": "الاستئذان",
    "occurredAt": "2026-12-15T03:00:00.000Z",
    "followStatus": "open",
    "details": "محذوفة",
    "deletedAt": "2026-12-15T03:10:00.000Z",
    "extra": "{}",
    "action": "",
    "outcome": "",
    "revision": 1,
    "actor": "الوكيل",
    "createdAt": "2026-12-15T03:01:00.000Z"
   }
  ],
  "contacts": [
   {
    "id": "k1",
    "caseId": "c5",
    "studentId": "s1",
    "status": "sent",
    "message": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T07:00:00.000Z"
   },
   {
    "id": "k2",
    "caseId": "c1",
    "studentId": "s1",
    "status": "draft",
    "message": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T07:10:00.000Z"
   },
   {
    "id": "k3",
    "caseId": "c5",
    "studentId": "s1",
    "status": "sent",
    "message": "",
    "actor": "المعاون",
    "createdAt": "2026-12-15T07:20:00.000Z"
   }
  ],
  "followups": [
   {
    "id": "f1",
    "caseId": "c4",
    "status": "done",
    "outcome": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T08:00:00.000Z"
   },
   {
    "id": "f2",
    "caseId": "c1",
    "status": "open",
    "outcome": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-14T08:00:00.000Z"
   },
   {
    "id": "f3",
    "caseId": "c3",
    "status": "done",
    "outcome": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-14T09:00:00.000Z"
   },
   {
    "id": "f4",
    "caseId": "c3",
    "status": "open",
    "outcome": "",
    "actor": "الوكيل",
    "createdAt": "2026-12-14T10:00:00.000Z"
   }
  ],
  "attendance": [
   {
    "id": "a1",
    "studentId": "s2",
    "date": "2026-12-15",
    "status": "absent",
    "name": "بدر",
    "grade": "الأول",
    "classroom": "أ",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-15T05:30:00.000Z",
    "roundId": "r4"
   },
   {
    "id": "a2",
    "studentId": "s4",
    "date": "2026-12-15",
    "status": "absent",
    "name": "سالم",
    "grade": "الأول",
    "classroom": "أ",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-15T05:40:00.000Z",
    "roundId": "r4"
   },
   {
    "id": "a3",
    "studentId": "s1",
    "date": "2026-12-15",
    "status": "present",
    "name": "حسن",
    "grade": "الأول",
    "classroom": "أ",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-15T05:35:00.000Z",
    "roundId": "r4"
   },
   {
    "id": "b1",
    "studentId": "s3",
    "date": "2026-12-10",
    "status": "absent",
    "name": "خالد",
    "grade": "الثاني",
    "classroom": "ب",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-10T05:00:00.000Z",
    "roundId": "r1"
   },
   {
    "id": "b2",
    "studentId": "s3",
    "date": "2026-12-13",
    "status": "absent",
    "name": "خالد",
    "grade": "الثاني",
    "classroom": "ب",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-13T05:00:00.000Z",
    "roundId": "r2"
   },
   {
    "id": "b3",
    "studentId": "s3",
    "date": "2026-12-14",
    "status": "absent",
    "name": "خالد",
    "grade": "الثاني",
    "classroom": "ب",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-14T05:00:00.000Z",
    "roundId": "r3"
   }
  ],
  "attendanceRounds": [
   {
    "id": "r1",
    "date": "2026-12-10",
    "grade": "الثاني",
    "classroom": "ب",
    "revision": 1,
    "completed": 1,
    "total": 3,
    "actor": "الوكيل",
    "savedAt": "2026-12-10T06:00:00.000Z"
   },
   {
    "id": "r2",
    "date": "2026-12-13",
    "grade": "الثاني",
    "classroom": "ب",
    "revision": 1,
    "completed": 1,
    "total": 3,
    "actor": "الوكيل",
    "savedAt": "2026-12-13T06:00:00.000Z"
   },
   {
    "id": "r3",
    "date": "2026-12-14",
    "grade": "الثاني",
    "classroom": "ب",
    "revision": 1,
    "completed": 1,
    "total": 3,
    "actor": "الوكيل",
    "savedAt": "2026-12-14T06:00:00.000Z"
   },
   {
    "id": "r4",
    "date": "2026-12-15",
    "grade": "الأول",
    "classroom": "أ",
    "revision": 1,
    "completed": 1,
    "total": 3,
    "actor": "الوكيل",
    "savedAt": "2026-12-15T06:00:00.000Z"
   }
  ],
  "absenceEvents": [
   {
    "id": "e1",
    "studentId": "s4",
    "kind": "attendance-notification-sent",
    "notes": "{\"attendanceId\":\"a2\",\"date\":\"2026-12-15\"}",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T07:30:00.000Z"
   },
   {
    "id": "e2",
    "studentId": "s2",
    "kind": "attendance-notification-sent",
    "notes": "{\"attendanceId\":\"a1\",\"date\":\"2026-12-14\"}",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T07:40:00.000Z"
   },
   {
    "id": "e3",
    "studentId": "s1",
    "kind": "attendance-notification-sent",
    "notes": "ليست JSON",
    "actor": "الوكيل",
    "createdAt": "2026-12-15T07:50:00.000Z"
   }
  ],
  "absenceFollowups": [
   {
    "studentId": "s3",
    "status": "open",
    "totalCount": 3,
    "lastAbsent": "2026-12-14",
    "contactStatus": "none",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-14T07:00:00.000Z"
   },
   {
    "studentId": "s1",
    "status": "open",
    "totalCount": 1,
    "lastAbsent": "2026-12-11",
    "contactStatus": "none",
    "notes": "",
    "actor": "الوكيل",
    "updatedAt": "2026-12-11T07:00:00.000Z"
   },
   {
    "studentId": "s2",
    "status": "done",
    "totalCount": 1,
    "lastAbsent": "2026-12-09",
    "contactStatus": "sent",
    "notes": "",
    "actor": "المعاون",
    "updatedAt": "2026-12-15T06:00:00.000Z"
   }
  ]
 },
 "messages": [
  {
   "id": "m1",
   "studentName": "ابن فلان",
   "teacherName": "",
   "kind": "استفسار",
   "details": "سؤال عن الدوام",
   "status": "new",
   "createdAt": "2026-12-15T03:00:00.000Z"
  },
  {
   "id": "m2",
   "studentName": "ابن آخر",
   "teacherName": "أ. محمد",
   "kind": "شكر لمعلم",
   "details": "",
   "status": "processing",
   "createdAt": "2026-12-14T03:00:00.000Z"
  },
  {
   "id": "m3",
   "studentName": "ثالث",
   "teacherName": "",
   "kind": "شكوى",
   "details": "تمت",
   "status": "done",
   "createdAt": "2026-12-13T03:00:00.000Z"
  },
  {
   "id": "m4",
   "studentName": "رابع",
   "teacherName": "أ. سعد",
   "kind": "اترك أثرًا",
   "details": "",
   "status": "new",
   "createdAt": "2026-12-15T02:00:00.000Z"
  }
 ],
 "events": [
  {
   "id": "v1",
   "messageId": "m3",
   "status": "done",
   "at": "2026-12-15T08:30:00.000Z",
   "actor": "الوكيل"
  },
  {
   "id": "v2",
   "messageId": "m1",
   "kind": "reply-sent",
   "status": "new",
   "at": "2026-12-15T08:40:00.000Z",
   "actor": "الوكيل"
  },
  {
   "id": "v3",
   "messageId": "m3",
   "kind": "update",
   "status": "processing",
   "at": "2026-12-14T08:30:00.000Z",
   "actor": "المعاون"
  },
  {
   "id": "v4",
   "messageId": "zz",
   "status": "done",
   "at": "2026-12-15T08:50:00.000Z",
   "actor": "الوكيل"
  }
 ],
 "trips": [
  {
   "id": "t1",
   "title": "رحلة المتحف",
   "executionStatus": "completed",
   "actualDate": "2026-12-15",
   "completedAt": "2026-12-15T08:00:00.000Z",
   "completedBy": "الوكيل"
  },
  {
   "id": "t2",
   "title": "نشاط مخطط",
   "executionStatus": "planning",
   "actualDate": "",
   "completedAt": "",
   "completedBy": ""
  },
  {
   "id": "t3",
   "title": "نشاط أمس",
   "executionStatus": "completed",
   "actualDate": "2026-12-14",
   "completedAt": "2026-12-14T08:00:00.000Z",
   "completedBy": "المعاون"
  }
 ]
}
"""#

private let deskExpectedJSON = #"""
{
 "desk": [
  "message:m2|thanks|ابن آخر|كلمة تقدير إلى أ. محمد|2026-12-14T03:00:00.000Z|false",
  "follow:c3|follow|خالد|الملاحظات • ملاحظة|2026-12-14T06:00:00.000Z|false",
  "absence-follow:s3|absence-follow|خالد|إجمالي الغياب: 3 • آخر غياب: 2026-12-14|2026-12-14T07:00:00.000Z|false",
  "message:m4|thanks|رابع|كلمة تقدير إلى أ. سعد|2026-12-15T02:00:00.000Z|false",
  "message:m1|message|ابن فلان|استفسار • سؤال عن الدوام|2026-12-15T03:00:00.000Z|false",
  "case-notify:c2|case-notify|بدر|التأخر الصباحي|2026-12-15T04:00:00.000Z|true",
  "case-notify:c1|case-notify|حسن|الاستئذان|2026-12-15T05:00:00.000Z|false",
  "follow:c1|follow|حسن|الاستئذان • خرج مبكرًا|2026-12-15T05:00:00.000Z|false",
  "absence-notify:a1|absence-notify|بدر|الأول / أ • غياب اليوم|2026-12-15T05:30:00.000Z|true"
 ],
 "completed": 6,
 "today": "2026-12-15",
 "counts": {
  "message": 1,
  "thanks": 2,
  "follow": 2,
  "case-notify": 2,
  "absence-notify": 1,
  "absence-follow": 1
 },
 "harvestToday": [
  "activity:t1|activities|2026-12-15T12:00:00Z|الوكيل||رحلة المتحف",
  "message:m3|messages|2026-12-15T08:30:00.000Z|الوكيل||معالجة رسالة ولي أمر",
  "follow:c4|followups|2026-12-15T08:00:00.000Z|الوكيل|s4|إغلاق متابعة الاستئذان",
  "notify-attendance:a2|notifications|2026-12-15T07:30:00.000Z|الوكيل|s4|إرسال إشعار غياب مؤكّد يدويًا",
  "notify-case:c5|notifications|2026-12-15T07:20:00.000Z|المعاون|s1|إرسال إشعار حالة مؤكّد يدويًا",
  "case:c4|cases|2026-12-15T06:31:00.000Z|الوكيل|s4|الاستئذان",
  "absence-follow:s2|absenceFollowups|2026-12-15T06:00:00.000Z|المعاون|s2|إغلاق متابعة غياب",
  "round:r4|rounds|2026-12-15T06:00:00.000Z|الوكيل||حصر الأول / أ • 2026-12-15",
  "case:c1|cases|2026-12-15T05:01:00.000Z|الوكيل|s1|الاستئذان",
  "case:c2|cases|2026-12-15T04:01:00.000Z|المعاون|s2|التأخر الصباحي",
  "case:c5|cases|2026-12-15T03:31:00.000Z|الوكيل|s1|السلوك الإيجابي"
 ],
 "harvestWeek": [
  "activity:t1|activities|2026-12-15T12:00:00Z|الوكيل||رحلة المتحف",
  "message:m3|messages|2026-12-15T08:30:00.000Z|الوكيل||معالجة رسالة ولي أمر",
  "follow:c4|followups|2026-12-15T08:00:00.000Z|الوكيل|s4|إغلاق متابعة الاستئذان",
  "notify-attendance:a2|notifications|2026-12-15T07:30:00.000Z|الوكيل|s4|إرسال إشعار غياب مؤكّد يدويًا",
  "notify-case:c5|notifications|2026-12-15T07:20:00.000Z|المعاون|s1|إرسال إشعار حالة مؤكّد يدويًا",
  "case:c4|cases|2026-12-15T06:31:00.000Z|الوكيل|s4|الاستئذان",
  "absence-follow:s2|absenceFollowups|2026-12-15T06:00:00.000Z|المعاون|s2|إغلاق متابعة غياب",
  "round:r4|rounds|2026-12-15T06:00:00.000Z|الوكيل||حصر الأول / أ • 2026-12-15",
  "case:c1|cases|2026-12-15T05:01:00.000Z|الوكيل|s1|الاستئذان",
  "case:c2|cases|2026-12-15T04:01:00.000Z|المعاون|s2|التأخر الصباحي",
  "case:c5|cases|2026-12-15T03:31:00.000Z|الوكيل|s1|السلوك الإيجابي",
  "activity:t3|activities|2026-12-14T12:00:00Z|المعاون||نشاط أمس",
  "case:c3|cases|2026-12-14T06:01:00.000Z|الوكيل|s3|الملاحظات",
  "round:r3|rounds|2026-12-14T06:00:00.000Z|الوكيل||حصر الثاني / ب • 2026-12-14",
  "round:r2|rounds|2026-12-13T06:00:00.000Z|الوكيل||حصر الثاني / ب • 2026-12-13"
 ],
 "harvestCounts": {
  "today": {
   "cases": 4,
   "messages": 1,
   "followups": 1,
   "rounds": 1,
   "notifications": 2,
   "absenceFollowups": 1,
   "activities": 1
  },
  "week": {
   "cases": 5,
   "messages": 1,
   "followups": 1,
   "rounds": 3,
   "notifications": 2,
   "absenceFollowups": 1,
   "activities": 2
  }
 },
 "ranges": [
  {
   "now": "2026-12-15T09:00:00Z",
   "today": {
    "from": "2026-12-15",
    "to": "2026-12-15"
   },
   "week": {
    "from": "2026-12-13",
    "to": "2026-12-15"
   }
  },
  {
   "now": "2026-12-13T09:00:00Z",
   "today": {
    "from": "2026-12-13",
    "to": "2026-12-13"
   },
   "week": {
    "from": "2026-12-13",
    "to": "2026-12-13"
   }
  },
  {
   "now": "2026-12-19T09:00:00Z",
   "today": {
    "from": "2026-12-19",
    "to": "2026-12-19"
   },
   "week": {
    "from": "2026-12-13",
    "to": "2026-12-19"
   }
  },
  {
   "now": "2026-12-12T21:30:00Z",
   "today": {
    "from": "2026-12-13",
    "to": "2026-12-13"
   },
   "week": {
    "from": "2026-12-13",
    "to": "2026-12-13"
   }
  },
  {
   "now": "2026-12-16T20:59:00Z",
   "today": {
    "from": "2026-12-16",
    "to": "2026-12-16"
   },
   "week": {
    "from": "2026-12-13",
    "to": "2026-12-16"
   }
  }
 ]
}
"""#

private struct DeskFixture: Decodable {
    let data: StaffData
    let messages: [DeskMessage]
    let events: [DeskMessageEvent]
    let trips: [HarvestTrip]
}

private struct DeskSpan: Decodable, Equatable {
    let from: String
    let to: String
}

private struct DeskRangeRow: Decodable {
    let now: String
    let today: DeskSpan
    let week: DeskSpan
}

private struct DeskExpected: Decodable {
    let desk: [String]
    let completed: Int
    let today: String
    let counts: [String: Int]
    let harvestToday: [String]
    let harvestWeek: [String]
    let harvestCounts: [String: [String: Int]]
    let ranges: [DeskRangeRow]
}

/// «وش عندي اليوم؟» and «الحصاد»: the website's answers for the same data.
@MainActor
final class WorkDeskTests: XCTestCase {
    private func fixture() throws -> (DeskFixture, DeskExpected, Date) {
        let given = try JSONDecoder().decode(DeskFixture.self, from: Data(deskFixtureJSON.utf8))
        let expected = try JSONDecoder().decode(DeskExpected.self, from: Data(deskExpectedJSON.utf8))
        let now = try XCTUnwrap(DateText.instant(fromISO: "2026-12-15T09:00:00Z"))
        return (given, expected, now)
    }

    private func line(_ task: DeskTask) -> String {
        "\(task.id)|\(task.kind.rawValue)|\(task.title)|\(task.detail)|\(task.at)|\(task.phoneMissing)"
    }

    private func line(_ item: HarvestEvidence) -> String {
        "\(item.id)|\(item.kind.rawValue)|\(item.at)|\(item.actor)|\(item.studentId ?? "")|\(item.label)"
    }

    func testTheDeskListsTheWebsitesTasksInTheWebsitesOrder() throws {
        let (given, expected, now) = try fixture()
        let result = WorkDesk.build(given.data, messages: given.messages, events: given.events, now: now)
        XCTAssertEqual(result.tasks.map { line($0) }, expected.desk)
        XCTAssertEqual(result.completed, expected.completed)
        XCTAssertEqual(result.today, expected.today)
        for kind in DeskKind.allCases { XCTAssertEqual(result.count(kind), expected.counts[kind.rawValue], kind.rawValue) }
    }

    func testTheHarvestListsTheWebsitesRecordsForTheDayAndTheWeek() throws {
        let (given, expected, now) = try fixture()
        let today = Harvest.range(week: false, now: now)
        let week = Harvest.range(week: true, now: now)
        let one = Harvest.build(given.data, trips: given.trips, messages: given.messages, events: given.events, from: today.from, to: today.to)
        let seven = Harvest.build(given.data, trips: given.trips, messages: given.messages, events: given.events, from: week.from, to: week.to)
        XCTAssertEqual(one.evidence.map { line($0) }, expected.harvestToday)
        XCTAssertEqual(seven.evidence.map { line($0) }, expected.harvestWeek)
        for kind in HarvestKind.allCases {
            XCTAssertEqual(one.count(kind), expected.harvestCounts["today"]?[kind.rawValue], "today " + kind.rawValue)
            XCTAssertEqual(seven.count(kind), expected.harvestCounts["week"]?[kind.rawValue], "week " + kind.rawValue)
        }
    }

    func testTheWeekStartsOnSundayInRiyadh() throws {
        let (_, expected, _) = try fixture()
        XCTAssertEqual(expected.ranges.count, 5)
        for row in expected.ranges {
            let now = try XCTUnwrap(DateText.instant(fromISO: row.now))
            let today = Harvest.range(week: false, now: now)
            let week = Harvest.range(week: true, now: now)
            XCTAssertEqual(DeskSpan(from: today.from, to: today.to), row.today, row.now)
            XCTAssertEqual(DeskSpan(from: week.from, to: week.to), row.week, row.now)
        }
    }

    func testAnAbsentTodayWhoseNoticeWasConfirmedIsNotWaiting() throws {
        let (given, _, now) = try fixture()
        let ids = WorkDesk.build(given.data, messages: [], events: [], now: now).tasks.map { $0.id }
        XCTAssertTrue(ids.contains("absence-notify:a1"))
        XCTAssertFalse(ids.contains("absence-notify:a2"), "a2 has a «sent» notice for its day")
        XCTAssertFalse(ids.contains("follow:c6"), "a deleted case never waits")
        XCTAssertFalse(ids.contains("absence-follow:s1"), "not three days in a row, not ten in all")
    }

    func testWithoutMessagesThereAreNoMessageTasksAndNoMessageAchievements() throws {
        let (given, _, now) = try fixture()
        let result = WorkDesk.build(given.data, messages: [], events: [], now: now)
        XCTAssertEqual(result.count(.message), 0)
        XCTAssertEqual(result.count(.thanks), 0)
        XCTAssertFalse(result.tasks.contains { $0.id.hasPrefix("message:") })
    }

    func testTheNumberRuleIsTheWebsites() {
        XCTAssertTrue(WorkDesk.phoneReady("0501234567"))
        XCTAssertTrue(WorkDesk.phoneReady("+966 50 123 4567"))
        XCTAssertTrue(WorkDesk.phoneReady("00966501234567"))
        XCTAssertFalse(WorkDesk.phoneReady(""))
        XCTAssertFalse(WorkDesk.phoneReady(nil))
        XCTAssertFalse(WorkDesk.phoneReady("٠٥٠١٢٣٤٥٦٧٨"), "Arabic digits are not counted, as on the website")
        XCTAssertFalse(WorkDesk.phoneReady("12345"))
    }

    func testTheDayOfATimeIsRiyadhsAndATextThatIsNotATimeIsNoDay() {
        XCTAssertEqual(WorkDesk.day("2026-12-15T21:30:00.000Z"), "2026-12-16")
        XCTAssertEqual(WorkDesk.day("2026-12-15T05:00:00Z"), "2026-12-15")
        XCTAssertEqual(WorkDesk.day("غير وقت"), "")
        XCTAssertEqual(WorkDesk.day(nil), "")
    }

    func testEveryGroupAndKindHasWordsInBothLanguages() {
        let arabic = TestLanguage.make(.ar, for: self)
        let english = TestLanguage.make(.en, for: self)
        for kind in DeskKind.allCases { XCTAssertNotEqual(kind.name(arabic), kind.name(english), kind.rawValue) }
        for kind in HarvestKind.allCases { XCTAssertNotEqual(kind.name(arabic), kind.name(english), kind.rawValue) }
        XCTAssertEqual(DeskKind.allCases.count, 6)
        XCTAssertEqual(HarvestKind.allCases.count, 7)
        XCTAssertEqual(DeskWords.ui(english)("غياب اليوم"), "Absent today")
        XCTAssertEqual(DeskWords.ui(arabic)("غياب اليوم"), "غياب اليوم")
    }
}
