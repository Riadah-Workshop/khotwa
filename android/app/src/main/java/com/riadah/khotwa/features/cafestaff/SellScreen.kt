package com.riadah.khotwa.features.cafestaff

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Dangerous
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.RemoveCircle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.AttendanceStyle
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScannerSheet
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.StatTile
import com.riadah.khotwa.ui.TileRow
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** «البيع»: the till. Scan the student's card (or type the code under it), see who it is, pick the products, confirm. */
@Composable
fun SellScreen(store: CafeStaffStore, topMenu: @Composable () -> Unit = {}) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var scanning by remember { mutableStateOf(false) }
    var typed by rememberSaveable { mutableStateOf("") }
    var confirming by remember { mutableStateOf(false) }

    ScreenScaffold(
        title = lang.t("البيع", "Sell"),
        actions = { topMenu() },
        spacing = 14,
        bottomBar = {
            val found = store.lookup
            if (found != null && store.receipt == null && store.cartCount > 0) {
                CheckoutBar(store, found) { confirming = true }
            }
        },
    ) {
        val done = store.receipt
        val found = store.lookup
        if (done != null) {
            ReceiptCard(done) { store.newSale() }
        } else if (found != null) {
            StudentCard(found, cancel = { store.newSale() })
            if (found.absentToday) {
                SellAlertStrip(
                    text = lang.t("سجل الحضور يظهر غياب الطالب اليوم، لذلك لا يمكن البيع له.", "Today's attendance shows the student absent, so a sale is not possible."),
                    icon = Icons.Rounded.Dangerous,
                    tone = Tone.RED,
                )
            }
            ProductPicker(store, found)
        } else {
            TillScanPanel(store, onScan = { scanning = true }, typed = typed, onTyped = { typed = it }) {
                val code = typed
                scope.launch { store.findStudent(code) }
            }
        }
    }

    if (scanning) {
        FullSheet(onDismiss = { scanning = false }) {
            ScannerSheet(title = lang.t("امسح بطاقة الطالب", "Scan the student's card")) { code ->
                scope.launch { store.findStudent(code) }
            }
        }
    }

    if (confirming) {
        val total = Money.text(store.cartTotal, lang)
        val name = store.lookup?.student?.name ?: ""
        val title = lang.t("خصم ", "Charge ") + total + lang.t(" من حساب ", " to ") + name
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(title) },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    scope.launch { store.confirmPurchase() }
                }) { Text(lang.t("تأكيد البيع", "Confirm the sale"), color = Brand.solid) }
            },
            dismissButton = {
                TextButton(onClick = { confirming = false }) { Text(lang.t("رجوع", "Back")) }
            },
        )
    }
}

@Composable
private fun TillScanPanel(store: CafeStaffStore, onScan: () -> Unit, typed: String, onTyped: (String) -> Unit, lookUp: () -> Unit) {
    val lang = LocalLang.current
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(
            Modifier.card(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(Icons.Rounded.QrCodeScanner, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(64.dp))
            Text(lang.t("امسح بطاقة الطالب", "Scan the student's card"), style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text)
            Text(
                lang.t("اطلب من الطالب إظهار رمز QR من حساب ولي الأمر.", "Ask the student to show the QR code from the parent's account."),
                style = Type.subheadline,
                color = Brand.secondary,
                textAlign = TextAlign.Center,
            )
            PrimaryButton(
                text = lang.t("فتح الكاميرا", "Open the camera"),
                onClick = onScan,
                enabled = !store.busy,
                icon = Icons.Rounded.CameraAlt,
            )
        }

        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(lang.t("أو اكتب الرمز يدويًا", "Or type the code by hand"), style = Type.subheadlineBold, color = Brand.text)
            OutlinedTextField(
                value = typed,
                onValueChange = onTyped,
                placeholder = { Text(lang.t("الصق نص الرمز هنا", "Paste the code text here")) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = Brand.page,
                    unfocusedContainerColor = Brand.page,
                    unfocusedBorderColor = Brand.page,
                ),
                modifier = Modifier.fillMaxWidth(),
            )
            if (store.busy) {
                CircularProgressIndicator(color = Brand.solid, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
            } else {
                SoftButton(
                    text = lang.t("بحث", "Look up"),
                    onClick = lookUp,
                    enabled = typed.trim().isNotEmpty(),
                )
            }
        }
    }
}

@Composable
private fun StudentCard(found: CardLookup, cancel: () -> Unit) {
    val lang = LocalLang.current
    val grade = listOf(found.student.grade ?: "", found.student.classroom ?: "").filter { it.isNotEmpty() }.joinToString(" · ")
    // The server says «unknown» when attendance has not been taken yet today.
    val status = if (found.attendanceStatus == "unknown") "unmarked" else found.attendanceStatus
    Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(found.student.name, style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text)
                if (grade.isNotEmpty()) Text(grade, style = Type.subheadline, color = Brand.secondary)
            }
            Pill(text = AttendanceStyle.label(status, lang), tone = AttendanceStyle.tone(status), icon = AttendanceStyle.icon(status))
        }
        TileRow { modifier ->
            StatTile(
                value = Money.text(found.balanceMinor, lang),
                label = lang.t("الرصيد", "Balance"),
                modifier = modifier,
                tone = if (found.balanceMinor > 0) Tone.GREEN else Tone.RED,
            )
            StatTile(
                value = Money.text(found.leftToday, lang),
                label = lang.t("المتبقي من حد اليوم", "Left of today's limit"),
                modifier = modifier,
                tone = Tone.BLUE,
            )
        }
        SoftButton(text = lang.t("إلغاء وبيع لطالب آخر", "Cancel and serve someone else"), onClick = cancel, tone = Tone.SLATE)
    }
}

