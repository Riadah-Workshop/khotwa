package com.riadah.khotwa.features.cafeteria

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.features.parent.AlertStrip
import com.riadah.khotwa.features.parent.ChildSwitcher
import com.riadah.khotwa.features.parent.HeroPanel
import com.riadah.khotwa.features.parent.IconLabel
import com.riadah.khotwa.features.parent.ParentStore
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

enum class CafeSection {
    TOP_UP, STATEMENT, RULES, CARD
}

/** «المقصف»: the chosen child's cafeteria wallet (Fushati): balance, daily limit, adding credit, statement, rules and the QR card. */
@Composable
fun CafeteriaScreen(store: ParentStore, cafe: CafeStore, section: MutableState<CafeSection>) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    /** Only used when the child has a wallet in more than one cafeteria. */
    var chosenCafeteria by remember { mutableStateOf("") }

    val wallets = cafe.records(store.selected)
    val record = wallets.firstOrNull { it.cafeteria.id == chosenCafeteria } ?: wallets.firstOrNull()

    LaunchedEffect(record?.id ?: "") {
        cafe.clearDetails()
        if (record != null) cafe.loadDetails(record)
    }
    // A new section clears the last confirmation (onChange on iOS: not when the screen first opens).
    val sectionSeen = remember { mutableStateOf(section.value) }
    LaunchedEffect(section.value) {
        if (sectionSeen.value != section.value) {
            sectionSeen.value = section.value
            cafe.notice = null
        }
    }

    ScreenScaffold(
        title = lang.t("المقصف", "Cafeteria"),
        spacing = 14,
        refresh = {
            cafe.loadRecords()
            val current = cafe.records(store.selected).let { list -> list.firstOrNull { it.cafeteria.id == chosenCafeteria } ?: list.firstOrNull() }
            if (current != null) cafe.loadDetails(current)
        },
    ) {
        val loadMessage = cafe.loadError
        when {
            store.status == null -> Loading()
            store.children.isEmpty() -> EmptyState(
                icon = Icons.Rounded.FamilyRestroom,
                title = lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"),
            )
            else -> {
                ChildSwitcher(store)
                when {
                    loadMessage != null && !cafe.loaded -> LoadFailure(loadMessage) { scope.launch { cafe.loadRecords() } }
                    !cafe.loaded -> Loading()
                    wallets.isEmpty() -> EmptyState(
                        icon = Icons.Rounded.LocalCafe,
                        title = lang.t("لم يتم تفعيل مقصف فسحتي لهذه المدرسة بعد", "Fushati is not available at this school yet"),
                        message = lang.t(
                            "عند تفعيله ستظهر هنا محفظة ابنك وطريقة شحن الرصيد.",
                            "When it is switched on, your child's wallet and how to add credit appear here.",
                        ),
                    )
                    record != null -> {
                        val notice = cafe.notice
                        if (notice != null) AlertStrip(text = notice, icon = Icons.Rounded.CheckCircle, tone = Tone.GREEN)
                        if (wallets.size > 1) {
                            Segmented(
                                options = wallets.map { it.cafeteria.id to it.cafeteria.name },
                                selection = record.cafeteria.id,
                                onSelect = { chosenCafeteria = it },
                            )
                        }
                        for (alert in cafe.history?.alerts ?: emptyList()) {
                            val start = lang.t("رُفضت محاولة شراء بالبطاقة يوم ", "A purchase with the card was declined on ")
                            val end = lang.t(" لأن سجل الحضور يظهر غياب الطالب.", " because the attendance record shows the student absent.")
                            AlertStrip(text = start + alert.dayKey + end, icon = Icons.Rounded.Shield, tone = Tone.RED)
                        }
                        if (!record.cafeteria.isActive) {
                            AlertStrip(
                                text = lang.t("هذا المقصف موقوف حاليًا. الرصيد والسجل للمراجعة فقط.", "This cafeteria is switched off. Balance and history are for review only."),
                                icon = Icons.Rounded.Pause,
                                tone = Tone.AMBER,
                            )
                        }
                        WalletHero(record = record, pending = cafe.history?.transfers?.count { it.status == "pending" } ?: 0)
                        QuickLimitCard(record = record, cafe = cafe)
                        Segmented(
                            options = listOf(
                                CafeSection.TOP_UP to lang.t("شحن", "Add credit"),
                                CafeSection.STATEMENT to lang.t("الكشف", "Statement"),
                                CafeSection.RULES to lang.t("الحدود", "Rules"),
                                CafeSection.CARD to lang.t("البطاقة", "Card"),
                            ),
                            selection = section.value,
                            onSelect = { section.value = it },
                        )
                        when (section.value) {
                            CafeSection.TOP_UP -> TopUpSection(record = record, cafe = cafe)
                            CafeSection.STATEMENT -> StatementSection(record = record, cafe = cafe)
                            CafeSection.RULES -> key(record.id) { RulesSection(record = record, cafe = cafe) }
                            CafeSection.CARD -> CardSection(record = record, cafe = cafe)
                        }
                    }
                }
            }
        }
    }

    ErrorAlert(message = cafe.actionError, onDismiss = { cafe.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}

/** The balance, big, with today's and this month's spending. */
@Composable
fun WalletHero(record: CafeRecord, pending: Int) {
    val lang = LocalLang.current
    HeroPanel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconLabel(record.cafeteria.name, Icons.Rounded.LocalCafe, style = Type.subheadlineBold, modifier = Modifier.weight(1f))
            if (!record.purchasesAllowed) Pill(text = lang.t("الشراء موقوف", "Purchases off"), tone = Tone.AMBER, icon = Icons.Rounded.Pause)
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(lang.t("الرصيد الحالي", "Current balance"), style = Type.footnote, modifier = Modifier.alpha(0.85f))
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(Money.amount(record.balanceMinor), style = TextStyle(fontSize = 44.sp, fontWeight = FontWeight.Bold))
                Text(lang.t("ر.س", "SAR"), style = Type.headline, modifier = Modifier.alpha(0.9f).padding(bottom = 8.dp))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            WalletFact(lang.t("صُرف اليوم", "Spent today"), Money.text(record.todaySpentMinor, lang))
            WalletFact(lang.t("هذا الشهر", "This month"), Money.text(record.monthSpentMinor, lang))
        }
        if (pending > 0) {
            IconLabel(lang.t("$pending حوالة قيد المراجعة", "$pending transfer(s) in review"), Icons.Rounded.HourglassTop, style = Type.footnoteBold, iconSize = 14.dp)
        }
    }
}

