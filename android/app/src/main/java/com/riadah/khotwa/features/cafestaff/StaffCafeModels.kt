package com.riadah.khotwa.features.cafestaff

import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.ui.Tone
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The cafeteria as its own staff see it (administrator, agent, supervisor): GET /api/fushati?op=bootstrap|lookup|balances and the POST
// operations (ios/Khotwa/Core/StaffCafeModels.swift). What a person may do is the server's `permissions` list per cafeteria; the app only
// shows what it allows. The few pieces of ios/Khotwa/Core/CafeModels.swift the staff app uses (OpBody, PasswordChanged, Money, TransferStyle)
// are copied at the end, since the Android core has no port of that file.

@Serializable
data class StaffCafe(
    val id: String,
    val name: String,
    @SerialName("school_name") val schoolName: String? = null,
    val active: Int? = null,
) {
    val isActive: Boolean get() = (active ?: 1) != 0
}

@Serializable
data class StaffMenuItem(
    val id: String,
    @SerialName("cafeteria_id") val cafeteriaId: String,
    val name: String,
    val category: String,
    @SerialName("price_minor") val priceMinor: Int,
    val active: Int,
    val available: Int,
    val barcode: String? = null,
    @SerialName("stock_tracked") val stockTracked: Int? = null,
    @SerialName("stock_qty") val stockQty: Int? = null,
    @SerialName("low_stock_threshold") val lowStockThreshold: Int? = null,
) {
    /** Sold at the till: switched on, in stock for sale and priced. A product proposed by an agent waits for a price and is not sold. */
    val sellable: Boolean get() = active != 0 && available != 0 && priceMinor > 0
    val waitingForPrice: Boolean get() = priceMinor <= 0
    val tracked: Boolean get() = (stockTracked ?: 0) != 0

    /** "untracked", "out", "low" or "ok", the same words the website's stock panel uses. */
    val stockState: String
        get() {
            if (!tracked) return "untracked"
            val onHand = stockQty ?: 0
            if (onHand <= 0) return "out"
            return if (onHand <= (lowStockThreshold ?: 5)) "low" else "ok"
        }
}

@Serializable
data class StaffTransfer(
    val id: String,
    @SerialName("cafeteria_id") val cafeteriaId: String,
    @SerialName("account_id") val accountId: String,
    @SerialName("amount_minor") val amountMinor: Int,
    @SerialName("bank_reference") val bankReference: String? = null,
    val status: String,
    @SerialName("created_at") val createdAt: String,
    @SerialName("review_note") val reviewNote: String? = null,
    @SerialName("student_id") val studentId: String? = null,
)

