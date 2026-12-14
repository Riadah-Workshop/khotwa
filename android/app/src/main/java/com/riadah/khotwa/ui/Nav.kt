package com.riadah.khotwa.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.riadah.khotwa.core.LocalLang
import kotlinx.coroutines.launch

// Navigation as on iOS: a stack per tab (NavigationStack), the pages under the top one kept alive so that going back finds them as they
// were (their lists, their scroll, their loaded data); sheets over the whole screen (.sheet / .fullScreenCover).

/** One page pushed on a stack. */
class NavEntry(val id: Long, val content: @Composable () -> Unit)

/** The pages pushed above a stack's first page. */
class Navigator {
    private var counter = 0L
    val entries = mutableStateListOf<NavEntry>()

    val depth: Int get() = entries.size

    fun push(content: @Composable () -> Unit) {
        entries.add(NavEntry(++counter, content))
    }

    fun pop() {
        if (entries.isNotEmpty()) entries.removeAt(entries.lastIndex)
    }

    fun popToRoot() {
        entries.clear()
    }
}

val LocalNavigator = staticCompositionLocalOf<Navigator?> { null }

/** How deep the page being drawn sits in its stack: 0 is the first page (no back arrow). */
val LocalDepth = staticCompositionLocalOf { 0 }

/** Closes the sheet the page is in (null outside a sheet). */
val LocalSheetClose = staticCompositionLocalOf<(() -> Unit)?> { null }

/** A stack: the first page, then every pushed page above it. Pages under the top one stay composed but are hidden and silent. */
@Composable
fun NavStack(navigator: Navigator = remember { Navigator() }, handleBack: Boolean = true, root: @Composable () -> Unit) {
    if (handleBack) {
        BackHandler(enabled = navigator.depth > 0) { navigator.pop() }
    }
    CompositionLocalProvider(LocalNavigator provides navigator) {
        Box(Modifier.fillMaxSize()) {
            val top = navigator.depth
            Layer(hidden = top > 0) {
                CompositionLocalProvider(LocalDepth provides 0) { root() }
            }
            navigator.entries.forEachIndexed { index, entry ->
                key(entry.id) {
                    Layer(hidden = index + 1 < top) {
                        CompositionLocalProvider(LocalDepth provides index + 1) { entry.content() }
                    }
                }
            }
        }
    }
}

@Composable
private fun Layer(hidden: Boolean, content: @Composable () -> Unit) {
    val modifier = if (hidden) Modifier.fillMaxSize().alpha(0f).clearAndSetSemantics { } else Modifier.fillMaxSize()
    Box(modifier) { content() }
}

/** One tab of a role's home. */
class TabItem(
    val key: String,
    val label: String,
    val icon: ImageVector,
    val badge: Int = 0,
    val content: @Composable () -> Unit,
)

/**
 * The bar of tabs at the bottom (TabView). Every tab has its own stack; a tab opened once stays alive when another is chosen, and
 * pressing the chosen tab again goes back to its first page. Back on a tab's first page goes to the first tab, then leaves the app.
 */
