package com.riadah.khotwa.features.staff

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.LocalDark
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow

/** A colour with its light and dark values (Color(light:dark:) on iOS). */
data class ReportShade(val light: Long, val dark: Long) {
    val color: Color
        @Composable get() = Color(0xFF000000 or (if (LocalDark.current) dark else light))
}

/** The three colours of the website's report charts («حاضر», «متأخر», «غائب»). Every figure is also written out, so colour is never the only sign. */
object ReportPalette {
    val present: Color
        @Composable get() = ReportShade(0x25A789, 0x3CC4A4).color
    val late: Color
        @Composable get() = ReportShade(0x5C78BD, 0x8AA3E0).color
    val absent: Color
        @Composable get() = ReportShade(0xDC7786, 0xE892A0).color
}

/** Figures in a table or beside a bar line up (monospacedDigit on iOS). */
internal fun TextStyle.reportDigits(): TextStyle = copy(fontFeatureSettings = "tnum")

/** A chart with its title and note, and the same numbers as a table («عرض كجدول»), as on the website. */
@Composable
fun ReportFigure(
    title: String,
    note: String? = null,
    head: List<String>,
    rows: List<List<String>>,
    content: @Composable () -> Unit,
) {
    val lang = LocalLang.current
    var asTable by remember { mutableStateOf(false) }
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = Type.headline, color = Brand.text)
                if (note != null) Text(note, style = Type.footnote, color = Brand.secondary)
            }
            Spacer(Modifier.width(8.dp))
            Text(
                if (asTable) lang.t("عرض كرسم", "View as chart") else lang.t("عرض كجدول", "View as table"),
                style = Type.footnoteBold,
                color = Brand.solid,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable { asTable = !asTable }.padding(4.dp),
            )
        }
        if (asTable) ReportTable(head, rows) else content()
    }
}

@Composable
private fun ReportTable(head: List<String>, rows: List<List<String>>) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        TableLine(head, bold = true)
        for (row in rows) {
            HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
            TableLine(row, bold = false)
        }
    }
}

