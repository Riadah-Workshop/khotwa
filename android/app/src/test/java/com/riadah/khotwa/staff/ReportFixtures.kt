package com.riadah.khotwa.staff

import org.junit.Assert.assertEquals

/** The attendance report answers, shaped like GET /api/attendance-report (ios/KhotwaTests/Fixtures.swift). */
internal object ReportFixtures {
    const val reportSetup = """{"today":"2026-12-11","calendar":{"year":{"from":"2026-08-01","to":"2027-07-31"},"terms":[{"from":"2026-08-01","to":"2026-11-15"},{"from":"2026-11-16","to":"2027-03-01"},{"from":"2027-03-02","to":"2027-07-31"}]},"custom":false,"stale":false,"grades":[{"grade":"الصف الأول","classes":["أ","ب"]},{"grade":"الصف الثاني","classes":["ب"]}],"limits":{"maxDays":400}}"""

    const val reportDetail = """{"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"detail",
 "days":[{"date":"2026-12-06","present":90,"late":5,"absent":5},{"date":"2026-12-07","present":88,"late":6,"absent":6}],
 "classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":100,"late":5,"absent":5},{"grade":"الصف الأول","classroom":"ب","students":28,"present":78,"late":6,"absent":6}],
 "bands":[{"id":"0","label":{"ar":"بلا غياب","en":"None"},"count":40},{"id":"1-2","label":{"ar":"1–2 يوم","en":"1–2 days"},"count":10},{"id":"3-5","label":{"ar":"3–5 أيام","en":"3–5 days"},"count":5},{"id":"6-9","label":{"ar":"6–9 أيام","en":"6–9 days"},"count":2},{"id":"10+","label":{"ar":"10 أيام فأكثر","en":"10 days or more"},"count":1}],
 "students":[{"id":"s1","name":"سارة أحمد","grade":"الصف الأول","classroom":"أ","present":8,"late":1,"absent":3},{"id":"s2","name":"منى خالد","grade":"الصف الأول","classroom":"ب","present":10,"late":0,"absent":0}]}"""

    const val reportBrief = """{"range":{"from":"2026-12-01","to":"2026-12-11"},"mode":"brief",
 "days":[{"date":"2026-12-06","present":90,"late":5,"absent":5}],
 "classes":[{"grade":"الصف الأول","classroom":"أ","students":30,"present":90,"late":5,"absent":5}],
 "bands":[{"id":"0","label":{"ar":"بلا غياب","en":"None"},"count":25},{"id":"1-2","label":{"ar":"1–2 يوم","en":"1–2 days"},"count":5}]}"""
}

/** JUnit's assertEquals(double, double) without a delta always fails; rates are compared as boxed values (null included). */
internal fun assertRate(expected: Double?, actual: Double?, message: String? = null) {
    assertEquals(message, expected?.plus(0.0) as Any?, actual?.plus(0.0) as Any?)
}