@Composable
fun TabsScaffold(tabs: List<TabItem>, selected: String? = null, onSelect: ((String) -> Unit)? = null) {
    var own by rememberSaveable { mutableStateOf(tabs.firstOrNull()?.key ?: "") }
    val current = selected ?: own
    val choose: (String) -> Unit = { key -> if (onSelect != null) onSelect(key) else own = key }
    val navigators = remember { mutableMapOf<String, Navigator>() }
    val opened = remember { mutableStateListOf<String>() }
    if (current !in opened) opened.add(current)
    val currentNavigator = navigators.getOrPut(current) { Navigator() }

    BackHandler(enabled = currentNavigator.depth > 0) { currentNavigator.pop() }
    BackHandler(enabled = currentNavigator.depth == 0 && tabs.isNotEmpty() && current != tabs.first().key) { choose(tabs.first().key) }

    Scaffold(
        containerColor = Brand.page,
        contentWindowInsets = WindowInsets(0),
        bottomBar = {
            NavigationBar(containerColor = Brand.card) {
                for (tab in tabs) {
                    val isOn = tab.key == current
                    NavigationBarItem(
                        selected = isOn,
                        onClick = {
                            if (isOn) navigators[tab.key]?.popToRoot() else choose(tab.key)
                        },
                        icon = {
                            if (tab.badge > 0) {
                                BadgedBox(badge = { Badge { Text(if (tab.badge > 99) "99+" else tab.badge.toString()) } }) {
                                    Icon(tab.icon, contentDescription = null)
                                }
                            } else {
                                Icon(tab.icon, contentDescription = null)
                            }
                        },
                        label = { Text(tab.label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = Type.caption2) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = Brand.solid,
                            selectedTextColor = Brand.solid,
                            indicatorColor = Tone.GREEN.soft,
                        ),
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            for (tab in tabs) {
                if (tab.key !in opened) continue
                key(tab.key) {
                    Layer(hidden = tab.key != current) {
                        NavStack(navigator = navigators.getOrPut(tab.key) { Navigator() }, handleBack = false) { tab.content() }
                    }
                }
            }
        }
    }
}

/** The top bar of a page: its title, a back arrow below the first page (or Close in a sheet), and its own buttons. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun KhotwaTopBar(title: String, actions: @Composable RowScope.() -> Unit = {}, onBack: (() -> Unit)? = null) {
    val lang = LocalLang.current
    val navigator = LocalNavigator.current
    val depth = LocalDepth.current
    val close = LocalSheetClose.current
    val back: (() -> Unit)? = onBack ?: when {
        depth > 0 && navigator != null -> ({ navigator.pop() })
        close != null -> close
        else -> null
    }
    TopAppBar(
        title = { Text(title, style = Type.title3, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = {
            if (back != null) {
                val isClose = onBack == null && depth == 0 && close != null
                IconButton(onClick = back) {
                    Icon(
                        if (isClose) Icons.Rounded.Close else Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = if (isClose) lang.t("إغلاق", "Close") else lang.t("رجوع", "Back"),
                    )
                }
            }
        },
        actions = actions,
        colors = TopAppBarDefaults.topAppBarColors(containerColor = Brand.page, scrolledContainerColor = Brand.page),
    )
}

/**
 * A page that scrolls: top bar, pull to refresh when `refresh` is given, and the content in a padded column with 16 between blocks.
 * Most screens of the app are this (ScrollView + VStack + .refreshable on iOS).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScreenScaffold(
    title: String,
    actions: @Composable RowScope.() -> Unit = {},
    refresh: (suspend () -> Unit)? = null,
    bottomBar: @Composable () -> Unit = {},
    spacing: Int = 16,
    contentPadding: PaddingValues = PagePadding,
    content: @Composable ColumnScope.() -> Unit,
) {
    PageFrame(title, actions, bottomBar) {
        RefreshBox(refresh) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(contentPadding),
                verticalArrangement = Arrangement.spacedBy(spacing.dp),
            ) {
                content()
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}

/** The same frame around a long list (List / LazyVStack on iOS). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ListScaffold(
    title: String,
    actions: @Composable RowScope.() -> Unit = {},
    refresh: (suspend () -> Unit)? = null,
    header: @Composable ColumnScope.() -> Unit = {},
    bottomBar: @Composable () -> Unit = {},
    spacing: Int = 10,
    contentPadding: PaddingValues = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 24.dp),
    content: LazyListScope.() -> Unit,
) {
    PageFrame(title, actions, bottomBar) {
        Column(Modifier.fillMaxSize()) {
            header()
            RefreshBox(refresh) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = contentPadding,
                    verticalArrangement = Arrangement.spacedBy(spacing.dp),
                    content = content,
                )
            }
        }
    }
}

/** A page with a bar and free content (a form, a camera). */
@Composable
fun PageFrame(
    title: String,
    actions: @Composable RowScope.() -> Unit = {},
    bottomBar: @Composable () -> Unit = {},
    content: @Composable () -> Unit,
) {
    Scaffold(
        containerColor = Brand.page,
        contentWindowInsets = WindowInsets(0),
        topBar = { KhotwaTopBar(title, actions) },
        bottomBar = bottomBar,
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).imePadding()) { content() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RefreshBox(refresh: (suspend () -> Unit)?, content: @Composable () -> Unit) {
    if (refresh == null) {
        Box(Modifier.fillMaxSize()) { content() }
        return
    }
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = {
            scope.launch {
                refreshing = true
                try { refresh() } finally { refreshing = false }
            }
        },
        modifier = Modifier.fillMaxSize(),
    ) { content() }
}

/**
 * A sheet over the whole screen with its own stack (a .sheet holding a NavigationStack on iOS). The first page's bar shows Close.
 * `onDismiss` runs when it is closed by Close, Back or `LocalSheetClose`.
 */
@Composable
fun FullSheet(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    val navigator = remember { Navigator() }
    Dialog(
        onDismissRequest = { if (navigator.depth > 0) navigator.pop() else onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Box(Modifier.fillMaxSize().background(Brand.page)) {
            CompositionLocalProvider(LocalSheetClose provides onDismiss) {
                NavStack(navigator = navigator, handleBack = false) { content() }
            }
        }
    }
}

/** The alert iOS shows for a failed action (`.alert(...)` bound to an error text). */
@Composable
fun ErrorAlert(message: String?, onDismiss: () -> Unit, title: String? = null) {
    if (message == null) return
    val lang = LocalLang.current
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { TextButton(onClick = onDismiss) { Text(lang.t("حسنًا", "OK")) } },
        title = { Text(title ?: lang.t("تعذّر الإجراء", "That didn't work")) },
        text = { Text(message) },
    )
}

/** A question before something that cannot be undone (`.confirmationDialog` on iOS). */
@Composable
fun ConfirmDialog(
    title: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    message: String? = null,
    destructive: Boolean = false,
) {
    val lang = LocalLang.current
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = { onDismiss(); onConfirm() }) {
                Text(confirmLabel, color = if (destructive) Tone.RED.ink else Brand.solid)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(lang.t("إلغاء", "Cancel")) } },
        title = { Text(title) },
        text = message?.let { { Text(it) } },
    )
}

/** A short notice with one button (`.alert` with a message on iOS: «Saved», «Sent»). */
@Composable
fun NoticeDialog(title: String, message: String? = null, button: String? = null, onDismiss: () -> Unit) {
    val lang = LocalLang.current
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = { TextButton(onClick = onDismiss) { Text(button ?: lang.t("حسنًا", "OK")) } },
        title = { Text(title) },
        text = message?.let { { Text(it) } },
    )
}

