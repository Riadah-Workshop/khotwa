package com.riadah.khotwa.cafestaff

/** The cafeteria staff's bootstrap, the card lookup, the balances and a sale, copied from app/api/fushati/route.ts (Fixtures.swift). */
object CafeStaffFixtures {
    val staffBootstrap = """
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
    """.trimIndent()

    val cardLookup = """
    {"attendanceStatus":"present","student":{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"},"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001",
     "balanceMinor":1250,"dailyLimitMinor":300,"monthlyLimitMinor":0,"todaySpentMinor":150,"monthSpentMinor":2200,"allowedItemIds":["i1"]}
    """.trimIndent()

    val balanceList = """
    {"accounts":[{"id":"acc1","student_id":"s1","balance_minor":1250,"daily_limit_minor":300,"monthly_limit_minor":0,"active":1,"student_name":"سارة أحمد","grade":"الصف الأول","classroom":"أ"}]}
    """.trimIndent()

    val purchaseDone = """
    {"ok":true,"purchaseId":"p1","totalMinor":350,"balanceMinor":900,"duplicate":false}
    """.trimIndent()
}
