package com.riadah.khotwa.features.cafestaff

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircle
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.HourglassTop
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Restaurant
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScannerSheet
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.SearchField
import com.riadah.khotwa.ui.SectionHeader
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/**
 * «القائمة والمخزون»: the products of the chosen cafeteria. An agent who may only propose adds a product that waits for a price;
 * whoever manages the menu also prices, switches, edits and removes; whoever manages stock counts it.
 */
@Composable
fun StaffMenuScreen(store: CafeStaffStore, topMenu: @Composable () -> Unit = {}) {
    val lang = LocalLang.current
    var adding by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<StaffMenuItem?>(null) }
    var search by rememberSaveable { mutableStateOf("") }

    val canAdd = store.can("menu_manage") || store.can("menu_propose")
    val canOpen = store.can("menu_manage") || store.can("inventory_manage")
    val key = search.trim().lowercase()
    val shown = if (key.isEmpty()) store.menu else store.menu.filter { it.name.lowercase().contains(key) || (it.barcode ?: "").contains(key) }
    val categories = mutableListOf<String>()
    for (item in shown) if (item.category !in categories) categories.add(item.category)

    ScreenScaffold(
        title = lang.t("القائمة", "Menu"),
        actions = {
            topMenu()
            if (canAdd) {
                IconButton(onClick = {
                    store.notice = null
                    adding = true
                }) {
                    Icon(Icons.Rounded.AddCircle, contentDescription = lang.t("إضافة منتج", "Add a product"), tint = Brand.solid)
                }
            }
        },
        spacing = 12,
        refresh = { store.load() },
    ) {
        SearchField(value = search, onChange = { search = it }, placeholder = lang.t("ابحث بالاسم أو الباركود", "Search by name or barcode"))
        store.notice?.let { SellAlertStrip(text = it, icon = Icons.Rounded.CheckCircle, tone = Tone.GREEN) }
        if (shown.isEmpty()) {
            EmptyState(
                icon = Icons.Rounded.Restaurant,
                title = lang.t("لا توجد منتجات", "No products"),
                message = if (canAdd) lang.t("أضف أول منتج بزر +.", "Add the first product with +.") else null,
            )
        }
        for (category in categories) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SectionHeader(title = FushatiCategory.label(category, lang))
                for (item in shown.filter { it.category == category }) {
                    MenuLine(
                        item,
                        showStock = store.can("inventory_view"),
                        modifier = Modifier.clip(RoundedCornerShape(Brand.radius)).clickable { if (canOpen) editing = item },
                    )
                }
            }
        }
    }

    if (adding) {
        FullSheet(onDismiss = { adding = false }) { NewProductSheet(store) }
    }
    val open = editing
    if (open != null) {
        FullSheet(onDismiss = { editing = null }) { ProductEditorSheet(store, open) }
    }
}

@Composable
private fun MenuLine(item: StaffMenuItem, showStock: Boolean, modifier: Modifier = Modifier) {
    val lang = LocalLang.current
    val stockTone = when (item.stockState) {
        "ok" -> Tone.GREEN
        "low" -> Tone.AMBER
        else -> Tone.RED
    }
    Row(modifier.card(), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(item.name, style = Type.body.copy(fontWeight = FontWeight.SemiBold), color = Brand.text)
            Text(
                if (item.waitingForPrice) lang.t("بلا سعر", "No price") else Money.text(item.priceMinor, lang),
                style = Type.subheadline,
                color = Brand.secondary,
            )
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (item.waitingForPrice) {
                Pill(text = lang.t("بانتظار السعر", "Waiting for a price"), tone = Tone.AMBER, icon = Icons.Rounded.HourglassTop)
            } else if (item.active == 0) {
                Pill(text = lang.t("متوقف", "Off"), tone = Tone.SLATE)
            } else if (item.available == 0) {
                Pill(text = lang.t("غير متوفر", "Unavailable"), tone = Tone.SLATE)
            }
            if (showStock && item.tracked) {
                Pill(text = lang.t("المخزون ", "Stock ") + (item.stockQty ?: 0).toString(), tone = stockTone)
            }
        }
    }
}

/** The riyals a person typed, as the text the server wants («7.5»), or null when it is not a price. */
internal fun priceText(typed: String): String? {
    val value = Money.parseRiyals(typed) ?: return null
    return Money.plain(Math.round(value * 100).toInt())
}

@Composable
private fun BarcodeField(barcode: String, onChange: (String) -> Unit) {
    val lang = LocalLang.current
    var scanning by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        FormField(
            value = barcode,
            onChange = onChange,
            label = lang.t("الباركود (اختياري)", "Barcode (optional)"),
            keyboard = KeyboardOptions(keyboardType = KeyboardType.Ascii, capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
            modifier = Modifier.weight(1f),
        )
        IconButton(onClick = { scanning = true }) {
            Icon(Icons.Rounded.QrCodeScanner, contentDescription = lang.t("مسح الباركود", "Scan the barcode"), tint = Brand.solid)
        }
    }
    if (scanning) {
        FullSheet(onDismiss = { scanning = false }) {
            ScannerSheet(title = lang.t("امسح باركود المنتج", "Scan the product barcode"), products = true) { code -> onChange(code) }
        }
    }
}

