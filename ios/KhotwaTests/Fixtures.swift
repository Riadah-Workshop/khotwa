import Foundation

/// Server answers as the website's API sends them (copied from the routes' code; see docs/IOS-APP.md for the list).
enum Fixtures {
    static let parentStatus = #"""
    {"students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
      "attendance":[{"id":"a1","date":"2026-12-10","status":"present"},{"id":"a2","date":"2026-12-09","status":"late"}],
      "cases":[{"id":"c1","type":"التأخر الصباحي","date":"2026-12-09T05:10:00.000Z","followStatus":"open","arrivalTime":"07:20","exitTime":""}],
      "attendanceCounts":{"present":10,"late":1},"caseCounts":{"التأخر الصباحي":1},
      "schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","key":"a3f9c19bb2ef:s1"}],
     "schoolCount":1,"updatedAt":"2026-12-10T10:00:00.000Z"}
    """#

    static let leaves = #"""
    {"today":"2026-12-10","daysAhead":30,"requests":[
      {"id":"r1","schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
       "date":"2026-12-14","reason":"موعد طبي","status":"pending","createdAt":"2026-12-10T08:00:00.000Z","decidedAt":"","note":""},
      {"id":"r2","schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول","classroom":"أ",
       "date":"2026-12-01","reason":"سفر","status":"approved","createdAt":"2026-11-28T08:00:00.000Z","decidedAt":"2026-11-29T08:00:00.000Z","note":"تمت الموافقة"}]}
    """#

    static let overview = #"""
    {"schoolName":"مدرسة أ","schoolCode":"A-01","from":"2026-11-11","to":"2026-12-10","students":412,"openFollowups":7,
     "grades":[{"name":"الصف الأول","value":120},{"name":"الصف الثاني","value":98}],
     "attendance":[{"name":"present","value":900},{"name":"late","value":60},{"name":"absent","value":40}],
     "categories":[{"name":"التأخر الصباحي","value":30}],
     "trend":[{"month":"2026-11","value":12},{"month":"2026-12","value":5}]}
    """#

    static let roll = #"""
    {"day":"2026-12-10","window":{"open":true,"closesAt":"10:00","minutesLeft":95},"officer":"مسؤول","school":"مدرسة أ",
     "classes":[{"grade":"الصف الأول","classroom":"أ","revision":2,"students":[
        {"id":"s1","name":"سارة","status":"present"},{"id":"s2","name":"منى","status":"unmarked"},{"id":"s3","name":"لينا","status":"absent"}]}],
     "counts":{"absent":1,"present":1,"late":0,"unmarked":1}}
    """#

    static let rollWrite = #"""
    {"ok":true,"revision":3,"students":[
        {"id":"s1","name":"سارة","status":"present"},{"id":"s2","name":"منى","status":"late"},{"id":"s3","name":"لينا","status":"absent"}],
     "counts":{"absent":1,"present":1,"late":1,"unmarked":0}}
    """#

    static let staffData = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"},
       {"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","guardian":"","phone":"","notes":"","active":0,"createdAt":"x","updatedAt":"x"}],
     "cases":[{"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-09T05:10:00.000Z","details":"","followStatus":"open","deletedAt":""},
              {"id":"c2","studentId":"s1","type":"الاستئذان","occurredAt":"2026-12-01T05:10:00.000Z","details":"","followStatus":"closed","deletedAt":"2026-12-02"}],
     "attendance":[{"id":"a1","roundId":"r","studentId":"s1","date":"2026-12-10","status":"absent"},
                   {"id":"a2","roundId":"r","studentId":"s1","date":"2026-12-09","status":"present"}],
     "settings":{},"contacts":[],"followups":[],"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    // The cafeteria and the inbox, copied from app/api/fushati/route.ts (parentBootstrap, menu, history) and app/api/inbox/route.ts.
    static let cafeBootstrap = #"""
    {"students":[{"schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول",
      "cafeteria":{"id":"c1c1c1c1-0000-4000-8000-000000000001","name":"مقصف المدرسة","bank_name":"البنك الأهلي","iban":"SA0380000000608010167519","beneficiary":"مؤسسة المقصف","active":1},
      "balanceMinor":1250,"dailyLimitMinor":300,"monthlyLimitMinor":0,"allowedItemIds":["i1"],"active":1,"todaySpentMinor":150,"monthSpentMinor":2200}]}
    """#

    static let cafeMenu = #"""
    {"menu":[{"id":"i1","name":"ساندوتش جبن","category":"وجبات","price_minor":350,"available":1},{"id":"i2","name":"عصير","category":"مشروبات","price_minor":200,"available":1}]}
    """#

    static let cafeHistory = #"""
    {"ledger":[{"entry_type":"purchase","description":"شراء: عصير","amount_minor":-200,"created_at":"2026-12-10T08:15:00.000Z"},
               {"entry_type":"topup","description":"شحن رصيد","amount_minor":5000,"created_at":"2026-12-09T21:30:00.000Z"}],
     "transfers":[{"id":"t1","amount_minor":5000,"status":"approved","bank_reference":"REF12345","created_at":"2026-12-09T20:00:00.000Z","review_note":""},
                  {"id":"t2","amount_minor":2000,"status":"pending","bank_reference":"REF99999","created_at":"2026-12-10T07:00:00.000Z","review_note":""}],
     "alerts":[{"id":"al1","day_key":"2026-12-08","detail":"x","created_at":"2026-12-08T09:00:00.000Z"}]}
    """#

    static let inboxList = #"""
    {"items":[{"id":"n1","kind":"student","category":"late","priority":"important","title":"تأخر صباحي","preview":"وصل ابنك متأخرًا اليوم","studentName":"سارة أحمد","schoolName":"مدرسة أ","createdAt":"2026-12-10T05:00:00.000Z","read":false},
              {"id":"n2","kind":"announcement","category":"event","priority":"normal","title":"حفل اليوم الوطني","preview":"","studentName":"","schoolName":"","createdAt":"2026-12-09T05:00:00.000Z","read":true}],
     "unread":1}
    """#

    static let inboxDetail = #"""
    {"item":{"id":"n1","kind":"student","category":"late","priority":"important","title":"تأخر صباحي","preview":"وصل","body":"وصل ابنك متأخرًا اليوم الساعة 7:20.","studentName":"سارة أحمد","schoolName":"مدرسة أ","createdAt":"2026-12-10T05:00:00.000Z","read":false,"expiresAt":""},"withdrawn":false}
    """#

    static func ready(role: String, name: String = "اسم", school: String = "مدرسة أ", tail: String = "") -> String {
        #"{"status":"ready","account":{"role":"\#(role)","name":"\#(name)","school":"\#(school)","phoneTail":"\#(tail)"}}"#
    }

    static let choose = #"""
    {"status":"choose","accounts":[
      {"index":0,"role":"deputy","label":"وكيل شؤون الطلاب","labelEn":"Student Affairs Agent","school":"مدرسة أ","name":"وكيل","phoneTail":""},
      {"index":1,"role":"parent","label":"ولي أمر","labelEn":"Parent","school":"","name":"","phoneTail":"567"}]}
    """#

    static let unsupported = #"{"status":"unsupported","role":"main_admin"}"#
}
