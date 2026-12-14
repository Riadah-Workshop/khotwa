package com.riadah.khotwa.features.parent

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.features.cafestaff.ForcedPasswordView
import com.riadah.khotwa.features.common.AccountScreen
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import androidx.compose.runtime.remember

/** A round badge with the first letter of a name. */
@Composable
fun Avatar(name: String, tone: Tone = Tone.TEAL, size: Dp = 44.dp, onDark: Boolean = false) {
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(if (onDark) Color.White.copy(alpha = 0.22f) else tone.soft),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            name.trim().take(1),
            style = TextStyle(fontSize = (size.value * 0.42f).sp, fontWeight = FontWeight.Bold),
            color = if (onDark) Color.White else tone.ink,
            maxLines = 1,
        )
    }
}

object ChildTone {
    val cycle: List<Tone> = listOf(Tone.TEAL, Tone.BLUE, Tone.VIOLET, Tone.AMBER, Tone.GREEN)
    fun tone(index: Int): Tone = cycle[kotlin.math.abs(index) % cycle.size]
}

/** A row of the parent's children: tap one and every tab shows that child. Hidden when there is only one. */
@Composable
fun ChildSwitcher(store: ParentStore) {
    if (store.children.size <= 1) return
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(2.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        store.children.forEachIndexed { index, child ->
            val chosen = store.selected?.listID == child.listID
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(if (chosen) Brand.solid else Brand.card)
                    .clickable { store.select(child) }
                    .semantics { selected = chosen }
                    .padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Avatar(name = child.name, tone = ChildTone.tone(index), size = 30.dp, onDark = chosen)
                Text(
                    firstName(child.name),
                    style = Type.subheadlineBold,
                    color = if (chosen) Color.White else Brand.text,
                    maxLines = 1,
                )
            }
        }
    }
}

private fun firstName(full: String): String = full.trim().split(" ").firstOrNull { it.isNotEmpty() } ?: full

/** The green hero of a screen: a title, a big line under it, and room for a few facts. Text and icons inside are white. */
@Composable
fun HeroPanel(content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(24.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(elevation = 14.dp, shape = shape, ambientColor = Brand.deep.copy(alpha = 0.25f), spotColor = Brand.deep.copy(alpha = 0.25f))
            .clip(shape)
            .background(Brush.linearGradient(listOf(Brand.solid, Brand.deep)))
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        CompositionLocalProvider(LocalContentColor provides Color.White) { content() }
    }
}

/** A square shortcut on the home screen. */
@Composable
fun QuickTile(title: String, icon: ImageVector, tone: Tone = Tone.GREEN, badge: Int = 0, modifier: Modifier = Modifier, action: () -> Unit) {
    Column(
        modifier = modifier.clip(RoundedCornerShape(Brand.radius)).clickable(onClick = action).card(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box {
            Box(
                modifier = Modifier.size(46.dp).clip(RoundedCornerShape(14.dp)).background(tone.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(24.dp))
            }
            if (badge > 0) {
                Text(
                    if (badge > 99) "99+" else "$badge",
                    style = Type.caption2.copy(fontWeight = FontWeight.Bold),
                    color = Color.White,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 8.dp, y = (-6).dp)
                        .clip(CircleShape)
                        .background(Tone.RED.ink)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
        }
        Text(title, style = Type.subheadlineBold, color = Brand.text)
    }
}

/** A one-line notice with an arrow: «you have 3 unread messages». */
@Composable
fun AlertStrip(text: String, icon: ImageVector, tone: Tone = Tone.BLUE, action: (() -> Unit)? = null) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(tone.soft)
            .then(if (action != null) Modifier.clickable(onClick = action) else Modifier)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text(text, style = Type.subheadline.copy(fontWeight = FontWeight.Medium), color = Brand.text, modifier = Modifier.weight(1f))
        if (action != null) {
            Spacer(Modifier.width(4.dp))
            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary, modifier = Modifier.size(18.dp))
        }
    }
}

/** An icon before a line of text (SwiftUI's Label). The colour follows `color`, or the surrounding content colour. */
@Composable
fun IconLabel(
    text: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
    style: TextStyle = Type.subheadline,
    color: Color = Color.Unspecified,
    iconSize: Dp = 16.dp,
    maxLines: Int = Int.MAX_VALUE,
) {
    val tint = if (color == Color.Unspecified) LocalContentColor.current else color
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(iconSize))
        Spacer(Modifier.width(6.dp))
        Text(text, style = style, color = tint, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * A question before something that cannot be undone, with both buttons' words chosen by the screen (`.confirmationDialog` on iOS, whose
 * cancel button says «رجوع» or «لا» rather than ConfirmDialog's «إلغاء»).
 */
@Composable
fun ConfirmChoiceDialog(
    title: String,
    confirmLabel: String,
    cancelLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = true,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = { onDismiss(); onConfirm() }) {
                Text(confirmLabel, color = if (destructive) Tone.RED.ink else Brand.solid)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(cancelLabel) } },
        title = { Text(title) },
    )
}

/**
 * A parent signed in with the temporary password the school handed over: the password change, and nothing else, until a new one is chosen.
 * The server ends the session when it changes, so the parent signs in again and opens the usual home (ParentHome).
 */
@Composable
fun ParentPasswordFirst(account: Account) {
    val lang = LocalLang.current
    val store = remember { ParentStore() }
    ForcedPasswordView(
        account = account,
        note = lang.t(
            "كلمة المرور التي سلّمتها المدرسة مؤقتة. اختر كلمة مرور خاصة بك لمتابعة أبنائك.",
            "The password the school gave you is temporary. Choose your own to follow your children.",
        ),
        change = { old, new -> changeParentPassword(store, old, new, lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")) },
    )
}

/** «حسابي» of a parent: the common account screen plus the password. */
@Composable
fun ParentAccountView(account: Account, store: ParentStore) {
    val lang = LocalLang.current
    AccountScreen(
        account = account,
        changePassword = { old, new -> changeParentPassword(store, old, new, lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")) },
    )
}

/**
 * Null when the password changed, otherwise the text to show. The store's error is taken (and cleared) here: the follow-up tab shows
 * the store's errors in an alert, and this one belongs to the password screen.
 */
private suspend fun changeParentPassword(store: ParentStore, old: String, new: String, fallback: String): String? {
    store.actionError = null
    if (store.changePassword(old, new)) return null
    val text = store.actionError
    store.actionError = null
    return text ?: fallback
}
