package com.riadah.khotwa.features.cafeteria

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.Child
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.FormFile
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import com.riadah.khotwa.core.postForm
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

/** The parent's cafeteria data (Fushati): wallets of every child, and for the chosen one the menu, the statement and the card. */
class CafeStore(env: AppEnv = AppEnv.get()) : RemoteStore(env) {
    var records: List<CafeRecord> by mutableStateOf(emptyList())
    var loaded: Boolean by mutableStateOf(false)
    var menu: List<MenuItem> by mutableStateOf(emptyList())
    var history: CafeHistory? by mutableStateOf(null)
    var cardToken: String? by mutableStateOf(null)
    var busy: Boolean by mutableStateOf(false)
    /** Paying online is offered only when the server says it is switched on. */
    var onlineTopup: OnlineTopupConfig? by mutableStateOf(null)
    var onlinePayments: List<OnlinePayment> by mutableStateOf(emptyList())
    /** The payment provider's page, opened in a browser tab over the app while the parent pays. */
    var checkout: CheckoutPage? by mutableStateOf(null)
    /** True while the app asks the server whether the payment went through. */
    var checking: Boolean by mutableStateOf(false)
    private var lastCheckout: CheckoutPage? = null
    /** A short confirmation shown under the wallet («saved»). Cleared when the person does something else. */
    var notice: String? by mutableStateOf(null)

    /** The wallets of one child (a child can have a wallet in each cafeteria of the school). */
    fun records(child: Child?): List<CafeRecord> {
        if (child == null) return emptyList()
        return records.filter { it.studentId == child.id && it.schoolId == (child.schoolId ?: it.schoolId) }
    }

    suspend fun loadRecords() {
        loading = true
        loadError = null
        try {
            run { api.get<CafeBootstrap>("/api/fushati", query = listOf(Query("op", "bootstrap"))) }?.let { value ->
                records = value.students
                onlineTopup = if (value.onlineTopup?.enabled == true) value.onlineTopup else null
                loaded = true
            }
        } finally {
            loading = false
        }
    }

    suspend fun loadDetails(record: CafeRecord) {
        val base = listOf(Query("cafeteriaId", record.cafeteria.id), Query("studentId", record.studentId))
        run(asAction = true) { api.get<MenuList>("/api/fushati", query = listOf(Query("op", "menu")) + base) }?.let { menu = it.menu }
        run(asAction = true) { api.get<CafeHistory>("/api/fushati", query = listOf(Query("op", "history")) + base) }?.let { history = it }
        loadOnlinePayments(record)
    }

    fun clearDetails() {
        menu = emptyList()
        history = null
        cardToken = null
        onlinePayments = emptyList()
    }

    // MARK: Paying online (docs/ONLINE-TOPUP.md)

    suspend fun loadOnlinePayments(record: CafeRecord) {
        if (onlineTopup == null) return
        val query = listOf(Query("cafeteriaId", record.cafeteria.id), Query("studentId", record.studentId))
        quietly { api.get<OnlinePaymentList>("/api/fushati/topup", query = query) }?.let { onlinePayments = it.payments }
    }

    /** Asks the server for the provider's page and opens it. Nothing is credited by this: the server credits after the provider confirms. */
    suspend fun startOnlinePayment(record: CafeRecord, minor: Int) {
        busy = true
        notice = null
        try {
            val body = TopupBody(cafeteriaId = record.cafeteria.id, studentId = record.studentId, amount = Money.plain(minor))
            val started = run(asAction = true) { api.post<TopupStarted, TopupBody>("/api/fushati/topup", body) } ?: return
            val url = OnlinePayments.checkoutURL(started.url)
            if (url == null) {
                actionError = lang.t("تعذر فتح صفحة الدفع.", "The payment page could not be opened.")
                return
            }
            val page = CheckoutPage(paymentId = started.id, url = url)
            lastCheckout = page
            checkout = page
        } finally {
            busy = false
        }
    }

