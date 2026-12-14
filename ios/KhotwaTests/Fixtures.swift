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
    {"now":"2026-12-10T10:00:00.000Z","today":"2026-12-10","earliest":"2026-12-10","daysAhead":30,
     "schools":{"a3f9c19bb2ef":{"start":"08:00","end":"12:30","open":false,"why":"after","holiday":"","holidayEn":"","opensDay":"2026-12-13","opensAt":"08:00"}},
     "holidays":[{"name":"إجازة منتصف العام الدراسي","nameEn":"Mid-year break","start":"2027-01-08","end":"2027-01-16"}],"requests":[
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

    // GET /api/data?days=21: only the recent marks (and every older absent one), with each student's totals and the window.
    static let staffDataWindowed = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"}],
     "cases":[],
     "attendance":[{"id":"a1","roundId":"r","studentId":"s1","date":"2026-12-10","status":"absent"},
                   {"id":"a2","roundId":"r","studentId":"s1","date":"2026-12-09","status":"present"}],
     "attendanceCounts":[{"studentId":"s1","status":"present","count":58},{"studentId":"s1","status":"late","count":4},{"studentId":"s1","status":"absent","count":7}],
     "window":{"days":21,"since":"2026-11-23","counts":"attendanceCounts holds every mark ever saved, by student and status"},
     "settings":{},"contacts":[],"followups":[],"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    // Student Affairs with cases, contacts and settings, shaped like GET /api/data (drizzle camelCase rows).
    static let staffCases = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","notes":"","active":1,"createdAt":"x","updatedAt":"x"},
       {"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","guardian":"","phone":"123","notes":"","active":1,"createdAt":"x","updatedAt":"x"}],
     "cases":[
       {"id":"c1","studentId":"s1","type":"التأخر الصباحي","occurredAt":"2026-12-09T04:20:00.000Z","details":"سبب التأخر: ازدحام الطريق • وقت الوصول: 07:20","action":"تسجيل التأخر والسماح للطالب بالدخول إلى الفصل","extra":"{\"reason\":\"ازدحام الطريق\",\"arrivalTime\":\"07:20\",\"schoolStartTime\":\"07:15\",\"durationMinutes\":\"5\",\"studentName\":\"سارة أحمد\"}","revision":1,"followStatus":"open","outcome":"","actor":"وكيل","createdAt":"2026-12-09T04:25:00.000Z","deletedAt":""},
       {"id":"c2","studentId":"s2","type":"الملاحظات","occurredAt":"2026-12-10T05:00:00.000Z","details":"ملاحظة على الدفتر","action":"توجيه","extra":"{}","revision":3,"followStatus":"done","outcome":"تمت المعالجة","actor":"وكيل","createdAt":"2026-12-10T05:05:00.000Z","deletedAt":""},
       {"id":"c3","studentId":"s1","type":"الاستئذان","occurredAt":"2026-12-01T05:10:00.000Z","details":"x","action":"y","extra":"{}","revision":1,"followStatus":"none","outcome":"","actor":"وكيل","createdAt":"x","deletedAt":"2026-12-02T00:00:00.000Z"}],
     "contacts":[
       {"id":"k1","caseId":"c2","studentId":"s2","status":"opened","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-10T06:00:00.000Z"},
       {"id":"k2","caseId":"c2","studentId":"s2","status":"sent","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-10T06:05:00.000Z"},
       {"id":"k3","caseId":"c1","studentId":"s1","status":"opened","message":"m","actor":"وكيل","actorId":"u","createdAt":"2026-12-09T05:00:00.000Z"}],
     "followups":[{"id":"f1","caseId":"c2","status":"done","outcome":"تمت المعالجة","actor":"وكيل","createdAt":"2026-12-10T07:00:00.000Z"}],
     "settings":{"school":"مدرسة النور","schoolStartTime":"07:30"},
     "attendance":[],"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    // Attendance as GET /api/data sends it: two classes, one approved round on 2026-12-10, a student who joined the class afterwards, notices.
    static let staffAttendance = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","active":1},
       {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1},
       {"id":"s3","name":"ليلى سعد","grade":"الأول","classroom":"ب","guardian":"سعد","phone":"0507654321","active":1},
       {"id":"s4","name":"نورة علي","grade":"الثاني","classroom":"أ","guardian":"","phone":"","active":0},
       {"id":"s5","name":"هند عمر","grade":"الأول","classroom":"أ","guardian":"","phone":"0501112222","active":1}],
     "cases":[],
     "attendanceRounds":[
       {"id":"[\"2026-12-10\",\"الأول\",\"أ\"]","date":"2026-12-10","grade":"الأول","classroom":"أ","revision":2,"completed":1,"total":2,"actor":"وكيل","actorId":"u","savedAt":"2026-12-10T05:00:00.000Z","commitToken":"t"},
       {"id":"[\"2026-12-09\",\"الأول\",\"ب\"]","date":"2026-12-09","grade":"الأول","classroom":"ب","revision":1,"completed":1,"total":1,"actor":"وكيل","actorId":"u","savedAt":"2026-12-09T05:00:00.000Z","commitToken":"t"}],
     "attendance":[
       {"id":"2026-12-10:s1","roundId":"[\"2026-12-10\",\"الأول\",\"أ\"]","studentId":"s1","date":"2026-12-10","name":"سارة أحمد","grade":"الأول","classroom":"أ","status":"absent","notes":"مريضة","actor":"وكيل","actorId":"u","updatedAt":"2026-12-10T05:00:00.000Z"},
       {"id":"2026-12-10:s2","roundId":"[\"2026-12-10\",\"الأول\",\"أ\"]","studentId":"s2","date":"2026-12-10","name":"منى خالد","grade":"الأول","classroom":"أ","status":"present","notes":"","actor":"وكيل","actorId":"u","updatedAt":"2026-12-10T05:00:00.000Z"},
       {"id":"2026-12-09:s3","roundId":"[\"2026-12-09\",\"الأول\",\"ب\"]","studentId":"s3","date":"2026-12-09","name":"ليلى سعد","grade":"الأول","classroom":"ب","status":"absent","notes":"","actor":"وكيل","actorId":"u","updatedAt":"2026-12-09T05:00:00.000Z"}],
     "absenceEvents":[
       {"id":"e1","studentId":"s1","kind":"attendance-notification-opened","notes":"{\"attendanceId\":\"2026-12-10:s1\",\"date\":\"2026-12-10\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-10T06:00:00.000Z"},
       {"id":"e2","studentId":"s1","kind":"attendance-notification-sent","notes":"{\"attendanceId\":\"2026-12-10:s1\",\"date\":\"2026-12-10\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-10T06:05:00.000Z"},
       {"id":"e3","studentId":"s3","kind":"attendance-notification-opened","notes":"{\"attendanceId\":\"2026-12-09:s3\",\"date\":\"2026-12-09\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-09T06:00:00.000Z"},
       {"id":"e4","studentId":"s3","kind":"attendance-notification-sent","notes":"{\"attendanceId\":\"2026-12-01:s3\",\"date\":\"2026-12-01\",\"message\":\"m\"}","actor":"وكيل","createdAt":"2026-12-09T07:00:00.000Z"},
       {"id":"e5","studentId":"s3","kind":"update","notes":"x","actor":"وكيل","createdAt":"2026-12-09T08:00:00.000Z"}],
     "contacts":[],"followups":[],"settings":{"school":"مدرسة النور","deputy":"أ. خالد"},"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    // Repeated-absence follow-ups as GET /api/data sends them: two students, one open with WhatsApp opened, one closed.
    static let staffFollowUps = #"""
    {"students":[
       {"id":"s1","name":"سارة أحمد","grade":"الأول","classroom":"أ","guardian":"أحمد","phone":"0501234567","active":1},
       {"id":"s2","name":"منى خالد","grade":"الأول","classroom":"أ","guardian":"","phone":"","active":1}],
     "cases":[],"attendance":[],"attendanceRounds":[],
     "absenceFollowups":[
       {"studentId":"s1","status":"open","totalCount":4,"lastAbsent":"2026-12-10","contactStatus":"opened","notes":"","actor":"وكيل","updatedAt":"2026-12-10T06:00:00.000Z"},
       {"studentId":"s2","status":"done","totalCount":10,"lastAbsent":"2026-11-20","contactStatus":"sent","notes":"تمت المعالجة","actor":"وكيل","updatedAt":"2026-11-21T06:00:00.000Z"}],
     "absenceEvents":[
       {"id":"e1","studentId":"s1","kind":"opened","notes":"فتح رسالة واتساب لمتابعة الغياب؛ الإرسال يتم يدويًا.","actor":"وكيل","createdAt":"2026-12-10T06:00:00.000Z"},
       {"id":"e2","studentId":"s1","kind":"attendance-notification-sent","notes":"{}","actor":"وكيل","createdAt":"2026-12-10T07:00:00.000Z"},
       {"id":"e3","studentId":"s1","kind":"update","notes":"تواصلت مع ولي الأمر","actor":"وكيل","createdAt":"2026-12-10T08:00:00.000Z"}],
     "settings":{"school":"مدرسة النور"},"user":{"name":"وكيل","email":"x@y.z"}}
    """#

    // Leave requests as GET /api/leave sends them to Student Affairs: one waiting, one approved with a note.
    static let staffLeaves = #"""
    {"counts":{"pending":2,"approved":1,"declined":0,"cancelled":1},
     "requests":[
       {"id":"l1","studentId":"s1","studentName":"سارة أحمد","grade":"الأول","classroom":"أ","phone":"0501234567","date":"2026-12-14","reason":"موعد طبي","status":"pending","createdAt":"2026-12-11T05:00:00.000Z","decidedAt":"","decidedBy":"","note":""},
       {"id":"l2","studentId":"s2","studentName":"منى خالد","grade":"الأول","classroom":"أ","phone":"","date":"2026-12-10","reason":"سفر","status":"approved","createdAt":"2026-12-09T05:00:00.000Z","decidedAt":"2026-12-10T06:00:00.000Z","decidedBy":"وكيل","note":"بالسلامة"}]}
    """#

    // The report setup and a detailed report, shaped like GET /api/attendance-report.
    static let reportSetup = #"""
    {"today":"2026-12-11","calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2026-11-15"},{"from":"2026-11-16","to":"2027-03-01"},{"from":"2027-03-02","to":"2027-07-31"}]},"custom":false,"stale":false,"grades":[{"grade":"الصف الأول","classes":["أ","ب"]},{"grade":"الصف الثاني","classes":["ب"]}],"limits":{"maxDays":400}}
    """#

    static let reportDetail = #"""
    {"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"detail",
     "days":[{"date":"2026-12-06","present":90,"late":5,"absent":5},{"date":"2026-12-07","present":88,"late":6,"absent":6}],
     "classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":100,"late":5,"absent":5},{"grade":"الصف الأول","classroom":"ب","students":28,"present":78,"late":6,"absent":6}],
     "bands":[{"id":"0","label":{"ar":"بلا غياب","en":"None"},"count":40},{"id":"1-2","label":{"ar":"1–2 يوم","en":"1–2 days"},"count":10},{"id":"3-5","label":{"ar":"3–5 أيام","en":"3–5 days"},"count":5},{"id":"6-9","label":{"ar":"6–9 أيام","en":"6–9 days"},"count":2},{"id":"10+","label":{"ar":"10 أيام فأكثر","en":"10 days or more"},"count":1}],
     "students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","present":8,"late":1,"absent":3},{"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","present":10,"late":0,"absent":0}]}
    """#

    // The same report as a brief one: no students key at all.
    static let reportBrief = #"""
    {"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"brief",
     "days":[{"date":"2026-12-06","present":90,"late":5,"absent":5}],
     "classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":90,"late":5,"absent":5}],
     "bands":[{"id":"0","label":{"ar":"بلا غياب","en":"None"},"count":25},{"id":"1-2","label":{"ar":"1–2 يوم","en":"1–2 days"},"count":5}]}
    """#

    // Admission and transfer requests as GET /api/student-movements answers (lib/student-movements.ts): in progress, new, completed.
    static let staffMovements = #"""
    {"rows":[
      {"id":"6f1f8c0e-0000-4000-8000-000000000001","revision":2,"studentId":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","kind":"outgoing","date":"2026-12-08","school":"مدرسة النور","responsible":"وكيل","status":"progress","checks":["documents","official"],"notes":"ينتظر ملف الطالب"},
      {"id":"6f1f8c0e-0000-4000-8000-000000000002","revision":1,"studentId":"","name":"عمر خالد","grade":"الصف الثاني","classroom":"","kind":"admission","date":"2026-12-10","school":"","responsible":"وكيل","status":"new","checks":[],"notes":""},
      {"id":"6f1f8c0e-0000-4000-8000-000000000003","revision":3,"studentId":"","name":"ليلى علي","grade":"الصف الثالث","classroom":"ب","kind":"incoming","date":"2026-11-30","school":"مدرسة الأمل","responsible":"وكيل","status":"completed","checks":["documents","official","file","family"],"notes":""}]}
    """#

    // What Student Affairs sent, as GET /api/inbox?sent=student answers (app/api/inbox/route.ts): one read, one unread without an app account, one withdrawn.
    static let staffSentNotices = #"""
    {"items":[
      {"id":"n1","category":"late","priority":"normal","title":"إشعار تأخر","preview":"تأخر الطالب اليوم","studentId":"s1","studentName":"سارة أحمد","senderName":"وكيل","createdAt":"2026-12-10T06:00:00.000Z","withdrawn":false,"read":true,"parentHasAccount":true},
      {"id":"n2","category":"general","priority":"important","title":"إشعار من المدرسة","preview":"اجتماع","studentId":"s3","studentName":"خالد علي","senderName":"وكيل","createdAt":"2026-12-09T06:00:00.000Z","withdrawn":false,"read":false,"parentHasAccount":false},
      {"id":"n3","category":"commend","priority":"normal","title":"شكر وتقدير","preview":"أحسنت","studentId":"s1","studentName":"سارة أحمد","senderName":"وكيل","createdAt":"2026-12-08T06:00:00.000Z","withdrawn":true,"read":false,"parentHasAccount":true}]}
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

    // The cafeteria staff's bootstrap, the card lookup, the balances and a sale, copied from app/api/fushati/route.ts.
    static let staffBootstrap = #"""
    {"cafeterias":[{"id":"c1c1c1c1-0000-4000-8000-000000000001","school_id":"a3f9c19bb2ef","name":"مقصف المدرسة","bank_name":"","iban":"","beneficiary":"","active":1,"school_name":"مدرسة أ"}],
     "menu":[
      {"id":"i1","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","name":"عصير","category":"مشروبات","price_minor":350,"active":1,"available":1,"barcode":"6281000000011","stock_tracked":1,"stock_qty":3,"low_stock_threshold":5},
      {"id":"i2","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","name":"ساندويتش جبن","category":"سندويشات","price_minor":600,"active":1,"available":1,"barcode":null,"stock_tracked":0,"stock_qty":0,"low_stock_threshold":5},
      {"id":"i3","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","name":"كيك مقترح","category":"حلويات","price_minor":0,"active":0,"available":1,"barcode":null,"stock_tracked":0,"stock_qty":0,"low_stock_threshold":5},
      {"id":"i9","cafeteria_id":"other","name":"منتج مقصف آخر","category":"أخرى","price_minor":100,"active":1,"available":1,"barcode":null,"stock_tracked":0,"stock_qty":0,"low_stock_threshold":5}],
     "users":[],"assignments":[],
     "transfers":[{"id":"t1","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","account_id":"acc1","parent_phone":"0500000000","amount_minor":5000,"bank_reference":"REF12345","status":"pending","created_at":"2026-12-10T08:00:00.000Z","review_note":"","student_id":"s1","school_id":"a3f9c19bb2ef"}],
     "purchases":[{"cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","total_minor":950,"created_at":"2026-12-10T09:00:00.000Z"},
                  {"cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","total_minor":350,"created_at":"2026-12-10T10:30:00.000Z"},
                  {"cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","total_minor":600,"created_at":"2026-12-03T10:30:00.000Z"}],
     "schools":[],"role":"fushati_agent","mustChangePassword":false,
     "permissions":{"c1c1c1c1-0000-4000-8000-000000000001":["pos","menu_propose","transfers_review","sales_view"]}}
    """#

    static let cardLookup = #"""
    {"attendanceStatus":"present","student":{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"},"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001",
     "balanceMinor":1250,"dailyLimitMinor":300,"monthlyLimitMinor":0,"todaySpentMinor":150,"monthSpentMinor":2200,"allowedItemIds":["i1"]}
    """#

    static let balanceList = #"""
    {"accounts":[{"id":"acc1","student_id":"s1","balance_minor":1250,"daily_limit_minor":300,"monthly_limit_minor":0,"active":1,"student_name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"}]}
    """#

    static let purchaseDone = #"""
    {"ok":true,"purchaseId":"p1","totalMinor":350,"balanceMinor":900,"duplicate":false}
    """#

    // Real Noor-style student files, written by openpyxl (title row above the headings, a number stored as a number, a grade code stored as text)
    // and by LibreOffice (from a csv): the app's reader must find the student numbers in files it did not write itself.
    static let noorXlsxOpenpyxl = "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"

    static let noorXlsxLibreOffice = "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"
}
