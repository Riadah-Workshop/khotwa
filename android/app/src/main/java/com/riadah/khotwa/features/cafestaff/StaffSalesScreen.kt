package com.riadah.khotwa.features.cafestaff

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.IosShare
import androidx.compose.material.icons.rounded.Numbers
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** «المبيعات»: today's and the month's sales of the chosen cafeteria, every student's balance, and the month's CSV. */
@Composable
fun StaffSalesScreen(store: CafeStaffStore, topMenu: @Composable () -> Unit = {}) {
    val lang = LocalLang.current
    var search by rememberSaveable { mutableStateOf("") }
    var exported by remember { mutableStateOf<ExportedFile?>(null) }
    val today = DateText.today()

    LaunchedEffect(store.cafe?.id ?: "") {
        exported = null
        store.loadBalances()
    }

    val key = search.trim().lowercase()
    val sorted = store.balances.sortedBy { it.studentName }
    val visibleBalances = if (key.isEmpty()) sorted else sorted.filter { it.studentName.lowercase().contains(key) }

    ScreenScaffold(
        title = lang.t("المبيعات", "Sales"),
        actions = { topMenu() },
        spacing = 14,
        refresh = {
            store.load()
            store.loadBalances()
        },
    ) {
        if (store.can("balances_view")) {
            SearchField(value = search, onChange = { search = it }, placeholder = lang.t("ابحث عن طالب", "Search for a student"))
        }
        if (store.can("sales_view")) SalesBlock(store, today)
        if (store.can("reports")) ExportBlock(store, today, exported) { exported = it }
        if (store.can("balances_view")) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionHeader(title = lang.t("أرصدة الطلاب", "Student balances"), detail = visibleBalances.size.toString())
                if (!store.balancesLoaded) {
                    Box(Modifier.fillMaxWidth().padding(top = 20.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = Brand.solid)
                    }
                } else if (visibleBalances.isEmpty()) {
                    EmptyState(icon = Icons.Rounded.Group, title = lang.t("لا توجد حسابات", "No accounts"))
                }
                for (row in visibleBalances) BalanceLine(row)
            }
        }
    }
}

@Composable
private fun SalesBlock(store: CafeStaffStore, today: String) {
    val lang = LocalLang.current
    val day = store.salesOn(today)
    val month = store.salesInMonthOf(today)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeader(title = lang.t("المبيعات", "Sales"))
        TileRow { modifier ->
            StatTile(value = Money.text(day.total, lang), label = lang.t("مبيعات اليوم", "Today's sales"), modifier = modifier, tone = Tone.GREEN, icon = Icons.Rounded.Payments)
            StatTile(value = day.count.toString(), label = lang.t("عمليات اليوم", "Today's sales (count)"), modifier = modifier, tone = Tone.BLUE, icon = Icons.Rounded.ShoppingCart)
        }
        TileRow { modifier ->
            StatTile(value = Money.text(month.total, lang), label = lang.t("مبيعات الشهر", "This month"), modifier = modifier, tone = Tone.TEAL, icon = Icons.Rounded.CalendarMonth)
            StatTile(value = month.count.toString(), label = lang.t("عمليات الشهر", "This month (count)"), modifier = modifier, tone = Tone.VIOLET, icon = Icons.Rounded.Numbers)
        }
    }
}

@Composable
private fun ExportBlock(store: CafeStaffStore, today: String, exported: ExportedFile?, onExported: (ExportedFile?) -> Unit) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(lang.t("تقرير الشهر (CSV)", "This month's report (CSV)"), style = Type.headline, color = Brand.text)
        if (exported != null) {
            PrimaryButton(
                text = lang.t("مشاركة الملف", "Share the file"),
                onClick = { Share.shareFile(context, exported.data, exported.name, "text/csv") },
                icon = Icons.Rounded.IosShare,
            )
        } else if (store.busy) {
            CircularProgressIndicator(color = Brand.solid, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
        } else {
            SoftButton(
                text = lang.t("تجهيز الملف", "Prepare the file"),
                onClick = {
                    scope.launch {
                        val start = today.take(7) + "-01"
                        onExported(store.exportSales(from = start, to = today))
                    }
                },
                icon = Icons.Rounded.Description,
            )
        }
    }
}

@Composable
private fun BalanceLine(row: BalanceRow) {
    val lang = LocalLang.current
    val grade = listOf(row.grade, row.classroom).filter { it.isNotEmpty() }.joinToString(" · ")
    val limit = lang.t("الحد اليومي ", "Daily limit ") + Money.text(row.dailyLimitMinor, lang)
    Row(Modifier.card(), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(row.studentName, style = Type.body.copy(fontWeight = FontWeight.SemiBold), color = Brand.text)
            if (grade.isNotEmpty()) Text(grade, style = Type.footnote, color = Brand.secondary)
            Text(limit, style = Type.footnote, color = Brand.secondary)
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                Money.text(row.balanceMinor, lang),
                style = Type.headline,
                color = if (row.balanceMinor > 0) Tone.GREEN.ink else Tone.RED.ink,
            )
            if (row.active == 0) Pill(text = lang.t("الشراء متوقف", "Purchases off"), tone = Tone.SLATE)
        }
    }
}