@Serializable
data class StaffPurchase(
    @SerialName("cafeteria_id") val cafeteriaId: String,
    @SerialName("total_minor") val totalMinor: Int,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class StaffBootstrap(
    val cafeterias: List<StaffCafe>,
    val menu: List<StaffMenuItem>,
    val transfers: List<StaffTransfer>,
    val purchases: List<StaffPurchase>,
    val role: String,
    val mustChangePassword: Boolean? = null,
    val permissions: Map<String, List<String>>,
)

@Serializable
data class LookupStudent(val id: String, val name: String, val grade: String? = null, val classroom: String? = null)

/** What the till learns from a student's card. */
@Serializable
data class CardLookup(
    val attendanceStatus: String,
    val student: LookupStudent,
    val cafeteriaId: String,
    val balanceMinor: Int,
    val dailyLimitMinor: Int,
    val monthlyLimitMinor: Int,
    val todaySpentMinor: Int,
    val monthSpentMinor: Int,
    val allowedItemIds: List<String>,
) {
    val absentToday: Boolean get() = attendanceStatus == "absent"

    /** What is left of today's limit (never below zero). */
    val leftToday: Int get() = maxOf(0, dailyLimitMinor - todaySpentMinor)
}

@Serializable
data class PurchaseLine(val id: String, val quantity: Int)

@Serializable
data class PurchaseData(val requestId: String, val token: String, val cafeteriaId: String, val items: List<PurchaseLine>)

@Serializable
data class PurchaseDone(
    val ok: Boolean? = null,
    val purchaseId: String? = null,
    val totalMinor: Int,
    val balanceMinor: Int,
    val duplicate: Boolean? = null,
)

@Serializable
data class BalanceRow(
    val id: String,
    @SerialName("student_id") val studentId: String,
    @SerialName("balance_minor") val balanceMinor: Int,
    @SerialName("daily_limit_minor") val dailyLimitMinor: Int,
    @SerialName("monthly_limit_minor") val monthlyLimitMinor: Int,
    val active: Int,
    @SerialName("student_name") val studentName: String,
    val grade: String,
    val classroom: String,
)

@Serializable
data class BalanceList(val accounts: List<BalanceRow>)

@Serializable
data class TransferReview(val id: String, val status: String, val note: String)

@Serializable
data class MenuCreate(
    val cafeteriaId: String,
    val name: String,
    val category: String,
    val price: String? = null,
    val barcode: String? = null,
)

@Serializable
data class MenuEdit(val id: String, val name: String, val category: String, val price: String, val active: Boolean, val available: Boolean)

@Serializable
data class MenuDelete(val id: String)

@Serializable
data class MenuCreated(val ok: Boolean? = null, val id: String? = null, val pending: Boolean? = null)

@Serializable
data class StockAdjust(val menuId: String, val delta: Int, val tracked: Boolean, val threshold: Int, val reason: String)

@Serializable
data class StaffPasswordChange(val oldPassword: String, val newPassword: String)

/** One kind of product: the Arabic name is what is stored. */
data class FushatiCategoryEntry(val ar: String, val en: String) {
    val id: String get() = ar
}

/** The kinds of product the website offers when adding one (lib/fushati/categories.ts). */
object FushatiCategory {
    val all: List<FushatiCategoryEntry> = listOf(
        FushatiCategoryEntry("وجبات", "Meals"),
        FushatiCategoryEntry("سندويشات", "Sandwiches"),
        FushatiCategoryEntry("مشروبات", "Drinks"),
        FushatiCategoryEntry("فواكه وخضار", "Fruit and vegetables"),
        FushatiCategoryEntry("وجبات خفيفة", "Snacks"),
        FushatiCategoryEntry("حلويات", "Desserts"),
        FushatiCategoryEntry("ألبان", "Dairy"),
        FushatiCategoryEntry("مستلزمات مدرسية", "School supplies"),
        FushatiCategoryEntry("أخرى", "Other"),
    )

    fun label(stored: String, lang: LanguageStore): String {
        if (lang.language.isArabic) return stored
        return all.firstOrNull { it.ar == stored }?.en ?: stored
    }
}

// MARK: From CafeModels.swift

/** Every write to /api/fushati is {op, data}. */
@Serializable
data class OpBody<P>(val op: String, val data: P)

@Serializable
data class PasswordChanged(val ok: Boolean? = null, val requiresLogin: Boolean? = null)

object Money {
    /** 1250 halalas → «12.50 ر.س» / «SAR 12.50». Latin digits in both languages, as on the website. */
    fun text(minor: Int, lang: LanguageStore): String {
        val value = amount(minor)
        return if (lang.language.isArabic) "$value ر.س" else "SAR $value"
    }

    /** «12.50», and «0.00» for zero: the figure alone. */
    fun amount(minor: Int): String {
        val sign = if (minor < 0) "-" else ""
        val whole = Math.abs(minor) / 100
        val part = Math.abs(minor) % 100
        return sign + whole.toString() + "." + (if (part < 10) "0" else "") + part.toString()
    }

    /** What the price boxes show: «3», «7.5», «12.25» (no trailing zeros). */
    fun plain(minor: Int): String {
        val whole = minor / 100
        val part = minor % 100
        if (part == 0) return whole.toString()
        if (part % 10 == 0) return whole.toString() + "." + (part / 10).toString()
        return whole.toString() + "." + (if (part < 10) "0" else "") + part.toString()
    }

    /** «7», «7.5», «7,5» and Arabic-Indic digits all mean a number of riyals; anything else is not (the same rule as the website). */
    fun parseRiyals(text: String): Double? {
        val digits = StringBuilder()
        for (character in text.trim()) {
            val value = character.digitToIntOrNull()
            if (value != null && character.code > 127) {
                digits.append(value)
                continue
            }
            digits.append(if (character == ',' || character == '٫') '.' else character)
        }
        val result = digits.toString()
        if (!Regex("^[0-9]{1,3}(\\.[0-9]{1,2})?$").matches(result)) return null
        return result.toDoubleOrNull()
    }
}

/** The words and colours of a bank transfer's state (TransferStyle in CafeteriaSections.swift). */
object TransferStyle {
    fun label(status: String, lang: LanguageStore): String = when (status) {
        "pending" -> lang.t("بانتظار مراجعة البنك", "Awaiting bank verification")
        "approved" -> lang.t("معتمدة", "Approved")
        "rejected" -> lang.t("مرفوضة", "Rejected")
        else -> status
    }

    fun tone(status: String): Tone = when (status) {
        "pending" -> Tone.AMBER
        "approved" -> Tone.GREEN
        "rejected" -> Tone.RED
        else -> Tone.SLATE
    }
}
