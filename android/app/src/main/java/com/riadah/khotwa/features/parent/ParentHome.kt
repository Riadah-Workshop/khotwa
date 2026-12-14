package com.riadah.khotwa.features.parent

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Business
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.FamilyRestroom
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.Child
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.features.cafeteria.CafeRecord
import com.riadah.khotwa.features.cafeteria.CafeSection
import com.riadah.khotwa.features.cafeteria.CafeStore
import com.riadah.khotwa.features.cafeteria.CafeteriaScreen
import com.riadah.khotwa.features.cafeteria.Money
import com.riadah.khotwa.features.inbox.InboxRow
import com.riadah.khotwa.features.inbox.InboxScreen
import com.riadah.khotwa.features.inbox.InboxStore
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.TabItem
import com.riadah.khotwa.ui.TabsScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** The tabs of the parent's app. */
enum class ParentTab {
    HOME, FOLLOW, CAFETERIA, MESSAGES, ACCOUNT
}

/**
 * The parent's app: «الرئيسية» (today at a glance), «المتابعة» (attendance, cases, leave), «المقصف» (the cafeteria wallet),
 * «الرسائل» (notifications) and «حسابي».
 */
@Composable
fun ParentHome(account: Account) {
    val lang = LocalLang.current
    val store = remember { ParentStore() }
    val inbox = remember { InboxStore() }
    val cafe = remember { CafeStore() }
    val tab = remember { mutableStateOf(ParentTab.HOME) }
    val followSection = remember { mutableStateOf(FollowSection.ATTENDANCE) }
    val cafeSection = remember { mutableStateOf(CafeSection.TOP_UP) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        launch { store.load() }
        launch { inbox.load() }
        launch { cafe.loadRecords() }
    }

    // Back in the app (scenePhase .active on iOS): only the unread number is asked again.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val currentInbox = rememberUpdatedState(inbox)
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && currentInbox.value.list != null) {
                scope.launch { currentInbox.value.refreshCount() }
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    val pendingCount = store.leaves?.requests?.count { it.status == "pending" } ?: 0

    TabsScaffold(
        tabs = listOf(
            TabItem(ParentTab.HOME.name, lang.t("الرئيسية", "Home"), Icons.Rounded.Home) {
                HomeScreen(account = account, store = store, inbox = inbox, cafe = cafe, tab = tab, followSection = followSection, cafeSection = cafeSection)
            },
            TabItem(ParentTab.FOLLOW.name, lang.t("المتابعة", "Follow-up"), Icons.Rounded.CalendarMonth, badge = pendingCount) {
                FollowScreen(store = store, section = followSection)
            },
            TabItem(ParentTab.CAFETERIA.name, lang.t("المقصف", "Cafeteria"), Icons.Rounded.LocalCafe) {
                CafeteriaScreen(store = store, cafe = cafe, section = cafeSection)
            },
            TabItem(ParentTab.MESSAGES.name, lang.t("الرسائل", "Messages"), Icons.Rounded.Mail, badge = inbox.unread) {
                InboxScreen(store = inbox)
            },
            TabItem(ParentTab.ACCOUNT.name, lang.t("حسابي", "Account"), Icons.Rounded.AccountCircle) {
                ParentAccountView(account = account, store = store)
            },
        ),
        selected = tab.value.name,
        onSelect = { key -> tab.value = ParentTab.valueOf(key) },
    )
}

// MARK: Home

/** Today at a glance: the chosen child's status, what needs attention, shortcuts, the wallet and the latest messages. */
@Composable
fun HomeScreen(
    account: Account,
    store: ParentStore,
    inbox: InboxStore,
    cafe: CafeStore,
    tab: MutableState<ParentTab>,
    followSection: MutableState<FollowSection>,
    cafeSection: MutableState<CafeSection>,
) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val firstName = account.name.trim().split(" ").firstOrNull { it.isNotEmpty() } ?: ""

    ScreenScaffold(
        title = lang.t("الرئيسية", "Home"),
        refresh = {
            coroutineScope {
                launch { store.load() }
                launch { inbox.load() }
                launch { cafe.loadRecords() }
            }
        },
    ) {
        // The greeting.
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(lang.t("مرحبًا", "Welcome") + (if (firstName.isEmpty()) "" else "، $firstName"), style = Type.title2, color = Brand.text)
            Text(DateText.long(DateText.today(), lang.language), style = Type.subheadline, color = Brand.secondary)
        }
        val message = store.loadError
        val child = store.selected
        when {
            message != null && store.status == null -> LoadFailure(message) { scope.launch { store.load() } }
            store.status == null -> Loading()
            store.children.isEmpty() -> EmptyState(
                icon = Icons.Rounded.FamilyRestroom,
                title = lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"),
                message = lang.t(
                    "تواصل مع شؤون الطلاب في المدرسة لربط أبنائك برقم جوالك.",
                    "Contact the school's Student Affairs office to link your children to your mobile number.",
                ),
            )
            else -> {
                ChildSwitcher(store)
                if (child != null) {
                    ChildHero(child = child, showSchool = true)
                    HomeAlerts(child, store, inbox, cafe, tab, followSection, cafeSection)
                    HomeShortcuts(inbox, tab, followSection, cafeSection)
                    HomeWalletCard(child, cafe, tab)
                    HomeLatestMessages(inbox, tab)
                }
            }
        }
    }
}

