package com.riadah.khotwa.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.riadah.khotwa.core.LocalLang

// The shared pieces of every screen: the same set as ios/Khotwa/Core/Theme.swift and Features/Common/ChipBar.swift.

/** A white rounded card on the grey page, with the usual inner padding (`.card()` on iOS). */
@Composable
fun Modifier.card(padding: Dp = 16.dp): Modifier =
    this.fillMaxWidth()
        .clip(RoundedCornerShape(Brand.radius))
        .background(Brand.card)
        .padding(padding)

/** A card that holds rows (no inner padding; rows bring their own). */
@Composable
fun Modifier.groupCard(): Modifier = this.fillMaxWidth().clip(RoundedCornerShape(Brand.radius)).background(Brand.card)

/** The main button: full width, solid green (or a tone), white text. */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    tone: Tone? = null,
    icon: ImageVector? = null,
) {
    val color = tone?.ink ?: Brand.solid
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(color.copy(alpha = if (enabled) 1f else 0.4f))
            .clickable(enabled = enabled && !loading, onClick = onClick)
            .padding(vertical = 14.dp, horizontal = 16.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (loading) {
            CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        } else {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
            }
            Text(text, style = Type.headline, color = Color.White, textAlign = TextAlign.Center)
        }
    }
}

/** A light capsule button in a tone («Try again», «Open the website»). */
@Composable
fun SoftButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: Tone = Tone.GREEN,
    icon: ImageVector? = null,
    enabled: Boolean = true,
) {
    Row(
        modifier = modifier
            .clip(CircleShape)
            .background(tone.soft)
            .clickable(enabled = enabled, onClick = onClick)
            .alpha(if (enabled) 1f else 0.5f)
            .padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
        }
        Text(text, style = Type.subheadlineBold, color = tone.ink)
    }
}

/** A short coloured label: «حاضر», «بانتظار الرد». */
@Composable
fun Pill(text: String, tone: Tone = Tone.SLATE, icon: ImageVector? = null, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier.clip(CircleShape).background(tone.soft).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(12.dp))
            Spacer(Modifier.width(4.dp))
        }
        Text(text, style = Type.captionBold, color = tone.ink, maxLines = 1)
    }
}

/** A coloured figure with its caption. */
@Composable
fun StatTile(value: String, label: String, modifier: Modifier = Modifier, tone: Tone = Tone.GREEN, icon: ImageVector? = null) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(Brand.radius))
            .background(tone.soft)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (icon != null) Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(18.dp))
        Text(value, style = TextStyle(fontSize = 27.sp, fontWeight = FontWeight.Bold), color = tone.ink)
        Text(label, style = Type.footnote, color = Brand.secondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

/** Two tiles side by side (LazyVGrid with two columns on iOS). */
@Composable
fun TileRow(content: @Composable (Modifier) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        content(Modifier.weight(1f))
    }
}

@Composable
fun SectionHeader(title: String, detail: String? = null, modifier: Modifier = Modifier) {
    Row(modifier = modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = Type.headline, color = Brand.text, modifier = Modifier.weight(1f))
        if (detail != null) Text(detail, style = Type.footnote, color = Brand.secondary)
    }
}

@Composable
fun EmptyState(icon: ImageVector, title: String, message: String? = null, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(icon, contentDescription = null, tint = Brand.secondary, modifier = Modifier.size(40.dp))
        Text(title, style = Type.headline, color = Brand.text, textAlign = TextAlign.Center)
        if (message != null) Text(message, style = Type.subheadline, color = Brand.secondary, textAlign = TextAlign.Center)
    }
}

@Composable
fun LoadFailure(message: String, retry: () -> Unit) {
    val lang = LocalLang.current
    Column(
        modifier = Modifier.fillMaxWidth().padding(vertical = 30.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        EmptyState(icon = Icons.Rounded.WifiOff, title = message)
        SoftButton(lang.t("إعادة المحاولة", "Try again"), onClick = retry)
    }
}

/** A spinner in the middle of the page (ProgressView on iOS). */
@Composable
fun Loading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().padding(top = 60.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = Brand.solid)
    }
}

