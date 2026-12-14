package com.riadah.khotwa.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** True while the phone is in dark mode (every colour below has a light and a dark value, as on iOS). */
val LocalDark = staticCompositionLocalOf { false }

private fun hex(value: Long): Color = Color(0xFF000000 or value)

/**
 * The school platform's seven tones (docs/DESIGN.md): green = good/main, amber = needs attention, red = absent/problem,
 * blue = information, violet = settings, teal = people, slate = neutral. The same values as ios/Khotwa/Core/Theme.swift.
 */
enum class Tone(private val light: Long, private val dark: Long) {
    GREEN(0x13775A, 0x5ED3A8),
    TEAL(0x0F7A83, 0x5CCFD8),
    BLUE(0x2563A8, 0x7AB0F0),
    VIOLET(0x6B46C1, 0xB59CF2),
    AMBER(0xA95A05, 0xF0B35A),
    RED(0xC53030, 0xFF8A8A),
    SLATE(0x475569, 0xA9B7C6);

    val ink: Color
        @Composable @ReadOnlyComposable get() = hex(if (LocalDark.current) dark else light)

    val soft: Color
        @Composable @ReadOnlyComposable get() = ink.copy(alpha = 0.14f)
}

object Brand {
    /** The solid green of buttons and the sign-in header. White text on it keeps its contrast in both appearances. */
    val solid = Color(0xFF13775A)
    val deep = Color(0xFF174F42)

    /** iOS's grouped background and the card on it. */
    val page: Color
        @Composable @ReadOnlyComposable get() = if (LocalDark.current) Color(0xFF000000) else Color(0xFFF2F2F7)
    val card: Color
        @Composable @ReadOnlyComposable get() = if (LocalDark.current) Color(0xFF1C1C1E) else Color(0xFFFFFFFF)

    /** The text colours: main, secondary (60%), and the thin lines between rows. */
    val text: Color
        @Composable @ReadOnlyComposable get() = if (LocalDark.current) Color(0xFFFFFFFF) else Color(0xFF000000)
    val secondary: Color
        @Composable @ReadOnlyComposable get() = if (LocalDark.current) Color(0x99EBEBF5) else Color(0x993C3C43)
    val separator: Color
        @Composable @ReadOnlyComposable get() = if (LocalDark.current) Color(0x5C545458) else Color(0x4A3C3C43)

    val radius = 18.dp
}

/** iOS's text styles (Dynamic Type at the default size), so the two apps read the same. */
object Type {
    val largeTitle = TextStyle(fontSize = 32.sp, lineHeight = 40.sp, fontWeight = FontWeight.Bold)
    val title = TextStyle(fontSize = 27.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold)
    val title2 = TextStyle(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold)
    val title3 = TextStyle(fontSize = 20.sp, lineHeight = 25.sp, fontWeight = FontWeight.SemiBold)
    val headline = TextStyle(fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold)
    val body = TextStyle(fontSize = 17.sp, lineHeight = 22.sp)
    val callout = TextStyle(fontSize = 16.sp, lineHeight = 21.sp)
    val subheadline = TextStyle(fontSize = 15.sp, lineHeight = 20.sp)
    val subheadlineBold = TextStyle(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
    val footnote = TextStyle(fontSize = 13.sp, lineHeight = 18.sp)
    val footnoteBold = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
    val caption = TextStyle(fontSize = 12.sp, lineHeight = 16.sp)
    val captionBold = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold)
    val caption2 = TextStyle(fontSize = 11.sp, lineHeight = 13.sp)
}

@Composable
fun KhotwaTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val scheme = if (dark) {
        darkColorScheme(
            primary = Color(0xFF5ED3A8),
            onPrimary = Color(0xFF00382A),
            secondary = Color(0xFF5ED3A8),
            background = Color(0xFF000000),
            surface = Color(0xFF1C1C1E),
            surfaceContainer = Color(0xFF1C1C1E),
            surfaceContainerHigh = Color(0xFF2C2C2E),
            surfaceContainerLow = Color(0xFF1C1C1E),
            error = Color(0xFFFF8A8A),
        )
    } else {
        lightColorScheme(
            primary = Brand.solid,
            onPrimary = Color.White,
            secondary = Brand.solid,
            background = Color(0xFFF2F2F7),
            surface = Color(0xFFFFFFFF),
            surfaceContainer = Color(0xFFFFFFFF),
            surfaceContainerHigh = Color(0xFFF2F2F7),
            surfaceContainerLow = Color(0xFFFFFFFF),
            error = Color(0xFFC53030),
        )
    }
    CompositionLocalProvider(LocalDark provides dark) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
