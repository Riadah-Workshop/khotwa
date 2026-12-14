package com.riadah.khotwa.cafeteria

/** Server answers as the website's API sends them (the cafeteria and inbox entries of ios/KhotwaTests/Fixtures.swift). */
object CafeFixtures {
    const val cafeBootstrap = """
    {"students":[{"schoolId":"a3f9c19bb2ef","schoolName":"مدرسة أ","studentId":"s1","studentName":"سارة أحمد","grade":"الصف الأول",
      "cafeteria":{"id":"c1c1c1c1-0000-4000-8000-000000000001","name":"مقصف المدرسة","bank_name":"البنك الأهلي","iban":"SA0380000000608010167519","beneficiary":"مؤسسة المقصف","active":1},
      "balanceMinor":1250,"dailyLimitMinor":300,"monthlyLimitMinor":0,"allowedItemIds":["i1"],"active":1,"todaySpentMinor":150,"monthSpentMinor":2200}]}
    """

    const val cafeMenu = """
    {"menu":[{"id":"i1","name":"ساندوتش جبن","category":"وجبات","price_minor":350,"available":1},{"id":"i2","name":"عصير","category":"مشروبات","price_minor":200,"available":1}]}
    """

    const val cafeHistory = """
    {"ledger":[{"entry_type":"purchase","description":"شراء: عصير","amount_minor":-200,"created_at":"2026-12-10T08:15:00.000Z"},
               {"entry_type":"topup","description":"شحن رصيد","amount_minor":5000,"created_at":"2026-12-09T21:30:00.000Z"}],
     "transfers":[{"id":"t1","amount_minor":5000,"status":"approved","bank_reference":"REF12345","created_at":"2026-12-09T20:00:00.000Z","review_note":""},
                  {"id":"t2","amount_minor":2000,"status":"pending","bank_reference":"REF99999","created_at":"2026-12-10T07:00:00.000Z","review_note":""}],
     "alerts":[{"id":"al1","day_key":"2026-12-08","detail":"x","created_at":"2026-12-08T09:00:00.000Z"}]}
    """

    const val inboxList = """
    {"items":[{"id":"n1","kind":"student","category":"late","priority":"important","title":"تأخر صباحي","preview":"وصل ابنك متأخرًا اليوم","studentName":"سارة أحمد","schoolName":"مدرسة أ","createdAt":"2026-12-10T05:00:00.000Z","read":false},
              {"id":"n2","kind":"announcement","category":"event","priority":"normal","title":"حفل اليوم الوطني","preview":"","studentName":"","schoolName":"","createdAt":"2026-12-09T05:00:00.000Z","read":true}],
     "unread":1}
    """

    const val inboxDetail = """
    {"item":{"id":"n1","kind":"student","category":"late","priority":"important","title":"تأخر صباحي","preview":"وصل","body":"وصل ابنك متأخرًا اليوم الساعة 7:20.","studentName":"سارة أحمد","schoolName":"مدرسة أ","createdAt":"2026-12-10T05:00:00.000Z","read":false,"expiresAt":""},"withdrawn":false}
    """
}
