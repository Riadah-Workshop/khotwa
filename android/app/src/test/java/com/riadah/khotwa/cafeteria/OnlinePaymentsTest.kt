package com.riadah.khotwa.cafeteria

import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.features.cafeteria.CafeBootstrap
import com.riadah.khotwa.features.cafeteria.OnlinePayment
import com.riadah.khotwa.features.cafeteria.OnlinePaymentList
import com.riadah.khotwa.features.cafeteria.OnlinePaymentText
import com.riadah.khotwa.features.cafeteria.OnlinePayments
import com.riadah.khotwa.features.cafeteria.OnlineTopupConfig
import com.riadah.khotwa.features.cafeteria.TopupStarted
import com.riadah.khotwa.ui.Tone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ios/KhotwaTests/OnlinePaymentsTests.swift. */
class OnlinePaymentsTest {
    @Test
    fun bootstrapWithoutTheFlagStillDecodes() {
        val boot = KhotwaJson.decodeFromString(CafeBootstrap.serializer(), CafeFixtures.cafeBootstrap)
        assertNull("an older server says nothing about online payment", boot.onlineTopup)
    }

    @Test
    fun theServersFlagIsRead() {
        val json = """{"students":[],"onlineTopup":{"enabled":true,"mode":"test","minMinor":1000,"maxMinor":100000}}"""
        val boot = KhotwaJson.decodeFromString(CafeBootstrap.serializer(), json)
        assertEquals(OnlineTopupConfig(enabled = true, mode = "test", minMinor = 1000, maxMinor = 100000), boot.onlineTopup)
        assertEquals(true, boot.onlineTopup?.isTest)
        val off = KhotwaJson.decodeFromString(
            CafeBootstrap.serializer(),
            """{"students":[],"onlineTopup":{"enabled":false,"mode":null,"minMinor":1000,"maxMinor":100000}}""",
        )
        assertEquals(false, off.onlineTopup?.enabled)
        assertEquals(false, off.onlineTopup?.isTest)
    }

    @Test
    fun aPaymentAndItsList() {
        val json = """
        {"payments":[{"id":"11111111-2222-4333-8444-555555555555","status":"paid","amountMinor":5000,"createdAt":"2026-12-13T10:00:00.000Z","paidAt":"2026-12-13T10:02:00.000Z","text":{"ar":"تم الدفع وأُضيف الرصيد","en":"Paid and added to the balance"},"checkoutUrl":"","verified":true}]}
        """
        val list = KhotwaJson.decodeFromString(OnlinePaymentList.serializer(), json)
        assertEquals(1, list.payments.size)
        assertEquals("paid", list.payments[0].status)
        assertEquals(5000, list.payments[0].amountMinor)
        assertEquals("Paid and added to the balance", list.payments[0].text.en)
        assertTrue(list.payments[0].verified)
        val started = KhotwaJson.decodeFromString(
            TopupStarted.serializer(),
            """{"ok":true,"id":"abc","url":"https://checkout.moyasar.com/invoices/inv_1"}""",
        )
        assertEquals("abc", started.id)
    }

    @Test
    fun onlyTheProvidersOwnPageIsOpened() {
        assertNotNull(OnlinePayments.checkoutURL("https://checkout.moyasar.com/invoices/inv_1"))
        assertNotNull(OnlinePayments.checkoutURL("https://moyasar.com/pay"))
        val bad = listOf(
            "http://checkout.moyasar.com/x",
            "https://evil.example.com/pay",
            "https://moyasar.com.evil.example/pay",
            "https://user:pass@checkout.moyasar.com/x",
            "javascript:alert(1)",
            "khotwa://pay",
            "",
            "not a url",
        )
        for (text in bad) assertNull(text, OnlinePayments.checkoutURL(text))
    }

    @Test
    fun amountsAreHalalasWithoutFloatingPoint() {
        assertEquals(5000, OnlinePayments.minor("50"))
        assertEquals(7550, OnlinePayments.minor("75.5"))
        assertEquals(7550, OnlinePayments.minor("75.50"))
        assertEquals(2000, OnlinePayments.minor(" 20 "))
        assertEquals(5000, OnlinePayments.minor("٥٠"))
        assertEquals(5050, OnlinePayments.minor("50,5"))
        assertEquals(100000, OnlinePayments.minor("1000"))
        assertEquals(1030, OnlinePayments.minor("10.30"))
        for (text in listOf("", "abc", "-50", "1e3", "50.555", "5 0", "1234567", ".")) {
            assertNull(text, OnlinePayments.minor(text))
        }
    }

    @Test
    fun theParentIsToldWhatHappened() {
        val lang = LanguageStore(null, AppLanguage.EN)
        fun payment(status: String) = OnlinePayment(
            id = "1",
            status = status,
            amountMinor = 5000,
            createdAt = "",
            paidAt = "",
            text = OnlinePaymentText(ar = "", en = ""),
            checkoutUrl = "",
            verified = true,
        )
        assertTrue(OnlinePayments.outcome(payment("paid"), lang).contains("added to the balance"))
        assertTrue(OnlinePayments.outcome(payment("failed"), lang).contains("Nothing was added"))
        assertTrue(OnlinePayments.outcome(payment("review"), lang).contains("reviewed"))
        assertTrue(OnlinePayments.outcome(payment("refunded"), lang).contains("returned"))
        assertTrue("waiting is never reported as paid", OnlinePayments.outcome(payment("created"), lang).contains("not confirmed yet"))
        assertTrue("no answer is never reported as paid", OnlinePayments.outcome(null, lang).contains("not confirmed yet"))
        assertFalse(OnlinePayments.outcome(null, lang).contains("added to the balance"))
        assertEquals(Tone.GREEN, OnlinePayments.tone("paid"))
        assertEquals(Tone.AMBER, OnlinePayments.tone("created"))
        assertEquals(Tone.SLATE, OnlinePayments.tone("failed"))
    }
}