/** A thin horizontal bar with its figure: used for attendance and grade shares. Drawn from the leading side, so Arabic runs right to left. */
@Composable
fun ShareBar(label: String, value: Int, total: Int, tone: Tone = Tone.GREEN) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(Modifier.fillMaxWidth()) {
            Text(label, style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
            Text("$value", style = Type.subheadlineBold, color = Brand.text)
        }
        val share = if (total > 0) (value.toFloat() / total).coerceIn(0f, 1f) else 0f
        Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(tone.soft)) {
            if (value > 0) {
                Box(Modifier.fillMaxWidth(share.coerceAtLeast(0.02f)).fillMaxHeight().clip(CircleShape).background(tone.ink))
            }
        }
    }
}

/** One choice in a ChipBar; a badge above zero is shown as a red count. */
data class ChipItem<ID>(val id: ID, val label: String, val badge: Int = 0)

/** A row of choices that scrolls sideways: the chosen one is filled. Used where a segmented control would be too tight for Arabic words. */
@Composable
fun <ID> ChipBar(items: List<ChipItem<ID>>, selection: ID, onSelect: (ID) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for (item in items) {
            val selected = item.id == selection
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(if (selected) Brand.solid else Brand.card)
                    .clickable { onSelect(item.id) }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(item.label, style = Type.subheadlineBold, color = if (selected) Color.White else Brand.text)
                if (item.badge > 0) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        item.badge.toString(),
                        style = Type.caption2.copy(fontWeight = FontWeight.Bold),
                        color = Color.White,
                        modifier = Modifier.clip(CircleShape).background(Tone.RED.ink).padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }
        }
    }
}

/** A segmented choice of a few short options (Picker with .segmented on iOS). */
@Composable
fun <ID> Segmented(options: List<Pair<ID, String>>, selection: ID, onSelect: (ID) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Brand.separator.copy(alpha = 0.25f)).padding(2.dp),
    ) {
        for ((id, label) in options) {
            val selected = id == selection
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (selected) Brand.card else Color.Transparent)
                    .clickable { onSelect(id) }
                    .padding(vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = if (selected) Type.footnoteBold else Type.footnote, color = Brand.text, maxLines = 1)
            }
        }
    }
}

/** The search box above a list (.searchable on iOS). */
@Composable
fun SearchField(value: String, onChange: (String) -> Unit, placeholder: String, modifier: Modifier = Modifier) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = modifier.fillMaxWidth(),
        singleLine = true,
        placeholder = { Text(placeholder, style = Type.subheadline) },
        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
        trailingIcon = {
            if (value.isNotEmpty()) {
                IconButton(onClick = { onChange("") }) { Icon(Icons.Rounded.Close, contentDescription = LocalLang.current.t("مسح", "Clear")) }
            }
        },
        shape = RoundedCornerShape(12.dp),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = Brand.card,
            unfocusedContainerColor = Brand.card,
            unfocusedBorderColor = Color.Transparent,
            focusedBorderColor = Brand.solid,
        ),
    )
}

/** A row inside a group card: icon, title, optional detail, optional trailing content; a tap when `onClick` is given. */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    tone: Tone? = null,
    subtitle: String? = null,
    titleColor: Color? = null,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = tone?.ink ?: titleColor ?: Brand.solid, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(14.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = Type.body, color = titleColor ?: Brand.text)
            if (subtitle != null) Text(subtitle, style = Type.footnote, color = Brand.secondary)
        }
        if (trailing != null) trailing()
    }
}

/** The thin line between rows of a group card. */
@Composable
fun RowDivider(start: Dp = 16.dp) {
    HorizontalDivider(modifier = Modifier.padding(start = start), thickness = 0.5.dp, color = Brand.separator)
}

/** The grey caption above or under a group of rows (a List Section's header or footer on iOS). */
@Composable
fun GroupCaption(text: String, modifier: Modifier = Modifier) {
    Text(text, style = Type.footnote, color = Brand.secondary, modifier = modifier.padding(horizontal = 16.dp, vertical = 6.dp))
}

/** Padding used by most pages (18 on iOS). */
val PagePadding = PaddingValues(18.dp)