@Composable
private fun TableLine(cells: List<String>, bold: Boolean) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        cells.forEachIndexed { index, cell ->
            Text(
                cell,
                style = (if (bold) Type.captionBold else Type.caption).reportDigits(),
                color = Brand.text,
                textAlign = if (index == 0) TextAlign.Start else TextAlign.End,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** A small coloured dot before a name (the legend of a chart). */
@Composable
internal fun ReportDot(color: Color, size: Int = 10) {
    Box(Modifier.size(size.dp).clip(CircleShape).background(color))
}

private class ReportSplitPart(val id: String, val name: String, val value: Int, val color: Color)

/** How the recorded days split between present, late and absent: one bar, and the figures under it. */
@Composable
fun ReportSplitBar(totals: ReportTotals) {
    val lang = LocalLang.current
    val parts = listOf(
        ReportSplitPart("present", lang.t("حاضر دون تأخر", "Present on time"), totals.present, ReportPalette.present),
        ReportSplitPart("late", lang.t("حضر متأخراً", "Late"), totals.late, ReportPalette.late),
        ReportSplitPart("absent", lang.t("غائب", "Absent"), totals.absent, ReportPalette.absent),
    )
    fun share(value: Int): String = ReportLogic.rate(ReportLogic.percent(value, totals.recorded))
    ReportFigure(
        title = lang.t("توزيع الحضور والتأخر والغياب", "How the recorded days split"),
        note = lang.t("كل يوم رُصد فيه طالب، بحسب حالته.", "Every recorded student-day, by status."),
        head = listOf(lang.t("الحالة", "Status"), lang.t("أيام الطلاب", "Student-days"), lang.t("النسبة", "Share")),
        rows = parts.map { listOf(it.name, it.value.toString(), share(it.value)) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            // The bar runs from the leading side, so in Arabic present starts on the right (an HStack on iOS).
            Row(Modifier.fillMaxWidth().height(22.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                for (part in parts.filter { it.value > 0 }) {
                    Box(
                        Modifier
                            .weight(part.value.toFloat())
                            .widthIn(min = 2.dp)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(4.dp))
                            .background(part.color),
                    )
                }
            }
            for (part in parts) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ReportDot(part.color)
                    Text(part.name, style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                    Text(part.value.toString(), style = Type.subheadlineBold.reportDigits(), color = Brand.text)
                    Text(share(part.value), style = Type.footnote.reportDigits(), color = Brand.secondary)
                }
            }
        }
    }
}

/** A rate scale that ends on a round number, as the website's charts do. */
object ReportScale {
    fun nice(value: Double): Double {
        if (!(value > 0)) return 5.0
        val power = 10.0.pow(floor(log10(value)))
        for (step in listOf(1.0, 2.0, 2.5, 5.0, 10.0)) if (step * power >= value) return step * power
        return 10 * power
    }
}

/** Absence and lateness over the period, day by day, week by week or month by month. Time runs left to right. */
@Composable
fun ReportTrend(buckets: List<ReportBucket>) {
    val lang = LocalLang.current
    val rates: List<Pair<Double, Double>> = buckets.map { bucket ->
        val found = ReportLogic.totals(bucket)
        (found.absenceRate ?: 0.0) to (found.lateRate ?: 0.0)
    }
    val top = ReportScale.nice(rates.maxOfOrNull { max(it.first, it.second) } ?: 0.0)
    fun label(bucket: ReportBucket): String = if (lang.language.isArabic) bucket.label.ar else bucket.label.en
    val tableRows = buckets.mapIndexed { index, bucket ->
        val pair = rates[index]
        listOf(
            label(bucket), bucket.present.toString(), bucket.late.toString(), bucket.absent.toString(),
            ReportLogic.number(pair.first) + "%", ReportLogic.number(pair.second) + "%",
        )
    }
    val absentColor = ReportPalette.absent
    val lateColor = ReportPalette.late
    val grid = Brand.secondary.copy(alpha = 0.18f)
    ReportFigure(
        title = lang.t("الغياب والتأخر عبر الفترة", "Absence and lateness over time"),
        note = lang.t("كل نقطة هي نسبة من الطلاب الذين رُصدوا في ذلك اليوم أو الأسبوع أو الشهر.", "Each point is a share of the students recorded in that day, week or month."),
        head = listOf(lang.t("الفترة", "Period"), lang.t("حاضر", "Present"), lang.t("متأخر", "Late"), lang.t("غائب", "Absent"), lang.t("نسبة الغياب %", "Absence %"), lang.t("نسبة التأخر %", "Late %")),
        rows = tableRows,
    ) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    LegendKey(absentColor, lang.t("نسبة الغياب", "Absence rate"))
                    LegendKey(lateColor, lang.t("نسبة التأخر", "Late rate"))
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Column(
                        Modifier.width(40.dp).height(150.dp),
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.SpaceBetween,
                    ) {
                        for (step in 4 downTo 0) {
                            val value = Math.round(top * step / 4 * 10).toDouble() / 10
                            Text(ReportLogic.number(value) + "%", style = Type.caption2, color = Brand.secondary, maxLines = 1)
                        }
                    }
                    Canvas(Modifier.weight(1f).height(150.dp)) {
                        for (step in 0..4) {
                            val y = size.height * step / 4f
                            drawLine(grid, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
                        }
                        trendSeries(rates.map { it.second }, lateColor, top)
                        trendSeries(rates.map { it.first }, absentColor, top)
                    }
                }
                // The first, the middle and the last label: enough to read the scale without crowding a phone.
                Row(Modifier.fillMaxWidth().padding(start = 46.dp)) {
                    if (buckets.isNotEmpty()) Text(label(buckets.first()), style = Type.caption2, color = Brand.secondary)
                    Spacer(Modifier.weight(1f))
                    if (buckets.size > 2) Text(label(buckets[buckets.size / 2]), style = Type.caption2, color = Brand.secondary)
                    Spacer(Modifier.weight(1f))
                    if (buckets.size > 1) Text(label(buckets.last()), style = Type.caption2, color = Brand.secondary)
                }
            }
        }
    }
}

private fun trendPoint(index: Int, count: Int, value: Double, top: Double, size: Size): Offset {
    val steps = max(1, count - 1)
    val x = if (count <= 1) size.width / 2 else size.width * index / steps
    val y = size.height * (1f - (value / top).toFloat())
    return Offset(x, y)
}

private fun DrawScope.trendSeries(values: List<Double>, color: Color, top: Double) {
    val path = Path()
    values.forEachIndexed { index, value ->
        val spot = trendPoint(index, values.size, value, top, size)
        if (index == 0) path.moveTo(spot.x, spot.y) else path.lineTo(spot.x, spot.y)
    }
    drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    values.forEachIndexed { index, value ->
        drawCircle(color, radius = 3.5.dp.toPx(), center = trendPoint(index, values.size, value, top, size))
    }
}

