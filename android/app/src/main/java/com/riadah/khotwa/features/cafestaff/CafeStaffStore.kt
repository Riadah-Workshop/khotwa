package com.riadah.khotwa.features.cafestaff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import java.util.UUID

/** Posted sales of one cafeteria over a period: how many, and their total in halalas. */
data class SalesFigure(val count: Int, val total: Int)

/** A file the server made (the month's sales as CSV), ready to share (a file URL on iOS). */
class ExportedFile(val name: String, val data: ByteArray)

/** The cafeteria staff app's data: the cafeterias this person works in, what they may do in each, the till, the menu, transfers and sales. */
class CafeStaffStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var data: StaffBootstrap? by mutableStateOf(null)
    var selectedCafeId: String by mutableStateOf("")
    var balances: List<BalanceRow> by mutableStateOf(emptyList())
    var balancesLoaded: Boolean by mutableStateOf(false)
    var busy: Boolean by mutableStateOf(false)
    var notice: String? by mutableStateOf(null)

    /**
     * A sheet of this app is open with its own error alert (Android only: on iOS an alert under a sheet cannot show, here every alert
     * is a window of its own, so the home's alert waits while a sheet is up).
     */
    var sheetShown: Boolean by mutableStateOf(false)

    // The till.
    var token: String by mutableStateOf("")
    var lookup: CardLookup? by mutableStateOf(null)
    var cart: Map<String, Int> by mutableStateOf(emptyMap())
    var receipt: PurchaseDone? by mutableStateOf(null)
    /** One id per attempt, so a retry after a dropped connection cannot sell twice (the server keeps the first answer). */
    private var requestId: String? = null

    // MARK: What the person may do

    val cafes: List<StaffCafe> get() = data?.cafeterias ?: emptyList()

    val cafe: StaffCafe? get() = cafes.firstOrNull { it.id == selectedCafeId } ?: cafes.firstOrNull()

    fun can(permission: String): Boolean {
        val id = cafe?.id ?: return false
        return data?.permissions?.get(id)?.contains(permission) ?: false
    }

    val mustChangePassword: Boolean get() = data?.mustChangePassword ?: false

    val menu: List<StaffMenuItem>
        get() {
            val id = cafe?.id ?: ""
            return (data?.menu ?: emptyList()).filter { it.cafeteriaId == id }
        }

    val transfers: List<StaffTransfer>
        get() {
            val id = cafe?.id ?: ""
            return (data?.transfers ?: emptyList()).filter { it.cafeteriaId == id }
        }

    val pendingTransfers: List<StaffTransfer> get() = transfers.filter { it.status == "pending" }

    /** Posted sales of the chosen cafeteria for one Riyadh day (`sales(on:)` on iOS). */
    fun salesOn(day: String): SalesFigure {
        val id = cafe?.id ?: ""
        val rows = (data?.purchases ?: emptyList()).filter { it.cafeteriaId == id && DateText.riyadhDay(it.createdAt) == day }
        return SalesFigure(rows.size, rows.sumOf { it.totalMinor })
    }

    /** Posted sales of the chosen cafeteria for the month of that day (`sales(inMonthOf:)` on iOS). */
    fun salesInMonthOf(day: String): SalesFigure {
        val id = cafe?.id ?: ""
        val month = day.take(7)
        val rows = (data?.purchases ?: emptyList()).filter { it.cafeteriaId == id && DateText.riyadhDay(it.createdAt).startsWith(month) }
        return SalesFigure(rows.size, rows.sumOf { it.totalMinor })
    }

    // MARK: Loading

    suspend fun load() {
        loading = true
        loadError = null
        try {
            val value = run { api.get<StaffBootstrap>("/api/fushati", listOf(Query("op", "bootstrap"))) }
            if (value != null) {
                data = value
                if (value.cafeterias.none { it.id == selectedCafeId }) selectedCafeId = value.cafeterias.firstOrNull()?.id ?: ""
            }
        } finally {
            loading = false
        }
    }

    suspend fun loadBalances() {
        val id = cafe?.id ?: return
        if (!can("balances_view")) return
        val value = run(asAction = true) {
            api.get<BalanceList>("/api/fushati", listOf(Query("op", "balances"), Query("cafeteriaId", id)))
        }
        if (value != null) {
            balances = value.accounts
            balancesLoaded = true
        }
    }

    // MARK: The till

    /** Reads a student's card (the text inside the QR code). */
    suspend fun findStudent(code: String) {
        val text = code.trim()
        if (text.isEmpty()) return
        busy = true
        try {
            receipt = null
            val value = run(asAction = true) {
                api.get<CardLookup>("/api/fushati", listOf(Query("op", "lookup"), Query("token", text)))
            }
            if (value != null) {
                token = text
                // A card belongs to one cafeteria; a person who works in several is switched to that one.
                if (value.cafeteriaId != cafe?.id && cafes.any { it.id == value.cafeteriaId }) selectedCafeId = value.cafeteriaId
                lookup = value
                cart = emptyMap()
                requestId = null
            }
        } finally {
            busy = false
        }
    }

    fun setQuantity(item: StaffMenuItem, quantity: Int) {
        requestId = null
        val clamped = maxOf(0, minOf(20, quantity))
        cart = if (clamped == 0) cart - item.id else cart + (item.id to clamped)
    }

    val cartTotal: Int get() = menu.sumOf { it.priceMinor * (cart[it.id] ?: 0) }

    val cartCount: Int get() = cart.values.sum()

    /** The items this student may buy right now. */
    val sellable: List<StaffMenuItem>
        get() {
            val found = lookup ?: return emptyList()
            return menu.filter { it.sellable && (found.allowedItemIds.isEmpty() || found.allowedItemIds.contains(it.id)) }
        }

    suspend fun confirmPurchase() {
        if (lookup == null || cartTotal <= 0) return
        val id = cafe?.id ?: return
        busy = true
        try {
            val attempt = requestId ?: UUID.randomUUID().toString().lowercase().also { requestId = it }
            val lines = cart.filter { it.value > 0 }.map { PurchaseLine(it.key, it.value) }.sortedBy { it.id }
            val body = OpBody("purchase", PurchaseData(requestId = attempt, token = token, cafeteriaId = id, items = lines))
            val done = run(asAction = true) { api.post<PurchaseDone, OpBody<PurchaseData>>("/api/fushati", body) }
            if (done != null) {
                receipt = done
                lookup = null
                cart = emptyMap()
                token = ""
                requestId = null
                load()
            }
        } finally {
            busy = false
        }
    }

    fun newSale() {
        lookup = null
        receipt = null
        cart = emptyMap()
        token = ""
        requestId = null
    }

    // MARK: Transfers

    suspend fun review(transfer: StaffTransfer, approve: Boolean, note: String): Boolean {
        busy = true
        try {
            val body = OpBody("review-transfer", TransferReview(id = transfer.id, status = if (approve) "approved" else "rejected", note = note))
            run(asAction = true) { api.post<Done, OpBody<TransferReview>>("/api/fushati", body) } ?: return false
            load()
            loadBalances()
            return true
        } finally {
            busy = false
        }
    }

    /** The parent's receipt: the bytes and the type the server named. */
    suspend fun receiptFile(transfer: StaffTransfer): Pair<ByteArray, String>? =
        run(asAction = true) { api.download("/api/fushati/receipts", listOf(Query("id", transfer.id))) }

    fun studentName(transfer: StaffTransfer): String? = balances.firstOrNull { it.id == transfer.accountId }?.studentName

    // MARK: Products

    suspend fun addProduct(name: String, category: String, price: String?, barcode: String?): Boolean {
        val id = cafe?.id ?: return false
        busy = true
        try {
            val payload = MenuCreate(cafeteriaId = id, name = name, category = category, price = price, barcode = barcode)
            val created = run(asAction = true) {
                api.post<MenuCreated, OpBody<MenuCreate>>("/api/fushati", OpBody("create-menu", payload))
            } ?: return false
            notice = if (created.pending == true) {
                lang.t("أُرسل المنتج. ينتظر السعر وموافقة المدير.", "The product was sent. It waits for a price and the manager's approval.")
            } else {
                lang.t("أُضيف المنتج.", "The product was added.")
            }
            load()
            return true
        } finally {
            busy = false
        }
    }

    suspend fun editProduct(item: StaffMenuItem, name: String, category: String, price: String, active: Boolean, available: Boolean): Boolean {
        busy = true
        try {
            val payload = MenuEdit(id = item.id, name = name, category = category, price = price, active = active, available = available)
            run(asAction = true) { api.post<Done, OpBody<MenuEdit>>("/api/fushati", OpBody("edit-menu", payload)) } ?: return false
            notice = lang.t("حُفظ المنتج.", "The product was saved.")
            load()
            return true
        } finally {
            busy = false
        }
    }

    suspend fun deleteProduct(item: StaffMenuItem): Boolean {
        busy = true
        try {
            run(asAction = true) { api.post<Done, OpBody<MenuDelete>>("/api/fushati", OpBody("delete-menu", MenuDelete(item.id))) } ?: return false
            notice = lang.t("حُذف المنتج.", "The product was removed.")
            load()
            return true
        } finally {
            busy = false
        }
    }

    suspend fun adjustStock(item: StaffMenuItem, delta: Int, tracked: Boolean, threshold: Int, reason: String): Boolean {
        busy = true
        try {
            val payload = StockAdjust(menuId = item.id, delta = delta, tracked = tracked, threshold = threshold, reason = reason)
            run(asAction = true) { api.post<Done, OpBody<StockAdjust>>("/api/fushati", OpBody("stock-adjust", payload)) } ?: return false
            notice = lang.t("حُدّث المخزون.", "Stock updated.")
            load()
            return true
        } finally {
            busy = false
        }
    }

    // MARK: Reports

    /** The month's sales as a CSV file the person can share (needs the reports permission). */
    suspend fun exportSales(from: String, to: String): ExportedFile? {
        val id = cafe?.id ?: return null
        if (!can("reports")) return null
        busy = true
        try {
            val query = listOf(Query("op", "export"), Query("cafeteriaId", id), Query("from", from), Query("to", to))
            val (bytes, _) = run(asAction = true) { api.download("/api/fushati", query) } ?: return null
            return ExportedFile("khotwa-sales-$from.csv", bytes)
        } finally {
            busy = false
        }
    }

    // MARK: Password

    suspend fun changePassword(old: String, new: String): Boolean {
        busy = true
        try {
            val body = OpBody("change-password", StaffPasswordChange(oldPassword = old, newPassword = new))
            return run(asAction = true) { api.post<PasswordChanged, OpBody<StaffPasswordChange>>("/api/fushati", body) } != null
        } finally {
            busy = false
        }
    }
}
