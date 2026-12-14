package com.riadah.khotwa.features.manager

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.PersonOff
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.ManagerOverview
import com.riadah.khotwa.features.common.AccountScreen
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.LoadFailure
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.ShareBar
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TabItem
import com.riadah.khotwa.ui.TabsScaffold
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** The school manager's app: one overview of the school, read-only (the same figures as the website's dashboard, sized for a phone). */
@Composable
fun ManagerHome(account: Account) {
    val lang = LocalLang.current
    val store = remember { ManagerStore() }
    LaunchedEffect(Unit) { store.load() }
    TabsScaffold(
        tabs = listOf(
            TabItem("school", lang.t("المدرسة", "School"), Icons.Rounded.BarChart) { OverviewScreen(store, account) },
            TabItem("account", lang.t("حسابي", "Account"), Icons.Rounded.AccountCircle) { AccountScreen(account) },
        ),
    )
}

@Composable
fun OverviewScreen(store: ManagerStore, account: Account) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    ScreenScaffold(
        title = store.overview?.schoolName ?: lang.t("المدرسة", "School"),
        refresh = { store.load() },
    ) {
        Segmented(
            options = listOf(
                ManagerRange.WEEK to lang.t("٧ أيام", "7 days"),
                ManagerRange.MONTH to lang.t("٣٠ يومًا", "30 days"),
                ManagerRange.QUARTER to lang.t("٩٠ يومًا", "90 days"),
            ),
            selection = store.range,
            onSelect = { chosen ->
                if (chosen != store.range) {
                    store.range = chosen
                    scope.launch { store.load() }
                }
            },
        )

        val overview = store.overview
        val message = store.loadError
        if (message != null && overview == null) {
            LoadFailure(message) { scope.launch { store.load() } }
        } else if (overview != null) {
            OverviewContent(overview)
        } else {
            Loading()
        }
    }
}

@Composable
private fun OverviewContent(overview: ManagerOverview) {
    val lang = LocalLang.current
    Text(
        DateText.medium(overview.from, lang.language) + " – " + DateText.medium(overview.to, lang.language),
        style = Type.footnote,
        color = Brand.secondary,
    )

    val percent = ManagerFigures.attendancePercent(overview.attendance)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TileRow { modifier ->
            StatTile(percent?.let { "$it%" } ?: "—", lang.t("نسبة الحضور", "Attendance"), modifier, Tone.GREEN, Icons.Rounded.Verified)
            StatTile("${ManagerFigures.count(overview.attendance, "absent")}", lang.t("حالات الغياب", "Absences"), modifier, Tone.RED, Icons.Rounded.PersonOff)
        }
        TileRow { modifier ->
            StatTile("${overview.students}", lang.t("الطلاب", "Students"), modifier, Tone.TEAL, Icons.Rounded.Groups)
            StatTile("${overview.openFollowups}", lang.t("متابعات مفتوحة", "Open follow-ups"), modifier, Tone.AMBER, Icons.Rounded.Flag)
        }
    }

    if (overview.attendance.isNotEmpty()) {
        val total = maxOf(1, overview.attendance.sumOf { it.value })
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(lang.t("الحضور في الفترة", "Attendance in the period"), style = Type.headline, color = Brand.text)
            for (item in overview.attendance) {
                ShareBar(AttendanceStyle.label(item.name, lang), item.value, total, AttendanceStyle.tone(item.name))
            }
        }
    }

    if (overview.categories.isNotEmpty()) {
        val total = maxOf(1, overview.categories.maxOfOrNull { it.value } ?: 1)
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(lang.t("الحالات حسب النوع", "Cases by type"), style = Type.headline, color = Brand.text)
            for (item in overview.categories.take(10)) {
                ShareBar(item.name, item.value, total, Tone.VIOLET)
            }
        }
    }

    if (overview.grades.isNotEmpty()) {
        val total = maxOf(1, overview.grades.maxOfOrNull { it.value } ?: 1)
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(lang.t("الطلاب حسب الصف", "Students by grade"), style = Type.headline, color = Brand.text)
            for (item in overview.grades) {
                ShareBar(item.name, item.value, total, Tone.BLUE)
            }
        }
    }

    if (overview.trend.size > 1) {
        val top = maxOf(1, overview.trend.maxOfOrNull { it.value } ?: 1)
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(lang.t("الحالات شهريًا", "Cases by month"), style = Type.headline, color = Brand.text)
            Row(
                Modifier.fillMaxWidth().height(130.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                for (item in overview.trend) {
                    Column(
                        Modifier.widthIn(max = 28.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("${item.value}", style = Type.caption2, color = Brand.text)
                        val barHeight = maxOf(4f, 90f * item.value.toFloat() / top.toFloat())
                        Spacer(
                            Modifier
                                .fillMaxWidth()
                                .height(barHeight.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(Tone.VIOLET.ink),
                        )
                        Text(item.month.takeLast(2), style = Type.caption2, color = Brand.secondary)
                    }
                }
            }
        }
    }
}
