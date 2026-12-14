package com.riadah.khotwa.features.cafestaff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Restaurant
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.features.common.AccountScreen
import com.riadah.khotwa.features.common.PasswordChangeScreen
import com.riadah.khotwa.features.inbox.InboxScreen
import com.riadah.khotwa.features.inbox.InboxStore
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.TabItem
import com.riadah.khotwa.ui.TabsScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** The tabs of the cafeteria staff app. Which ones appear depends on what the server lets this person do in the chosen cafeteria. */
enum class StaffTab(val key: String) {
    SELL("sell"),
    TRANSFERS("transfers"),
    MENU("menu"),
    SALES("sales"),
    MESSAGES("messages");

    fun title(lang: LanguageStore): String = when (this) {
        SELL -> lang.t("البيع", "Sell")
        TRANSFERS -> lang.t("الحوالات", "Transfers")
        MENU -> lang.t("القائمة", "Menu")
        SALES -> lang.t("المبيعات", "Sales")
        MESSAGES -> lang.t("الرسائل", "Messages")
    }

    val icon: ImageVector
        get() = when (this) {
            SELL -> Icons.Rounded.QrCodeScanner
            TRANSFERS -> Icons.Rounded.Payments
            MENU -> Icons.Rounded.Restaurant
            SALES -> Icons.Rounded.BarChart
            MESSAGES -> Icons.Rounded.Mail
        }
}

/** The tabs this person sees in the chosen cafeteria. */
fun staffTabs(store: CafeStaffStore): List<StaffTab> {
    val list = mutableListOf<StaffTab>()
    if (store.can("pos")) list.add(StaffTab.SELL)
    if (store.can("transfers_review")) list.add(StaffTab.TRANSFERS)
    if (store.can("menu_manage") || store.can("menu_propose") || store.can("inventory_view") || store.can("inventory_manage")) list.add(StaffTab.MENU)
    if (store.can("sales_view") || store.can("balances_view") || store.can("reports")) list.add(StaffTab.SALES)
    list.add(StaffTab.MESSAGES)
    return list
}

/**
 * The cafeteria staff app (administrator or agent): «البيع» (the till), «الحوالات», «القائمة والمخزون», «المبيعات», «الرسائل».
 * The account, the language and the cafeteria switcher sit in the menu at the top of every screen.
 * Cafeterias, agents, subscription and presence stay on the website.
 */
@Composable
fun CafeStaffHome(account: Account) {
    val lang = LocalLang.current
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    val store = remember { CafeStaffStore() }
    val inbox = remember { InboxStore() }
    var tab by rememberSaveable { mutableStateOf(StaffTab.SELL) }
    var showAccount by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        coroutineScope {
            launch { store.load() }
            launch { inbox.load() }
        }
    }

    // Back in the foreground (scenePhase becoming active on iOS): the data again, and the unread count. The first resume is the opening.
    DisposableEffect(lifecycleOwner) {
        var seenFirst = false
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                if (seenFirst) {
                    scope.launch {
                        store.load()
                        if (inbox.list != null) inbox.refreshCount()
                    }
                }
                seenFirst = true
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val tabs = staffTabs(store)
    LaunchedEffect(store.data, store.selectedCafeId) {
        if (tab !in tabs) tabs.firstOrNull()?.let { tab = it }
    }

    val accountNote = lang.t(
        "الأقسام الإدارية (المقاصف والموظفون والاشتراك والحضور) تبقى في موقع خطوة.",
        "Administration (cafeterias, staff, subscription, presence) stays on the Khotwa website.",
    )

    /** The password change, as the shared screen wants it: the error text, or null when it worked. */
    val changeFromStore: suspend (String, String) -> String? = { old, new ->
        if (store.changePassword(old, new)) {
            null
        } else {
            val text = store.actionError ?: lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")
            store.actionError = null
            text
        }
    }

    val topMenu: @Composable () -> Unit = { StaffTopMenu(store, onAccount = { showAccount = true }) }

    when {
        store.data == null -> {
            val message = store.loadError
            if (message != null) {
                Column(
                    Modifier.fillMaxSize().background(Brand.page),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    LoadFailure(message) { scope.launch { store.load() } }
                    SoftButton(lang.t("تسجيل الخروج", "Sign out"), onClick = { scope.launch { session.signOut() } }, tone = Tone.SLATE)
                }
            } else {
                Box(Modifier.fillMaxSize().background(Brand.page), contentAlignment = Alignment.Center) { Loading() }
            }
        }
        store.mustChangePassword -> ForcedPasswordView(account, change = changeFromStore)
        store.cafes.isEmpty() -> {
            PageFrame(title = "", actions = {
                IconButton(onClick = { showAccount = true }) {
                    Icon(Icons.Rounded.AccountCircle, contentDescription = lang.t("حسابي", "Account"))
                }
            }) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    EmptyState(
                        icon = Icons.Rounded.LocalCafe,
                        title = lang.t("لا يوجد مقصف مرتبط بحسابك", "No cafeteria is linked to your account"),
                        message = lang.t("اطلب من مدير المقصف ربط حسابك بمقصف.", "Ask the cafeteria manager to link your account to a cafeteria."),
                    )
                }
            }
        }
        else -> {
            TabsScaffold(
                tabs = tabs.map { item ->
                    val badge = when (item) {
                        StaffTab.TRANSFERS -> store.pendingTransfers.size
                        StaffTab.MESSAGES -> inbox.unread
                        else -> 0
                    }
                    TabItem(item.key, item.title(lang), item.icon, badge) {
                        when (item) {
                            StaffTab.SELL -> SellScreen(store, topMenu)
                            StaffTab.TRANSFERS -> StaffTransfersScreen(store, topMenu)
                            StaffTab.MENU -> StaffMenuScreen(store, topMenu)
                            StaffTab.SALES -> StaffSalesScreen(store, topMenu)
                            StaffTab.MESSAGES -> InboxScreen(store = inbox, leading = topMenu)
                        }
                    }
                },
                selected = tab.key,
                onSelect = { key -> StaffTab.entries.firstOrNull { it.key == key }?.let { tab = it } },
            )
            // The pages' alert (one per tab on iOS); a sheet with its own alert keeps it for itself.
            if (tab != StaffTab.MESSAGES && !store.sheetShown && !showAccount) {
                ErrorAlert(
                    message = store.actionError,
                    onDismiss = { store.actionError = null },
                    title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
                )
            }
        }
    }

    if (showAccount) {
        FullSheet(onDismiss = { showAccount = false }) {
            AccountScreen(account, note = accountNote, changePassword = changeFromStore)
        }
    }
}