// What needs the parent's attention, most useful first.
@Composable
private fun HomeAlerts(
    child: Child,
    store: ParentStore,
    inbox: InboxStore,
    cafe: CafeStore,
    tab: MutableState<ParentTab>,
    followSection: MutableState<FollowSection>,
    cafeSection: MutableState<CafeSection>,
) {
    val lang = LocalLang.current
    val openCases = child.cases.count { it.followStatus == "open" }
    val pending = store.leaves?.requests?.count { it.status == "pending" } ?: 0
    val records = cafe.records(child)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (inbox.unread > 0) {
            AlertStrip(
                text = lang.t("لديك ${inbox.unread} رسالة غير مقروءة", "You have ${inbox.unread} unread message(s)"),
                icon = Icons.Rounded.Mail,
                tone = Tone.BLUE,
            ) { tab.value = ParentTab.MESSAGES }
        }
        if (openCases > 0) {
            AlertStrip(
                text = lang.t("$openCases حالة قيد المتابعة لـ ", "$openCases case(s) being followed up for ") + firstWord(child.name),
                icon = Icons.Rounded.Warning,
                tone = Tone.AMBER,
            ) { followSection.value = FollowSection.CASES; tab.value = ParentTab.FOLLOW }
        }
        if (pending > 0) {
            AlertStrip(
                text = lang.t("$pending طلب استئذان بانتظار رد المدرسة", "$pending leave request(s) waiting for the school"),
                icon = Icons.Rounded.HourglassTop,
                tone = Tone.AMBER,
            ) { followSection.value = FollowSection.LEAVE; tab.value = ParentTab.FOLLOW }
        }
        for (record in records.take(1)) {
            if (record.cafeteria.isActive && record.balanceMinor <= 0) {
                AlertStrip(
                    text = lang.t("رصيد المقصف انتهى. اشحن الرصيد ليتمكن من الشراء.", "The cafeteria balance is empty. Add credit so purchases work."),
                    icon = Icons.Rounded.CreditCard,
                    tone = Tone.RED,
                ) { cafeSection.value = CafeSection.TOP_UP; tab.value = ParentTab.CAFETERIA }
            } else if (record.cafeteria.isActive && record.dailyLimitMinor > 0 && record.balanceMinor < record.dailyLimitMinor) {
                AlertStrip(
                    text = lang.t("الرصيد أقل من الحد اليومي.", "The balance is lower than the daily limit."),
                    icon = Icons.Rounded.CreditCard,
                    tone = Tone.AMBER,
                ) { cafeSection.value = CafeSection.TOP_UP; tab.value = ParentTab.CAFETERIA }
            }
        }
    }
}

@Composable
private fun HomeShortcuts(
    inbox: InboxStore,
    tab: MutableState<ParentTab>,
    followSection: MutableState<FollowSection>,
    cafeSection: MutableState<CafeSection>,
) {
    val lang = LocalLang.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            QuickTile(lang.t("طلب استئذان", "Request leave"), Icons.Rounded.EventAvailable, Tone.AMBER, modifier = Modifier.weight(1f)) {
                followSection.value = FollowSection.LEAVE
                tab.value = ParentTab.FOLLOW
            }
            QuickTile(lang.t("سجل الحضور", "Attendance"), Icons.Rounded.CalendarMonth, Tone.TEAL, modifier = Modifier.weight(1f)) {
                followSection.value = FollowSection.ATTENDANCE
                tab.value = ParentTab.FOLLOW
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            QuickTile(lang.t("شحن رصيد المقصف", "Add cafeteria credit"), Icons.Rounded.CreditCard, Tone.GREEN, modifier = Modifier.weight(1f)) {
                cafeSection.value = CafeSection.TOP_UP
                tab.value = ParentTab.CAFETERIA
            }
            QuickTile(lang.t("الرسائل", "Messages"), Icons.Rounded.Mail, Tone.BLUE, badge = inbox.unread, modifier = Modifier.weight(1f)) {
                tab.value = ParentTab.MESSAGES
            }
        }
    }
}

