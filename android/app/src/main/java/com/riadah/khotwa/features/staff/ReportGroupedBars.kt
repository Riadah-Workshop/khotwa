package com.riadah.khotwa.features.staff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.Type
import kotlin.math.max

/**
 * The four colours the website's comparison charts use, one for each thing compared (a class, or a period). The names are written beside
 * them, so colour is never the only sign.
 */
object ReportSeriesPalette {
    val colors: List<ReportShade> = listOf(
        ReportShade(0x257DE0, 0x5B9FEA), ReportShade(0xF47230, 0xF79561),
        ReportShade(0x00B894, 0x2FD0AE), ReportShade(0xF2A600, 0xF5BC3D),
    )

    @Composable
    fun color(index: Int): Color = colors[index % colors.size].color
}

/** One thing compared (a class, or a period) and its colour. */
data class ReportSeries(val id: Int, val name: String)

/** One measure («الحضور», «الغياب», «التأخر») with its value for each thing compared (null: nothing recorded). */
data class ReportGroup(val id: String, val label: String, val values: List<Double?>)

/** The same measures for two periods, or for two to four classes: a group of bars for each measure, and the same numbers as a table. */
@Composable
fun ReportGroupedBars(title: String, note: String?, series: List<ReportSeries>, groups: List<ReportGroup>) {
    val lang = LocalLang.current
    val top = ReportScale.nice(groups.flatMap { it.values }.maxOfOrNull { it ?: 0.0 } ?: 0.0)
    val head = listOf(lang.t("المقياس", "Measure")) + series.map { it.name }
    val rows = groups.map { group -> listOf(group.label) + group.values.map { ReportLogic.rate(it) } }
    ReportFigure(title = title, note = note, head = head, rows = rows) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (item in series) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ReportDot(ReportSeriesPalette.color(item.id))
                        Text(item.name, style = Type.caption, color = Brand.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Row(
                    Modifier.fillMaxWidth().height(190.dp),
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    for (group in groups) {
                        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(
                                Modifier.fillMaxWidth().height(150.dp),
                                verticalAlignment = Alignment.Bottom,
                                horizontalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterHorizontally),
                            ) {
                                group.values.forEachIndexed { index, value ->
                                    GroupBar(value, ReportSeriesPalette.color(index), top, Modifier.weight(1f, fill = false))
                                }
                            }
                            Text(
                                group.label,
                                style = Type.caption2,
                                color = Brand.secondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.height(20.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GroupBar(value: Double?, color: Color, top: Double, modifier: Modifier) {
    val shown = value ?: 0.0
    val height = max(if (shown > 0) 3.0 else 0.0, 120 * (shown / top))
    val text = value?.let { ReportLogic.number(it) } ?: "—"
    Column(
        modifier.widthIn(max = 34.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.Bottom),
    ) {
        Text(
            text,
            style = TextStyle(fontSize = 10.sp, fontWeight = FontWeight.SemiBold).reportDigits(),
            color = Brand.text,
            maxLines = 1,
            softWrap = false,
        )
        Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(4.dp)).background(color))
    }
}