@Composable
private fun NewProductSheet(store: CafeStaffStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val dismiss = LocalSheetClose.current
    var name by rememberSaveable { mutableStateOf("") }
    var category by rememberSaveable { mutableStateOf("وجبات خفيفة") }
    var price by rememberSaveable { mutableStateOf("") }
    var barcode by rememberSaveable { mutableStateOf("") }

    DisposableEffect(Unit) {
        store.sheetShown = true
        onDispose { store.sheetShown = false }
    }

    val manages = store.can("menu_manage")
    val priceOk = if (price.trim().isEmpty()) !manages else priceText(price) != null
    val canSave = name.trim().length >= 2 && priceOk && !store.busy

    ScreenScaffold(
        title = lang.t("منتج جديد", "New product"),
        actions = {
            TextButton(
                onClick = {
                    scope.launch {
                        val given = if (manages) priceText(price) else null
                        val code = barcode.trim().ifEmpty { null }
                        if (store.addProduct(name = name.trim(), category = category, price = given, barcode = code)) dismiss?.invoke()
                    }
                },
                enabled = canSave,
            ) { Text(lang.t("حفظ", "Save"), fontWeight = FontWeight.SemiBold) }
        },
        spacing = 14,
    ) {
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            FormField(value = name, onChange = { name = it }, label = lang.t("اسم المنتج", "Product name"))
            CategoryPicker(category, onChange = { category = it })
            if (manages) {
                FormField(
                    value = price,
                    onChange = { price = it },
                    label = lang.t("السعر بالريال", "Price in riyals"),
                    keyboard = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
            }
            BarcodeField(barcode, onChange = { barcode = it })
        }
        if (!manages) {
            Row(Modifier.card(), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Info, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    lang.t("سيُرسل المنتج بلا سعر، ويفعّله المدير بعد تسعيره.", "The product is sent without a price; the manager prices and switches it on."),
                    style = Type.footnote,
                    color = Brand.text,
                )
            }
        }
    }

    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}