@Composable
private fun HomeWalletCard(child: Child, cafe: CafeStore, tab: MutableState<ParentTab>) {
    val lang = LocalLang.current
    val record = cafe.records(child).firstOrNull() ?: return
    Column(
        modifier = Modifier.clip(RoundedCornerShape(Brand.radius)).clickable { tab.value = ParentTab.CAFETERIA }.card(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconLabel(
                lang.t("مقصف فسحتي", "Fushati cafeteria"),
                Icons.Rounded.LocalCafe,
                style = Type.subheadlineBold,
                color = Tone.AMBER.ink,
                modifier = Modifier.weight(1f),
            )
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary, modifier = Modifier.size(18.dp))
        }
        Row(verticalAlignment = Alignment.Bottom) {
            Text(Money.amount(record.balanceMinor), style = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.Bold), color = Brand.text)
            Spacer(Modifier.width(6.dp))
            Text(lang.t("ر.س", "SAR"), style = Type.subheadlineBold, color = Brand.secondary, modifier = Modifier.padding(bottom = 5.dp))
            Spacer(Modifier.weight(1f))
            Text(lang.t("الرصيد الحالي", "Current balance"), style = Type.footnote, color = Brand.secondary, modifier = Modifier.padding(bottom = 6.dp))
        }
        SpendBar(spent = record.todaySpentMinor, limit = record.dailyLimitMinor)
        Text(spentLine(record, lang), style = Type.footnote, color = Brand.secondary)
    }
}

private fun spentLine(record: CafeRecord, lang: com.riadah.khotwa.core.LanguageStore): String {
    val spent = Money.text(record.todaySpentMinor, lang)
    val limit = Money.text(record.dailyLimitMinor, lang)
    return lang.t("صُرف اليوم ", "Spent today ") + spent + lang.t(" من ", " of ") + limit
}

@Composable
private fun HomeLatestMessages(inbox: InboxStore, tab: MutableState<ParentTab>) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val recent = inbox.items.take(2)
    if (recent.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(lang.t("آخر الرسائل", "Latest messages"), style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
            TextButton(onClick = { tab.value = ParentTab.MESSAGES }) {
                Text(lang.t("عرض الكل", "See all"), style = Type.subheadlineBold, color = Brand.solid)
            }
        }
        for (item in recent) {
            Box(Modifier.clip(RoundedCornerShape(Brand.radius)).clickable {
                scope.launch { inbox.open(item) }
                tab.value = ParentTab.MESSAGES
            }) {
                InboxRow(item = item)
            }
        }
    }
}

private fun firstWord(name: String): String = name.trim().split(" ").firstOrNull { it.isNotEmpty() } ?: name

/** «Spent today of the daily limit»: a thin bar that turns amber near the limit and red at it. */
@Composable
fun SpendBar(spent: Int, limit: Int) {
    val share = if (limit > 0) minOf(1.0, spent.toDouble() / limit.toDouble()) else (if (spent > 0) 1.0 else 0.0)
    val tone = if (share >= 1) Tone.RED else if (share >= 0.8) Tone.AMBER else Tone.GREEN
    Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(tone.soft)) {
        if (share > 0) {
            Box(
                Modifier
                    .fillMaxWidth(share.toFloat())
                    .widthIn(min = 8.dp)
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(tone.ink),
            )
        }
    }
}

/** The green panel of a child: name, school, and today's status with the three counters. */
@Composable
fun ChildHero(child: Child, showSchool: Boolean = false) {
    val lang = LocalLang.current
    HeroPanel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Avatar(name = child.name, size = 52.dp, onDark = true)
            Column(verticalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.weight(1f)) {
                Text(child.name, style = Type.title3.copy(fontWeight = FontWeight.Bold), maxLines = 2)
                Text(child.grade + " • " + child.classroom, style = Type.subheadline, modifier = Modifier.alpha(0.9f))
                val school = child.schoolName
                if (showSchool && !school.isNullOrEmpty()) {
                    IconLabel(school, Icons.Rounded.Business, style = Type.caption, iconSize = 13.dp, modifier = Modifier.alpha(0.85f))
                }
            }
        }
        val today = child.status(DateText.today())
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(Color.White.copy(alpha = 0.16f))
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                if (today != null) AttendanceStyle.icon(today) else Icons.Rounded.RadioButtonUnchecked,
                contentDescription = null,
                modifier = Modifier.size(28.dp),
            )
            Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(lang.t("اليوم", "Today"), style = Type.caption, modifier = Modifier.alpha(0.85f))
                Text(
                    if (today != null) AttendanceStyle.label(today, lang) else lang.t("لم يُسجَّل بعد", "Not recorded yet"),
                    style = Type.headline,
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            HeroCount(child, "present", lang.t("حضور", "Present"))
            HeroCount(child, "late", lang.t("تأخر", "Late"))
            HeroCount(child, "absent", lang.t("غياب", "Absent"))
        }
    }
}

@Composable
private fun RowScope.HeroCount(child: Child, key: String, title: String) {
    Column(
        modifier = Modifier
            .weight(1f)
            .clip(RoundedCornerShape(12.dp))
            .background(Color.White.copy(alpha = 0.12f))
            .padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text("${child.attendanceCounts[key] ?: 0}", style = Type.title3.copy(fontWeight = FontWeight.Bold))
        Text(title, style = Type.caption, modifier = Modifier.alpha(0.9f))
    }
}