    /** The parent closed the provider's page: ask the server (which asks the provider) until the payment is settled, or a short wait is over. */
    suspend fun finishCheckout(record: CafeRecord) {
        val page = lastCheckout ?: return
        lastCheckout = null
        checking = true
        try {
            var last: OnlinePayment? = null
            for (attempt in 0 until 5) {
                val value = quietly { api.get<OnlinePaymentOne>("/api/fushati/topup", query = listOf(Query("id", page.paymentId))) }
                if (value != null) {
                    last = value.payment
                    if (value.payment.status != "created" && value.payment.verified) break
                }
                if (attempt < 4) delay(2_000)
            }
            notice = OnlinePayments.outcome(last, lang)
            loadRecords()
            loadDetails(record)
        } finally {
            checking = false
        }
    }

    /** The quick change at the school gate: the daily limit only. */
    suspend fun saveDaily(record: CafeRecord, riyals: String): Boolean {
        busy = true
        notice = null
        try {
            val body = OpBody(
                op = "set-daily-limit",
                data = DailyLimitData(cafeteriaId = record.cafeteria.id, studentId = record.studentId, dailyLimit = riyals),
            )
            val saved = run(asAction = true) { api.post<LimitSaved, OpBody<DailyLimitData>>("/api/fushati", body) } ?: return false
            notice = lang.t("الحد اليومي الآن ", "The daily limit is now ") + Money.text(saved.dailyLimitMinor ?: 0, lang)
            loadRecords()
            return true
        } finally {
            busy = false
        }
    }

    suspend fun saveSettings(record: CafeRecord, daily: String, monthly: String, allowed: List<String>, purchases: Boolean): Boolean {
        busy = true
        notice = null
        try {
            val data = CafeSettingsData(
                cafeteriaId = record.cafeteria.id,
                studentId = record.studentId,
                dailyLimit = daily,
                monthlyLimit = monthly,
                allowedItemIds = allowed,
                active = purchases,
            )
            run(asAction = true) { api.post<Done, OpBody<CafeSettingsData>>("/api/fushati", OpBody(op = "settings", data = data)) } ?: return false
            notice = lang.t("تم حفظ الإعدادات", "Settings saved")
            loadRecords()
            return true
        } finally {
            busy = false
        }
    }

    /** The permanent card: the QR text for this child at this cafeteria. */
    suspend fun showCard(record: CafeRecord) {
        busy = true
        try {
            val query = listOf(Query("op", "qr"), Query("cafeteriaId", record.cafeteria.id), Query("studentId", record.studentId))
            run(asAction = true) { api.get<CardToken>("/api/fushati", query = query) }?.let { cardToken = it.token }
        } finally {
            busy = false
        }
    }

    /** A lost card: the old one stops working at once. */
    suspend fun revokeCard(record: CafeRecord): Boolean {
        busy = true
        try {
            val body = OpBody(op = "rotate-card", data = CardRotateData(cafeteriaId = record.cafeteria.id, studentId = record.studentId))
            run(asAction = true) { api.post<Done, OpBody<CardRotateData>>("/api/fushati", body) } ?: return false
            cardToken = null
            notice = lang.t("أُلغيت البطاقة القديمة. اعرض البطاقة الجديدة وأعد طباعتها.", "The old card was cancelled. Show the new card and print it again.")
            return true
        } finally {
            busy = false
        }
    }

    /** Step 2 of adding credit: the amount, the bank reference and the picture of the transfer. */
    suspend fun sendReceipt(record: CafeRecord, amount: String, reference: String, file: FormFile): Boolean {
        busy = true
        notice = null
        try {
            val fields = mapOf(
                "cafeteriaId" to record.cafeteria.id,
                "studentId" to record.studentId,
                "amount" to amount,
                "reference" to reference,
            )
            run(asAction = true) { api.postForm<TransferSent>("/api/fushati/receipts", fields, file) } ?: return false
            notice = lang.t("وصلت الحوالة. يضاف الرصيد بعد أن يتحقق مدير المقصف منها.", "The transfer was received. Credit is added once the cafeteria checks it.")
            loadDetails(record)
            loadRecords()
            return true
        } finally {
            busy = false
        }
    }

    /** The receipt file the parent sent: its bytes and the type the server named. */
    suspend fun receipt(transfer: TransferRow): Pair<ByteArray, String>? =
        run(asAction = true) { api.download("/api/fushati/receipts", query = listOf(Query("id", transfer.id))) }

    /** `try?` on iOS: the answer, or null on any failure (a cancelled task still stops). */
    private suspend fun <T> quietly(work: suspend () -> T): T? =
        try {
            work()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            null
        }
}