/** The cafeteria (when there are several) and the account, on every screen. */
@Composable
fun StaffTopMenu(store: CafeStaffStore, onAccount: () -> Unit) {
    val lang = LocalLang.current
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier.clip(RoundedCornerShape(10.dp)).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { open = true }) {
                Icon(Icons.Rounded.AccountCircle, contentDescription = lang.t("حسابي", "Account"), tint = Brand.solid)
            }
            val name = store.cafe?.name
            if (name != null && store.cafes.size > 1) {
                TextButton(onClick = { open = true }) {
                    Text(name, style = Type.footnote, color = Brand.solid, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 140.dp))
                }
            }
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            if (store.cafes.size > 1) {
                Text(
                    lang.t("المقصف", "Cafeteria"),
                    style = Type.footnote,
                    color = Brand.secondary,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                )
                for (cafe in store.cafes) {
                    DropdownMenuItem(
                        text = { Text(cafe.name) },
                        onClick = {
                            open = false
                            store.selectedCafeId = cafe.id
                            store.newSale()
                        },
                        leadingIcon = {
                            if (cafe.id == store.cafe?.id) Icon(Icons.Rounded.Check, contentDescription = null) else Spacer(Modifier.size(24.dp))
                        },
                    )
                }
                HorizontalDivider()
            }
            DropdownMenuItem(
                text = { Text(lang.t("حسابي", "Account")) },
                onClick = {
                    open = false
                    onAccount()
                },
                leadingIcon = { Icon(Icons.Rounded.AccountCircle, contentDescription = null) },
            )
        }
    }
}

/**
 * «غيّر كلمة المرور المؤقتة»: the server refuses everything else until the temporary password the administrator gave is replaced.
 * «اختر كلمة مرور جديدة»: shown instead of the home while the password is a temporary one (cafeteria staff, and parents: ParentPasswordFirst).
 *
 * @param note what the strip at the top says; cafeteria staff see the default.
 */
@Composable
fun ForcedPasswordView(account: Account, note: String? = null, change: suspend (String, String) -> String?) {
    val lang = LocalLang.current
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().background(Brand.page).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { scope.launch { session.signOut() } }, enabled = !session.busy) {
                Text(lang.t("تسجيل الخروج", "Sign out"), color = Brand.solid)
            }
        }
        Row(
            Modifier
                .padding(horizontal = 18.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Tone.AMBER.soft)
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Key, contentDescription = null, tint = Tone.AMBER.ink, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(10.dp))
            Text(
                note ?: lang.t(
                    "كلمة المرور الحالية مؤقتة. اختر كلمة مرور جديدة لتبدأ العمل.",
                    "Your current password is temporary. Choose a new one to start working.",
                ),
                style = Type.subheadline,
                color = Brand.text,
            )
        }
        Box(Modifier.weight(1f)) {
            PasswordChangeScreen(change)
        }
    }
}
