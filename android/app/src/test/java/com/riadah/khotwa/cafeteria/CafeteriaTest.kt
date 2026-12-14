package com.riadah.khotwa.cafeteria

import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.features.cafeteria.CafeBootstrap
import com.riadah.khotwa.features.cafeteria.CafeHistory
import com.riadah.khotwa.features.cafeteria.MenuList
import com.riadah.khotwa.features.cafeteria.Money
import com.riadah.khotwa.features.cafeteria.QRCode
import com.riadah.khotwa.features.inbox.InboxDetail
import com.riadah.khotwa.features.inbox.InboxList
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** ios/KhotwaTests/CafeteriaTests.swift. The big-receipt test needs Android's Bitmap, which plain JVM tests do not have. */
class CafeteriaTest {
    @Test
    fun bootstrapKeepsTheWalletAndTheBankDetails() {
        val boot = KhotwaJson.decodeFromString(CafeBootstrap.serializer(), CafeFixtures.cafeBootstrap)
        assertEquals(1, boot.students.size)
        val record = boot.students[0]
        assertEquals(1250, record.balanceMinor)
        assertEquals("البنك الأهلي", record.cafeteria.bankName)
        assertEquals("SA0380000000608010167519", record.cafeteria.iban)
        assertTrue(record.cafeteria.isActive)
        assertTrue(record.purchasesAllowed)
        assertEquals(listOf("i1"), record.allowedItemIds)
        assertEquals("c1c1c1c1-0000-4000-8000-000000000001:s1", record.id)
    }

    @Test
    fun menuAndHistory() {
        val menu = KhotwaJson.decodeFromString(MenuList.serializer(), CafeFixtures.cafeMenu)
        assertEquals(listOf(350, 200), menu.menu.map { it.priceMinor })
        val history = KhotwaJson.decodeFromString(CafeHistory.serializer(), CafeFixtures.cafeHistory)
        assertEquals(2, history.ledger.size)
        assertEquals(-200, history.ledger[0].amountMinor)
        assertEquals(listOf("approved", "pending"), history.transfers.map { it.status })
        assertEquals("REF12345", history.transfers[0].bankReference)
        assertEquals("2026-12-08", history.alerts[0].dayKey)
    }

    @Test
    fun inbox() {
        val list = KhotwaJson.decodeFromString(InboxList.serializer(), CafeFixtures.inboxList)
        assertEquals(1, list.unread)
        assertEquals(2, list.items.size)
        assertFalse(list.items[0].read)
        assertEquals("important", list.items[0].priority)
        val detail = KhotwaJson.decodeFromString(InboxDetail.serializer(), CafeFixtures.inboxDetail)
        assertTrue(detail.item.body.contains("7:20"))
    }

    @Test
    fun moneyIsShownInRiyalsWithLatinDigits() {
        assertEquals("0.00", Money.amount(0))
        assertEquals("0.05", Money.amount(5))
        assertEquals("12.50", Money.amount(1250))
        assertEquals("-2.00", Money.amount(-200))
        assertEquals("3", Money.plain(300))
        assertEquals("7.5", Money.plain(750))
        assertEquals("12.25", Money.plain(1225))
        assertEquals("12.05", Money.plain(1205))
        val ar = LanguageStore(null, AppLanguage.AR)
        assertEquals("12.50 ر.س", Money.text(1250, ar))
        ar.language = AppLanguage.EN
        assertEquals("SAR 12.50", Money.text(1250, ar))
    }

    @Test
    fun limitsAreReadTheWayTheWebsiteReadsThem() {
        assertEquals(7.0, Money.parseRiyals("7")!!, 0.0)
        assertEquals(7.5, Money.parseRiyals("7.5")!!, 0.0)
        assertEquals(7.5, Money.parseRiyals("7,5")!!, 0.0)
        assertEquals(10.0, Money.parseRiyals(" 10 ")!!, 0.0)
        assertEquals(3.0, Money.parseRiyals("٣")!!, 0.0)
        assertEquals(12.5, Money.parseRiyals("١٢٫٥")!!, 0.0)
        assertNull(Money.parseRiyals(""))
        assertNull(Money.parseRiyals("abc"))
        assertNull(Money.parseRiyals("-3"))
        assertNull(Money.parseRiyals("1.234"))
        assertNull(Money.parseRiyals("1000"))
    }

    @Test
    fun amountsBecomeHalalasRoundedLikeIos() {
        assertEquals(750, Money.minorOf(7.5))
        assertEquals(1030, Money.minorOf(10.3))
        assertEquals(1229, Money.minorOf(12.29))
        assertEquals(0, Money.minorOf(0.0))
    }

    @Test
    fun theCardIsAQrCode() {
        // The picture itself needs Android's Bitmap; the modules behind it are plain Kotlin.
        val modules = QRCode.matrix("khotwa-test-token")
        assertNotNull(modules)
        // 17 bytes at level M fit version 2 (25 × 25); drawn at 10 px per module with the margin, well over 100 px.
        assertEquals(25, modules!!.size)
        assertTrue(modules.all { it.size == 25 })
        assertTrue((modules.size + QRCode.margin * 2) * QRCode.scale > 100)
        // The three finder patterns: dark corners, with their light separator ring.
        assertTrue(modules[0][0] && modules[0][24] && modules[24][0])
        assertFalse(modules[7][7])
        // A card token of the server's length still fits; a text longer than a QR code holds does not.
        assertNotNull(QRCode.matrix("x".repeat(200)))
        assertNull(QRCode.matrix("x".repeat(3000)))
    }

    @Test
    fun riyadhDayMovesAfterMidnightRiyadh() {
        // 21:30 UTC is 00:30 the next day in Riyadh.
        assertEquals("2026-12-10", DateText.riyadhDay("2026-12-09T21:30:00.000Z"))
        assertEquals("2026-12-10", DateText.riyadhDay("2026-12-10T08:15:00.000Z"))
        assertEquals("00:30", DateText.clock("2026-12-09T21:30:00.000Z"))
        assertEquals("2026-12-10", DateText.riyadhDay("2026-12-10"))
    }
}