@Composable
private fun ProductPicker(store: CafeStaffStore, found: CardLookup) {
    val lang = LocalLang.current
    val items = store.sellable
    if (items.isEmpty()) {
        EmptyState(
            icon = Icons.Rounded.LocalCafe,
            title = lang.t("لا توجد منتجات متاحة لهذا الطالب", "No products are available for this student"),
            message = lang.t("قد يكون ولي الأمر قد حدّد منتجات معينة، أو أن القائمة فارغة.", "The parent may have limited the products, or the menu may be empty."),
        )
        return
    }
    val order = mutableListOf<String>()
    for (item in items) if (item.category !in order) order.add(item.category)
    for (category in order) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SectionHeader(title = FushatiCategory.label(category, lang))
            for (item in items.filter { it.category == category }) {
                ProductRow(item, quantity = store.cart[item.id] ?: 0, locked = found.absentToday) { store.setQuantity(item, it) }
            }
        }
    }
}

@Composable
private fun ProductRow(item: StaffMenuItem, quantity: Int, locked: Boolean, change: (Int) -> Unit) {
    val lang = LocalLang.current
    Row(Modifier.card(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(item.name, style = Type.body.copy(fontWeight = FontWeight.SemiBold), color = Brand.text)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(Money.text(item.priceMinor, lang), style = Type.subheadline, color = Brand.secondary)
                if (item.stockState == "low") Pill(text = lang.t("كمية قليلة", "Low stock"), tone = Tone.AMBER)
                if (item.stockState == "out") Pill(text = lang.t("نفد", "Out"), tone = Tone.RED)
            }
        }
        if (quantity > 0) {
            IconButton(onClick = { change(quantity - 1) }) {
                Icon(Icons.Rounded.RemoveCircle, contentDescription = lang.t("إنقاص", "Fewer"), tint = Brand.solid, modifier = Modifier.size(30.dp))
            }
            Text(
                quantity.toString(),
                style = Type.headline,
                color = Brand.text,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(min = 24.dp),
            )
        }
        val addEnabled = !(locked || item.stockState == "out")
        IconButton(onClick = { change(quantity + 1) }, enabled = addEnabled) {
            Icon(
                Icons.Rounded.AddCircle,
                contentDescription = lang.t("إضافة", "Add"),
                tint = if (addEnabled) Brand.solid else Brand.secondary.copy(alpha = 0.4f),
                modifier = Modifier.size(30.dp),
            )
        }
    }
}

@Composable
private fun CheckoutBar(store: CafeStaffStore, found: CardLookup, confirm: () -> Unit) {
    val lang = LocalLang.current
    val short = store.cartTotal > found.balanceMinor
    Surface(color = Brand.card, shadowElevation = 6.dp) {
        Column(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (short) {
                Text(lang.t("الرصيد لا يكفي لهذه الطلبية.", "The balance is not enough for this order."), style = Type.footnote, color = Tone.RED.ink)
            }
            PrimaryButton(
                text = lang.t("بيع", "Sell") + " · " + Money.text(store.cartTotal, lang),
                onClick = confirm,
                enabled = !(store.busy || found.absentToday || short),
                loading = store.busy,
            )
        }
    }
}

@Composable
private fun ReceiptCard(done: PurchaseDone, next: () -> Unit) {
    val lang = LocalLang.current
    Column(
        Modifier.card(),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Tone.GREEN.ink, modifier = Modifier.size(60.dp))
        Text(
            if (done.duplicate == true) lang.t("سبق تسجيل هذه العملية", "This sale was already recorded") else lang.t("تمت العملية", "Sale complete"),
            style = Type.title3.copy(fontWeight = FontWeight.Bold),
            color = Brand.text,
        )
        TileRow { modifier ->
            StatTile(value = Money.text(done.totalMinor, lang), label = lang.t("المبلغ المخصوم", "Charged"), modifier = modifier, tone = Tone.GREEN)
            StatTile(value = Money.text(done.balanceMinor, lang), label = lang.t("الرصيد المتبقي", "Balance left"), modifier = modifier, tone = Tone.BLUE)
        }
        PrimaryButton(text = lang.t("عملية جديدة", "New sale"), onClick = next)
    }
}

/** A coloured strip with an icon (AlertStrip on iOS). */
@Composable
internal fun SellAlertStrip(text: String, icon: ImageVector, tone: Tone) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(tone.soft)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = tone.ink, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text(text, style = Type.subheadline, color = Brand.text)
    }
}
