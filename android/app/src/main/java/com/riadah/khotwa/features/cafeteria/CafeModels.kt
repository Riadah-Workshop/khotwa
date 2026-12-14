package com.riadah.khotwa.features.cafeteria

import com.riadah.khotwa.core.LanguageStore
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The cafeteria (Fushati), as the routes send it (ios/Khotwa/Core/CafeModels.swift; the inbox half of that file is features/inbox/InboxModels.kt).
// Money is always whole halalas («Minor»); the screens show riyals.

// MARK: Cafeteria, as a parent sees it (GET /api/fushati?op=bootstrap|menu|history|qr)

@Serializable
data class CafeInfo(
    val id: String,
    val name: String,
    @SerialName("bank_name") val bankName: String? = null,
    val iban: String? = null,
    val beneficiary: String? = null,
    val active: Int? = null,
) {
    val isActive: Boolean get() = (active ?: 1) != 0
}

/** One child at one cafeteria: the wallet and the rules. */
@Serializable
data class CafeRecord(
    val schoolId: String,
    val schoolName: String? = null,
    val studentId: String,
    val studentName: String,
    val grade: String? = null,
    val cafeteria: CafeInfo,
    val balanceMinor: Int,
    val dailyLimitMinor: Int,
    val monthlyLimitMinor: Int,
    val allowedItemIds: List<String>,
    val active: Int,
    val todaySpentMinor: Int,
    val monthSpentMinor: Int,
) {
    val id: String get() = cafeteria.id + ":" + studentId
    val purchasesAllowed: Boolean get() = active != 0
}

@Serializable
data class CafeBootstrap(
    val students: List<CafeRecord>,
    /** Present when the server can take online payments (OnlinePayments.kt). */
    val onlineTopup: OnlineTopupConfig? = null,
)

@Serializable
data class MenuItem(
    val id: String,
    val name: String,
    val category: String? = null,
    @SerialName("price_minor") val priceMinor: Int,
    val available: Int? = null,
)

@Serializable
data class MenuList(val menu: List<MenuItem>)

@Serializable
data class LedgerEntry(
    @SerialName("entry_type") val entryType: String? = null,
    val description: String,
    @SerialName("amount_minor") val amountMinor: Int,
    @SerialName("created_at") val createdAt: String,
) {
    val id: String get() = "$createdAt|$description|$amountMinor"
}

@Serializable
data class TransferRow(
    val id: String,
    @SerialName("amount_minor") val amountMinor: Int,
    val status: String,
    @SerialName("bank_reference") val bankReference: String? = null,
    @SerialName("review_note") val reviewNote: String? = null,
    @SerialName("created_at") val createdAt: String,
)

@Serializable
data class CafeAlert(
    val id: String,
    @SerialName("day_key") val dayKey: String,
    val detail: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
)

@Serializable
data class CafeHistory(val ledger: List<LedgerEntry>, val transfers: List<TransferRow>, val alerts: List<CafeAlert>)

/** The permanent card: the text inside the QR code the cashier scans. */
@Serializable
data class CardToken(val token: String, val permanent: Boolean? = null)

/** Every write to /api/fushati and /api/inbox is {op, data}. */
@Serializable
data class OpBody<Payload>(val op: String, val data: Payload)

@Serializable
data class DailyLimitData(val cafeteriaId: String, val studentId: String, val dailyLimit: String)

@Serializable
data class CafeSettingsData(
    val cafeteriaId: String,
    val studentId: String,
    val dailyLimit: String,
    val monthlyLimit: String,
    val allowedItemIds: List<String>,
    val active: Boolean,
)

@Serializable
data class CardRotateData(val cafeteriaId: String, val studentId: String)

@Serializable
data class LimitSaved(val ok: Boolean? = null, val dailyLimitMinor: Int? = null)

@Serializable
data class TransferSent(val ok: Boolean? = null, val id: String? = null, val status: String? = null)

@Serializable
data class PasswordChange(val oldPassword: String, val newPassword: String)

@Serializable
data class PasswordChanged(val ok: Boolean? = null, val requiresLogin: Boolean? = null)

/** The `data` of a write that carries nothing (`{}`). */
@Serializable
class EmptyData

// MARK: Money

object Money {
    /** 1250 halalas → «12.50 ر.س» / «SAR 12.50». Latin digits in both languages, as on the website. */
    fun text(minor: Int, lang: LanguageStore): String {
        val value = amount(minor)
        return if (lang.language.isArabic) "$value ر.س" else "SAR $value"
    }

    /** «12.50», and «0.00» for zero: the figure alone. */
    fun amount(minor: Int): String {
        val sign = if (minor < 0) "-" else ""
        val whole = kotlin.math.abs(minor) / 100
        val part = kotlin.math.abs(minor) % 100
        return sign + whole.toString() + "." + (if (part < 10) "0" else "") + part.toString()
    }

    /** What the daily-limit and monthly-limit boxes show: «3», «7.5», «12.25» (no trailing zeros). */
    fun plain(minor: Int): String {
        val whole = minor / 100
        val part = minor % 100
        if (part == 0) return whole.toString()
        if (part % 10 == 0) return whole.toString() + "." + (part / 10).toString()
        return whole.toString() + "." + (if (part < 10) "0" else "") + part.toString()
    }

    /** «7», «7.5», «7,5» and Arabic-Indic digits all mean a number of riyals; anything else is not (the same rule as the website). */
    fun parseRiyals(text: String): Double? {
        val digits = latinDigits(text)
        if (!Regex("^[0-9]{1,3}(\\.[0-9]{1,2})?$").matches(digits)) return null
        return digits.toDoubleOrNull()
    }

    /** Riyals as whole halalas, rounded as Swift's `.rounded()` does (half away from zero), never half-to-even. */
    fun minorOf(riyals: Double): Int {
        val scaled = riyals * 100
        val rounded = if (scaled >= 0) Math.floor(scaled + 0.5) else -Math.floor(-scaled + 0.5)
        return rounded.toInt()
    }

    /** The most a parent may set as a daily limit (the server refuses more). */
    const val maxDailyRiyals: Double = 100.0
    const val maxMonthlyRiyals: Double = 3000.0
    val dailyPresets: List<Int> = listOf(0, 3, 5, 10, 15, 20, 30)
}

/**
 * The text trimmed, with every non-Latin decimal digit («٣») written as a Latin one and «,» or «٫» as «.»: what the website accepts
 * as a number. Shared by [Money.parseRiyals] and [OnlinePayments.minor].
 */
internal fun latinDigits(text: String): String {
    val result = StringBuilder()
    for (character in text.trim()) {
        if (character.code > 127) {
            val value = Character.digit(character, 10)
            if (value >= 0) {
                result.append(value)
                continue
            }
        }
        result.append(if (character == ',' || character == '٫') '.' else character)
    }
    return result.toString()
}