@Composable
private fun LegendKey(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        ReportDot(color)
        Text(text, style = Type.footnote, color = Brand.text)
    }
}

/** One column of a column chart. */
data class ReportColumn(val id: String, val label: String, val value: Double, val text: String)

/** Columns side by side: absence by weekday (Sunday first) and the students by days of absence. Left to right, as the website draws them. */
@Composable
fun ReportColumns(
    title: String,
    note: String,
    head: List<String>,
    rows: List<List<String>>,
    columns: List<ReportColumn>,
    color: Color,
) {
    val top = ReportScale.nice(columns.maxOfOrNull { it.value } ?: 0.0)
    ReportFigure(title = title, note = note, head = head, rows = rows) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Row(
                Modifier.fillMaxWidth().height(170.dp),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (column in columns) {
                    Column(
                        Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.Bottom),
                    ) {
                        Text(column.text, style = Type.caption2.copy(fontWeight = Type.captionBold.fontWeight).reportDigits(), color = Brand.text, maxLines = 1)
                        val height = max(if (column.value > 0) 3.0 else 0.0, 110 * (column.value / top))
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(height.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(color),
                        )
                        Text(
                            column.label,
                            style = Type.caption2,
                            color = Brand.secondary,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.height(28.dp),
                        )
                    }
                }
            }
        }
    }
}

/** One row of the class or grade ranking. */
data class ReportRankRow(val id: String, val label: String, val counts: ReportCounting, val students: Int?)

/** Classes or grades from the worst to the best by one measure: a bar for each, and what is under it. */
@Composable
fun ReportRankBars(title: String, note: String, measure: RankBy, rows: List<ReportRankRow>) {
    val lang = LocalLang.current
    val values: List<Double?> = rows.map { row ->
        val found = ReportLogic.totals(row.counts)
        when (measure) {
            RankBy.ABSENCE_RATE -> found.absenceRate
            RankBy.ATTENDANCE_RATE -> found.attendanceRate
            RankBy.LATE_RATE -> found.lateRate
        }
    }
    val top = if (measure == RankBy.ATTENDANCE_RATE) 100.0 else ReportScale.nice(values.maxOfOrNull { it ?: 0.0 } ?: 0.0)
    val color = when (measure) {
        RankBy.ABSENCE_RATE -> ReportPalette.absent
        RankBy.LATE_RATE -> ReportPalette.late
        RankBy.ATTENDANCE_RATE -> ReportPalette.present
    }
    val measureName = when (measure) {
        RankBy.ABSENCE_RATE -> lang.t("نسبة الغياب %", "Absence %")
        RankBy.LATE_RATE -> lang.t("نسبة التأخر %", "Late %")
        RankBy.ATTENDANCE_RATE -> lang.t("نسبة الحضور %", "Attendance %")
    }
    val tableRows = rows.mapIndexed { index, row ->
        val shown = values[index]?.let { ReportLogic.number(it) + "%" } ?: "—"
        listOf(row.label, shown, row.counts.present.toString(), row.counts.late.toString(), row.counts.absent.toString())
    }
    fun detail(row: ReportRankRow): String {
        var text = lang.t("حاضر", "Present") + " " + row.counts.present
        text += " • " + lang.t("متأخر", "Late") + " " + row.counts.late
        text += " • " + lang.t("غائب", "Absent") + " " + row.counts.absent
        if (row.students != null) text += " • " + lang.t("الطلاب", "Students") + " " + row.students
        return text
    }
    ReportFigure(
        title = title,
        note = note,
        head = listOf(lang.t("الفصل", "Class"), measureName, lang.t("حاضر", "Present"), lang.t("متأخر", "Late"), lang.t("غائب", "Absent")),
        rows = tableRows,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            rows.forEachIndexed { index, row ->
                val value = values[index]
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(row.label, style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                        Text(value?.let { ReportLogic.rate(it) } ?: "—", style = Type.subheadlineBold.reportDigits(), color = Brand.text)
                    }
                    // Drawn from the leading side, so in Arabic the bars run right to left.
                    Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(color.copy(alpha = 0.16f))) {
                        val shown = value ?: 0.0
                        if (shown > 0) {
                            val fraction = (shown / top).toFloat().coerceIn(0f, 1f)
                            Box(Modifier.widthIn(min = 4.dp).fillMaxWidth(fraction).fillMaxHeight().clip(CircleShape).background(color))
                        }
                    }
                    Text(detail(row), style = Type.caption, color = Brand.secondary)
                }
            }
        }
    }
}