@Composable
private fun RowScope.WalletFact(title: String, value: String) {
    Column(
        modifier = Modifier
            .weight(1f)
            .clip(RoundedCornerShape(12.dp))
            .background(Color.White.copy(alpha = 0.14f))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(title, style = Type.caption, modifier = Modifier.alpha(0.85f))
        Text(value, style = Type.subheadline.copy(fontWeight = FontWeight.Bold))
    }
}

/** The daily limit, one tap away: minus and plus, a few common amounts, and one Save. Only the daily limit is sent. */
@Composable
fun QuickLimitCard(record: CafeRecord, cafe: CafeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var text by remember(record.id, record.dailyLimitMinor) { mutableStateOf(Money.plain(record.dailyLimitMinor)) }

    val parsed = Money.parseRiyals(text)
    val current = record.dailyLimitMinor.toDouble() / 100
    val dirty = parsed != null && parsed != current && parsed <= Money.maxDailyRiyals
    val locked = !record.cafeteria.isActive || cafe.busy

    fun set(value: Double) {
        val clamped = minOf(Money.maxDailyRiyals, maxOf(0.0, Money.minorOf(value) / 100.0))
        text = Money.plain(Money.minorOf(clamped))
    }

    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        IconLabel(lang.t("الحد اليومي", "Daily limit"), Icons.Rounded.Speed, style = Type.headline, color = Tone.VIOLET.ink, iconSize = 20.dp)
        Text(
            lang.t("يتغير فورًا ويبقى كل يوم حتى تغيّره من جديد.", "Changes at once and stays every day until you change it again."),
            style = Type.footnote,
            color = Brand.secondary,
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            StepButton(Icons.Rounded.Remove, lang.t("أقل", "Less"), enabled = !locked && (parsed ?: current) > 0) { set((parsed ?: current) - 1) }
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            ) {
                BasicTextField(
                    value = text,
                    onValueChange = { text = it },
                    enabled = !locked,
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, color = Brand.text),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    cursorBrush = SolidColor(Brand.solid),
                    modifier = Modifier.widthIn(min = 70.dp, max = 140.dp),
                    decorationBox = { inner ->
                        Box(contentAlignment = Alignment.Center) {
                            if (text.isEmpty()) {
                                Text("0", style = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.Bold), color = Brand.secondary)
                            }
                            inner()
                        }
                    },
                )
                Text(lang.t("ر.س", "SAR"), style = Type.subheadlineBold, color = Brand.secondary, modifier = Modifier.padding(bottom = 7.dp))
            }
            StepButton(Icons.Rounded.Add, lang.t("أكثر", "More"), enabled = !locked && (parsed ?: current) < Money.maxDailyRiyals) {
                set((parsed ?: current) + 1)
            }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (preset in Money.dailyPresets) {
                SoftButton(
                    text = "$preset",
                    onClick = { set(preset.toDouble()) },
                    tone = if (parsed == preset.toDouble()) Tone.GREEN else Tone.SLATE,
                    enabled = !locked,
                )
            }
        }
        when {
            parsed == null -> Text(lang.t("اكتب رقمًا صحيحًا مثل 10 أو 7.5", "Enter a valid number like 10 or 7.5"), style = Type.footnote, color = Tone.RED.ink)
            parsed > Money.maxDailyRiyals -> Text(lang.t("الحد الأقصى 100 ر.س", "The most allowed is SAR 100"), style = Type.footnote, color = Tone.RED.ink)
            parsed == 0.0 -> Text(lang.t("لن يتمكن من الشراء.", "Purchases will be blocked."), style = Type.footnote, color = Tone.AMBER.ink)
        }
        PrimaryButton(
            text = if (dirty) lang.t("حفظ الحد", "Save limit") else lang.t("الحد محفوظ", "Limit is saved"),
            onClick = { scope.launch { cafe.saveDaily(record, riyals = Money.plain(Money.minorOf(parsed ?: 0.0))) } },
            enabled = !locked && dirty,
            loading = cafe.busy,
            tone = Tone.VIOLET,
            icon = Icons.Rounded.Check,
        )
    }
}

@Composable
private fun StepButton(icon: ImageVector, label: String, enabled: Boolean, action: () -> Unit) {
    Box(
        modifier = Modifier
            .size(48.dp)
            .clip(CircleShape)
            .background(Tone.VIOLET.soft)
            .clickable(enabled = enabled, onClick = action)
            .alpha(if (enabled) 1f else 0.4f),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = label, tint = Tone.VIOLET.ink, modifier = Modifier.size(24.dp))
    }
}
