package com.riadah.khotwa.cafestaff

import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.KhotwaJson
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.features.cafestaff.BalanceList
import com.riadah.khotwa.features.cafestaff.CafeStaffStore
import com.riadah.khotwa.features.cafestaff.CardLookup
import com.riadah.khotwa.features.cafestaff.FushatiCategory
import com.riadah.khotwa.features.cafestaff.OpBody
import com.riadah.khotwa.features.cafestaff.PurchaseData
import com.riadah.khotwa.features.cafestaff.PurchaseDone
import com.riadah.khotwa.features.cafestaff.PurchaseLine
import com.riadah.khotwa.features.cafestaff.StaffBootstrap
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** CafeStaffTests.swift: what the cafeteria staff's answers decode to, what the person may do, the till's cart and the sales figures. */
class CafeStaffTest {
    private val cafeId = "c1c1c1c1-0000-4000-8000-000000000001"

    private fun bootstrap(): StaffBootstrap = KhotwaJson.decodeFromString(StaffBootstrap.serializer(), CafeStaffFixtures.staffBootstrap)

    private fun lookup(): CardLookup = KhotwaJson.decodeFromString(CardLookup.serializer(), CafeStaffFixtures.cardLookup)

    private fun loadedStore(): CafeStaffStore {
        val api = ApiClient(CookieJar.NO_COOKIES, "https://example.test/".toHttpUrl(), "https://example.test", OkHttpClient())
        val store = CafeStaffStore(api, LanguageStore(null, AppLanguage.AR), null)
        store.data = bootstrap()
        store.selectedCafeId = cafeId
        return store
    }

    @Test
    fun bootstrapDecodes() {
        val boot = bootstrap()
        assertEquals(listOf("مقصف المدرسة"), boot.cafeterias.map { it.name })
        assertEquals(4, boot.menu.size)
        assertEquals("REF12345", boot.transfers[0].bankReference)
        assertEquals("fushati_agent", boot.role)
        assertEquals(false, boot.mustChangePassword)
    }

    @Test
    fun permissionsDecideWhatThePersonMayDo() {
        val store = loadedStore()
        assertTrue(store.can("pos"))
        assertTrue(store.can("transfers_review"))
        assertFalse(store.can("menu_manage"))
        assertFalse(store.can("inventory_manage"))
        assertFalse(store.can("reports"))
    }

    @Test
    fun onlyTheChosenCafeteriasMenuAndTransfersShow() {
        val store = loadedStore()
        assertEquals(listOf("i1", "i2", "i3"), store.menu.map { it.id })
        assertEquals(listOf("t1"), store.pendingTransfers.map { it.id })
    }

    @Test
    fun aProductWaitingForAPriceIsNeverSold() {
        val store = loadedStore()
        val waiting = store.menu.firstOrNull { it.id == "i3" }
        assertEquals(true, waiting?.waitingForPrice)
        assertEquals(false, waiting?.sellable)
        assertEquals(true, store.menu.firstOrNull { it.id == "i1" }?.sellable)
    }

    @Test
    fun stockStates() {
        val store = loadedStore()
        assertEquals("low", store.menu.firstOrNull { it.id == "i1" }?.stockState)
        assertEquals("untracked", store.menu.firstOrNull { it.id == "i2" }?.stockState)
    }

    @Test
    fun theTillOffersOnlyWhatTheParentAllows() {
        val store = loadedStore()
        store.lookup = lookup()
        assertEquals(listOf("i1"), store.sellable.map { it.id })
        assertEquals(150, store.lookup?.leftToday)
        assertEquals(false, store.lookup?.absentToday)
    }

    @Test
    fun theCartAddsUpAndIsCapped() {
        val store = loadedStore()
        val juice = requireNotNull(store.menu.firstOrNull { it.id == "i1" })
        store.setQuantity(juice, 2)
        assertEquals(700, store.cartTotal)
        assertEquals(2, store.cartCount)
        store.setQuantity(juice, 99)
        assertEquals(20, store.cart["i1"])
        store.setQuantity(juice, 0)
        assertTrue(store.cart.isEmpty())
    }

    @Test
    fun salesAreCountedPerRiyadhDayAndMonth() {
        val store = loadedStore()
        val day = store.salesOn("2026-12-10")
        assertEquals(2, day.count)
        assertEquals(1300, day.total)
        val month = store.salesInMonthOf("2026-12-10")
        assertEquals(3, month.count)
        assertEquals(1900, month.total)
    }

    @Test
    fun lookupBalancesAndSaleDecode() {
        val found = lookup()
        assertEquals("سارة أحمد", found.student.name)
        assertEquals(1250, found.balanceMinor)
        val list = KhotwaJson.decodeFromString(BalanceList.serializer(), CafeStaffFixtures.balanceList)
        assertEquals("سارة أحمد", list.accounts[0].studentName)
        val done = KhotwaJson.decodeFromString(PurchaseDone.serializer(), CafeStaffFixtures.purchaseDone)
        assertEquals(350, done.totalMinor)
        assertEquals(900, done.balanceMinor)
    }

    @Test
    fun theSaleRequestIsWhatTheRouteReads() {
        val body = OpBody("purchase", PurchaseData(requestId = "r1", token = "t", cafeteriaId = "c1", items = listOf(PurchaseLine(id = "i1", quantity = 2))))
        val text = KhotwaJson.encodeToString(OpBody.serializer(PurchaseData.serializer()), body)
        val json = KhotwaJson.parseToJsonElement(text).jsonObject
        assertEquals("purchase", json["op"]?.jsonPrimitive?.content)
        val data = json["data"]?.jsonObject
        assertEquals("r1", data?.get("requestId")?.jsonPrimitive?.content)
        assertEquals("c1", data?.get("cafeteriaId")?.jsonPrimitive?.content)
        assertEquals(2, data?.get("items")?.jsonArray?.firstOrNull()?.jsonObject?.get("quantity")?.jsonPrimitive?.int)
    }

    @Test
    fun categoriesShowInEnglishWhenAsked() {
        val lang = LanguageStore(null, AppLanguage.EN)
        assertEquals("Drinks", FushatiCategory.label("مشروبات", lang))
        assertEquals("شيء آخر", FushatiCategory.label("شيء آخر", lang))
        lang.choose(AppLanguage.AR)
        assertEquals("مشروبات", FushatiCategory.label("مشروبات", lang))
    }
}
