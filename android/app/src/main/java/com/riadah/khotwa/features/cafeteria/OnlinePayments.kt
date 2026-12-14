package com.riadah.khotwa.features.cafeteria

import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.ui.Tone
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.ui.graphics.vector.ImageVector
import kotlinx.serialization.Serializable
import java.net.URI
import java.net.URISyntaxException

// MARK: Online top-up (POST/GET /api/fushati/topup, docs/ONLINE-TOPUP.md)
//
// The parent pays on the payment provider's own page, opened in a browser tab over the app: this app never sees a card number. The wallet is
// credited by the server only after the provider itself confirms the payment, so the app's job is to open the page and, when the parent comes
// back, ask the server what happened.

/** What the server says about paying online: on only once the owner has added the payment provider's key. */
@Serializable
data class OnlineTopupConfig(
    val enabled: Boolean,
    val mode: String? = null,
    val minMinor: Int,
    val maxMinor: Int,
) {
    /** The provider's test mode: nothing real is charged. */
    val isTest: Boolean get() = mode == "test"
}

@Serializable
data class OnlinePaymentText(val ar: String, val en: String)

/**
 * One attempt to pay online, as the server tells it. `status`: created (waiting), paid (credited), failed, review (a person must look), refunded.
 */
@Serializable
data class OnlinePayment(
    val id: String,
    val status: String,
    val amountMinor: Int,
    val createdAt: String,
    val paidAt: String,
    val text: OnlinePaymentText,
    val checkoutUrl: String,
    /** False when the server could not ask the provider just now: the status is the last one it knows. */
    val verified: Boolean,
)

@Serializable
data class OnlinePaymentList(val payments: List<OnlinePayment>)

@Serializable
data class OnlinePaymentOne(val payment: OnlinePayment)

@Serializable
data class TopupStarted(val id: String, val url: String)

@Serializable
data class TopupBody(val cafeteriaId: String, val studentId: String, val amount: String)

/** The provider's page while the parent pays (`url` has passed [OnlinePayments.checkoutURL]). */
data class CheckoutPage(val paymentId: String, val url: String) {
    val id: String get() = paymentId
}

object OnlinePayments {
    /** Only the provider's own https page is ever opened: never another site, never a link with a password in it. */
    fun checkoutURL(text: String): String? {
        val url = try {
            URI(text)
        } catch (error: URISyntaxException) {
            return null
        }
        if (url.scheme != "https" || url.rawUserInfo != null) return null
        val host = url.host?.lowercase() ?: return null
        return if (host == "moyasar.com" || host.endsWith(".moyasar.com")) text else null
    }

    /** «50», «75.5», «٥٠», «50,5» → halalas; anything else (a sign, an exponent, three decimals, a thousand-riyal typo) is null. No floating point on the way. */
    fun minor(from: String): Int? {
        val digits = latinDigits(from)
        if (!Regex("^[0-9]{1,6}(\\.[0-9]{1,2})?$").matches(digits)) return null
        val parts = digits.split(".")
        val whole = parts[0].toIntOrNull() ?: return null
        val fraction = if (parts.size > 1) parts[1].padEnd(2, '0').take(2).toIntOrNull() ?: 0 else 0
        return whole * 100 + fraction
    }

    fun tone(status: String): Tone = when (status) {
        "paid" -> Tone.GREEN
        "created", "review" -> Tone.AMBER
        else -> Tone.SLATE
    }

    fun icon(status: String): ImageVector = when (status) {
        "paid" -> Icons.Rounded.Check
        "failed" -> Icons.Rounded.Close
        "refunded" -> Icons.Rounded.Replay
        else -> Icons.Rounded.Schedule
    }

    /** What the parent is told after the provider's page is closed. */
    fun outcome(payment: OnlinePayment?, lang: LanguageStore): String = when (payment?.status) {
        "paid" -> lang.t("تم الدفع وأُضيف المبلغ إلى الرصيد.", "Payment received and added to the balance.")
        "failed" -> lang.t("لم تكتمل عملية الدفع. لم يُضف أي مبلغ إلى الرصيد.", "The payment was not completed. Nothing was added to the balance.")
        "review" -> lang.t("عملية الدفع قيد المراجعة من المقصف قبل إضافة الرصيد.", "The payment is being reviewed by the cafeteria before the credit is added.")
        "refunded" -> lang.t("أُعيد المبلغ إليك ولم يُضف إلى الرصيد.", "The money was returned to you and not added to the balance.")
        else -> lang.t("لم يصلنا تأكيد الدفع بعد. إن كنت قد دفعت فسيُضاف الرصيد تلقائيًا خلال دقائق.", "The payment is not confirmed yet. If you paid, the credit is added automatically within minutes.")
    }
}