@Composable
private fun ProductEditorSheet(store: CafeStaffStore, item: StaffMenuItem) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    val dismiss = LocalSheetClose.current

    var name by rememberSaveable { mutableStateOf(item.name) }
    var category by rememberSaveable { mutableStateOf(item.category) }
    var price by rememberSaveable { mutableStateOf(if (item.priceMinor > 0) Money.plain(item.priceMinor) else "") }
    var active by rememberSaveable { mutableStateOf(item.active != 0) }
    var available by rememberSaveable { mutableStateOf(item.available != 0) }
    var tracked by rememberSaveable { mutableStateOf(item.tracked) }
    var threshold by rememberSaveable { mutableStateOf((item.lowStockThreshold ?: 5).toString()) }
    var amount by rememberSaveable { mutableStateOf("") }
    var removing by rememberSaveable { mutableStateOf(false) }
    var reason by rememberSaveable { mutableStateOf("receipt") }
    var confirmDelete by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        store.sheetShown = true
        onDispose { store.sheetShown = false }
    }

    val manages = store.can("menu_manage")
    val counts = store.can("inventory_manage")
    val priceOk = priceText(price) != null
    // A product with no price cannot be switched on.
    val activeOk = !active || (Money.parseRiyals(price) ?: 0.0) > 0
    val quantity = amount.trim().toIntOrNull() ?: 0
    val thresholdValue = threshold.trim().toIntOrNull() ?: 5

    ScreenScaffold(title = item.name, spacing = 14) {
        if (manages) {
            FormSection(lang.t("المنتج", "Product")) {
                FormField(value = name, onChange = { name = it }, label = lang.t("اسم المنتج", "Product name"))
                CategoryPicker(category, onChange = { category = it })
                FormField(
                    value = price,
                    onChange = { price = it },
                    label = lang.t("السعر بالريال", "Price in riyals"),
                    keyboard = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                ToggleLine(lang.t("مفعّل للبيع", "On sale"), active) { active = it }
                ToggleLine(lang.t("متوفر", "Available"), available) { available = it }
                if (!activeOk) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.AMBER.ink, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(lang.t("حدد سعرًا قبل التفعيل.", "Set a price before switching it on."), style = Type.footnote, color = Tone.AMBER.ink)
                    }
                }
            }
            PrimaryButton(
                text = lang.t("حفظ المنتج", "Save the product"),
                onClick = {
                    scope.launch {
                        val given = priceText(price) ?: "0"
                        if (store.editProduct(item, name = name.trim(), category = category, price = given, active = active, available = available)) dismiss?.invoke()
                    }
                },
                enabled = !(name.trim().length < 2 || !priceOk || !activeOk || store.busy),
            )
        }
        if (counts) {
            FormSection(lang.t("المخزون", "Stock")) {
                ToggleLine(lang.t("تتبع المخزون", "Track stock"), tracked) { tracked = it }
                if (tracked) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(lang.t("الكمية الحالية", "On hand"), style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
                        Text((item.stockQty ?: 0).toString(), style = Type.body, color = Brand.secondary)
                    }
                    FormField(
                        value = threshold,
                        onChange = { threshold = it },
                        label = lang.t("حد التنبيه", "Low-stock level"),
                        keyboard = KeyboardOptions(keyboardType = KeyboardType.Number),
                    )
                    Segmented(
                        options = listOf(false to lang.t("إضافة كمية", "Add"), true to lang.t("إنقاص كمية", "Remove")),
                        selection = removing,
                        onSelect = { removing = it },
                    )
                    FormField(
                        value = amount,
                        onChange = { amount = it },
                        label = lang.t("الكمية", "Quantity"),
                        keyboard = KeyboardOptions(keyboardType = KeyboardType.Number),
                    )
                    ChoiceLine(
                        label = lang.t("السبب", "Reason"),
                        options = listOf(
                            "opening" to lang.t("جرد افتتاحي", "Opening count"),
                            "receipt" to lang.t("استلام بضاعة", "Goods received"),
                            "correction" to lang.t("تصحيح", "Correction"),
                        ),
                        selection = reason,
                        onSelect = { reason = it },
                    )
                }
            }
            PrimaryButton(
                text = lang.t("حفظ المخزون", "Save stock"),
                onClick = {
                    scope.launch {
                        val signed = if (removing) -quantity else quantity
                        val change = if (tracked) signed else 0
                        if (store.adjustStock(item, delta = change, tracked = tracked, threshold = thresholdValue, reason = reason)) dismiss?.invoke()
                    }
                },
                enabled = !(store.busy || (tracked && quantity < 0)),
            )
        }
        if (manages) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                SoftButton(text = lang.t("حذف المنتج", "Remove the product"), onClick = { confirmDelete = true }, tone = Tone.RED)
                Text(
                    lang.t("المنتج الذي سبق بيعه لا يُحذف؛ أوقفه بدلًا من ذلك.", "A product that was already sold cannot be removed; switch it off instead."),
                    style = Type.footnote,
                    color = Brand.secondary,
                )
            }
        }
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(lang.t("حذف هذا المنتج؟", "Remove this product?")) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch { if (store.deleteProduct(item)) dismiss?.invoke() }
                }) { Text(lang.t("حذف", "Remove"), color = Tone.RED.ink) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(lang.t("رجوع", "Back")) } },
        )
    }

    ErrorAlert(message = store.actionError, onDismiss = { store.actionError = null }, title = lang.t("تعذر إتمام الإجراء", "Could not do that"))
}

// A small form, as iOS's Form draws it: captioned cards with fields, switches and pickers.

@Composable
private fun FormSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, style = Type.footnote, color = Brand.secondary, modifier = Modifier.padding(horizontal = 4.dp))
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) { content() }
    }
}

@Composable
private fun FormField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier.fillMaxWidth(),
    keyboard: KeyboardOptions = KeyboardOptions.Default,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = keyboard,
        shape = RoundedCornerShape(12.dp),
        modifier = modifier,
    )
}

@Composable
private fun ToggleLine(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange, colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid))
    }
}

@Composable
private fun <ID> ChoiceLine(label: String, options: List<Pair<ID, String>>, selection: ID, onSelect: (ID) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val current = options.firstOrNull { it.first == selection }?.second ?: selection.toString()
    Box {
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { open = true }.padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Type.body, color = Brand.text, modifier = Modifier.weight(1f))
            Text(current, style = Type.body, color = Brand.secondary)
            Icon(Icons.Rounded.ArrowDropDown, contentDescription = null, tint = Brand.secondary)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((id, text) in options) {
                DropdownMenuItem(
                    text = { Text(text) },
                    onClick = {
                        open = false
                        onSelect(id)
                    },
                    trailingIcon = if (id == selection) ({ Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Brand.solid) }) else null,
                )
            }
        }
    }
}

/** «التصنيف»: the fixed categories, and the stored one when it is none of them. */
@Composable
private fun CategoryPicker(category: String, onChange: (String) -> Unit) {
    val lang = LocalLang.current
    val options = FushatiCategory.all.map { it.ar to (if (lang.language == AppLanguage.AR) it.ar else it.en) }.toMutableList()
    if (FushatiCategory.all.none { it.ar == category }) options.add(category to category)
    ChoiceLine(label = lang.t("التصنيف", "Category"), options = options, selection = category, onSelect = onChange)
}
