package com.riadah.khotwa.features.cafeteria

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.features.parent.AlertStrip
import com.riadah.khotwa.features.parent.IconLabel
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/**
 * «Pay online»: the amount, then the payment provider's own page (mada, Apple Pay, STC Pay, cards), opened in a browser tab over the app
 * (Safari's sheet on iOS). The app never sees card details; the wallet is credited by the server once the provider confirms. When the parent
 * comes back from the provider's page, the app asks the server what happened.
 */
@Composable
fun OnlineTopUpCard(record: CafeRecord, config: OnlineTopupConfig, cafe: CafeStore) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var amount by remember { mutableStateOf("50") }
    val amounts = listOf(20, 50, 100, 200, 500)

    val minor = OnlinePayments.minor(amount)
    val canPay = record.cafeteria.isActive && !cafe.busy && !cafe.checking && minor != null &&
        minor >= config.minMinor && minor <= config.maxMinor

    // The provider's page: opened once the server gives it; when the app comes back to the front afterwards, the payment is checked
    // (the sheet's onDismiss on iOS).
    val page = cafe.checkout
    LaunchedEffect(page) {
        if (page != null) Share.openUrl(context, page.url)
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val currentRecord = rememberUpdatedState(record)
    DisposableEffect(lifecycle, cafe) {
        var away = false
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_PAUSE && cafe.checkout != null) {
                away = true
            } else if (event == Lifecycle.Event.ON_RESUME && away && cafe.checkout != null) {
                away = false
                cafe.checkout = null
                scope.launch { cafe.finishCheckout(currentRecord.value) }
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        IconLabel(lang.t("الدفع الإلكتروني", "Pay online"), Icons.Rounded.CreditCard, style = Type.headline, color = Tone.GREEN.ink, iconSize = 20.dp)
        Text(
            lang.t(
                "ادفع بمدى أو Apple Pay أو STC Pay أو بطاقة، ويُضاف الرصيد تلقائيًا بعد تأكيد الدفع.",
                "Pay with mada, Apple Pay, STC Pay or a card. The credit is added automatically once the payment is confirmed.",
            ),
            style = Type.footnote,
            color = Brand.secondary,
        )
        if (config.isTest) {
            AlertStrip(text = lang.t("وضع تجريبي: لا يُخصم أي مبلغ حقيقي.", "Test mode: no real money is charged."), icon = Icons.Rounded.Warning, tone = Tone.AMBER)
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(lang.t("المبلغ (ر.س)", "Amount (SAR)"), style = Type.subheadlineBold, color = Brand.text)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (value in amounts.filter { it * 100 >= config.minMinor && it * 100 <= config.maxMinor }) {
                    SoftButton(
                        text = "$value",
                        onClick = { amount = value.toString() },
                        tone = if (amount == value.toString()) Tone.GREEN else Tone.SLATE,
                    )
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                OutlinedTextField(
                    value = amount,
                    onValueChange = { amount = it },
                    placeholder = { Text("50") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Text(
                lang.t(
                    "من ${config.minMinor / 100} إلى ${config.maxMinor / 100} ريال في المرة الواحدة.",
                    "From ${config.minMinor / 100} to ${config.maxMinor / 100} SAR each time.",
                ),
                style = Type.caption,
                color = Brand.secondary,
            )
        }
        PrimaryButton(
            text = lang.t("ادفع الآن", "Pay now"),
            onClick = { if (minor != null) scope.launch { cafe.startOnlinePayment(record, minor = minor) } },
            enabled = canPay,
            loading = cafe.busy || cafe.checking,
            icon = Icons.Rounded.CreditCard,
        )
        if (cafe.checking) {
            IconLabel(lang.t("نتحقق من عملية الدفع…", "Checking your payment…"), Icons.Rounded.Schedule, style = Type.footnote, color = Tone.BLUE.ink, iconSize = 14.dp)
        }
        IconLabel(
            lang.t(
                "تتم عملية الدفع في صفحة مزوّد الدفع الآمنة. لا يرى التطبيق بيانات بطاقتك.",
                "The payment happens on the provider's secure page. The app never sees your card details.",
            ),
            Icons.Rounded.Lock,
            style = Type.footnote,
            color = Brand.secondary,
            iconSize = 14.dp,
        )
        val recent = cafe.onlinePayments.take(5)
        if (recent.isNotEmpty()) {
            Column {
                recent.forEachIndexed { index, payment ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(Money.text(payment.amountMinor, lang), style = Type.subheadlineBold, color = Brand.text, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(12.dp))
                        Pill(
                            text = if (lang.language.isArabic) payment.text.ar else payment.text.en,
                            tone = OnlinePayments.tone(payment.status),
                            icon = OnlinePayments.icon(payment.status),
                        )
                    }
                    if (index < recent.size - 1) HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                }
            }
        }
    }
}
