package com.riadah.khotwa.features.cafeteria

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChatBubble
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Checklist
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.QrCode
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Receipt
import androidx.compose.material.icons.rounded.ReportProblem
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.ShoppingCart
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.FormFile
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.features.parent.ConfirmChoiceDialog
import com.riadah.khotwa.features.parent.IconLabel
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.Loading
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.PageFrame
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File

// MARK: Adding credit

/** Step 1: the cafeteria's bank account. Step 2: the picture of the transfer. The parent pays in the bank's own app; nothing is paid in this app. */
@Composable
fun TopUpSection(record: CafeRecord, cafe: CafeStore) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var amount by remember { mutableStateOf("50") }
    var reference by remember { mutableStateOf("") }
    var file by remember { mutableStateOf<FormFile?>(null) }
    var preview by remember { mutableStateOf<ImageBitmap?>(null) }
    var fileName by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var copied by remember { mutableStateOf(false) }
    val amounts = listOf(20, 50, 100, 200, 500)

    fun clearFile() {
        file = null
        preview = null
        fileName = ""
        problem = null
    }

    val pickPicture = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                problem = null
                val prepared = withContext(Dispatchers.IO) {
                    readLimited(context, uri, 40 * 1024 * 1024)?.let { ReceiptFile.picture(it) }
                }
                if (prepared == null) {
                    problem = lang.t("تعذر قراءة الصورة. اختر لقطة شاشة أخرى.", "The picture could not be read. Choose another screenshot.")
                } else {
                    file = prepared
                    preview = BitmapFactory.decodeByteArray(prepared.data, 0, prepared.data.size)?.asImageBitmap()
                    fileName = prepared.filename
                }
            }
        }
    }
    val pickPdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                problem = null
                val data = withContext(Dispatchers.IO) { readLimited(context, uri, ReceiptFile.maxBytes) }
                if (data == null) {
                    problem = lang.t("الملف كبير جدًا (الحد 4 ميجابايت).", "The file is too large (4 MB at most).")
                } else {
                    file = FormFile(field = "file", filename = "receipt.pdf", mime = "application/pdf", data = data)
                    preview = null
                    fileName = withContext(Dispatchers.IO) { displayName(context, uri) } ?: "receipt.pdf"
                }
            }
        }
    }

    val amountValue = Money.parseRiyals(amount)
    val iban = record.cafeteria.iban ?: ""
    val referenceLength = reference.trim().length
    val canSend = record.cafeteria.isActive && iban.isNotEmpty() && !cafe.busy && file != null &&
        amountValue != null && amountValue > 0 && referenceLength in 5..80

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val config = cafe.onlineTopup
        if (config != null) OnlineTopUpCard(record = record, config = config, cafe = cafe)

        // The bank card.
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            IconLabel(
                lang.t("١. حوّل المبلغ إلى حساب المقصف", "1. Transfer to the cafeteria account"),
                Icons.Rounded.AccountBalance,
                style = Type.headline,
                color = Tone.BLUE.ink,
                iconSize = 20.dp,
            )
            Text(
                lang.t("حوّل من تطبيق بنكك ثم ارفع الإيصال في الخطوة التالية.", "Transfer from your bank's app, then upload the receipt in the next step."),
                style = Type.footnote,
                color = Brand.secondary,
            )
            Column {
                BankFact(lang.t("البنك", "Bank"), record.cafeteria.bankName, lang)
                HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                BankFact(lang.t("المستفيد", "Beneficiary"), record.cafeteria.beneficiary, lang)
                HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                BankFact("IBAN", record.cafeteria.iban, lang, ltr = true)
            }
            if (iban.isNotEmpty()) {
                SoftButton(
                    text = if (copied) lang.t("تم النسخ", "Copied") else lang.t("نسخ رقم الآيبان", "Copy IBAN"),
                    onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        clipboard?.setPrimaryClip(ClipData.newPlainText("IBAN", iban))
                        copied = true
                    },
                    tone = Tone.BLUE,
                    icon = if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                )
            }
            IconLabel(
                if (cafe.onlineTopup != null) {
                    lang.t(
                        "التحويل البنكي يتم مباشرة إلى بنك المقصف، ويراجعه مدير المقصف قبل إضافة الرصيد.",
                        "A bank transfer goes straight to the cafeteria's bank and is checked by the cafeteria administrator before the credit is added.",
                    )
                } else {
                    lang.t(
                        "لا توجد مدفوعات داخل التطبيق: التحويل يتم مباشرة إلى بنك المقصف.",
                        "No payments are made inside the app: the transfer goes straight to the cafeteria's bank.",
                    )
                },
                Icons.Rounded.Lock,
                style = Type.footnote,
                color = Brand.secondary,
                iconSize = 14.dp,
            )
        }

        // The receipt card.
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            IconLabel(
                lang.t("٢. ارفع إيصال التحويل", "2. Upload the transfer receipt"),
                Icons.Rounded.Receipt,
                style = Type.headline,
                color = Tone.GREEN.ink,
                iconSize = 20.dp,
            )
            Text(
                lang.t("يضاف الرصيد بعد أن يتحقق مدير المقصف من التحويل.", "Credit is added once the cafeteria administrator checks the transfer."),
                style = Type.footnote,
                color = Brand.secondary,
            )
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(lang.t("المبلغ المحوَّل (ر.س)", "Amount transferred (SAR)"), style = Type.subheadlineBold, color = Brand.text)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (value in amounts) {
                        SoftButton(
                            text = "$value",
                            onClick = { amount = value.toString() },
                            tone = if (amount == value.toString()) Tone.GREEN else Tone.SLATE,
                        )
                    }
                }
                LtrField(value = amount, onChange = { amount = it }, placeholder = "50", decimal = true)
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(lang.t("رقم مرجع الحوالة", "Bank reference number"), style = Type.subheadlineBold, color = Brand.text)
                LtrField(value = reference, onChange = { reference = it }, placeholder = lang.t("كما يظهر في إيصال البنك", "As shown on the bank receipt"))
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(lang.t("صورة الإيصال", "Receipt picture"), style = Type.subheadlineBold, color = Brand.text)
                val shown = preview
                if (shown != null) {
                    Image(
                        bitmap = shown,
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.heightIn(max = 220.dp).clip(RoundedCornerShape(12.dp)),
                    )
                } else if (file != null) {
                    IconLabel(fileName, Icons.Rounded.Description, style = Type.subheadline, color = Brand.text)
                }
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SoftButton(
                        text = if (file == null) lang.t("اختر لقطة الشاشة", "Choose the screenshot") else lang.t("تغيير الصورة", "Change picture"),
                        onClick = { pickPicture.launch(PickVisualMediaRequest(mediaType = ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                        tone = Tone.BLUE,
                        icon = Icons.Rounded.Image,
                    )
                    SoftButton(text = "PDF", onClick = { pickPdf.launch(arrayOf("application/pdf")) }, tone = Tone.SLATE, icon = Icons.Rounded.PictureAsPdf)
                    if (file != null) {
                        SoftButton(text = lang.t("إزالة", "Remove"), onClick = { clearFile() }, tone = Tone.RED)
                    }
                }
                Text(lang.t("صورة أو ملف PDF حتى 4 ميجابايت.", "A picture or PDF up to 4 MB."), style = Type.caption, color = Brand.secondary)
            }
            problem?.let { Text(it, style = Type.footnote, color = Tone.RED.ink) }
            PrimaryButton(
                text = lang.t("إرسال الإيصال", "Send the receipt"),
                onClick = {
                    val chosen = file
                    val value = amountValue
                    if (chosen != null && value != null) {
                        scope.launch {
                            problem = null
                            val text = Money.plain(Money.minorOf(value))
                            if (cafe.sendReceipt(record, amount = text, reference = reference.trim(), file = chosen)) {
                                clearFile()
                                reference = ""
                            }
                        }
                    }
                },
                enabled = canSend,
                loading = cafe.busy,
                icon = Icons.AutoMirrored.Rounded.Send,
            )
            if (!record.cafeteria.isActive) {
                Text(lang.t("المقصف موقوف حاليًا.", "The cafeteria is switched off."), style = Type.footnote, color = Tone.AMBER.ink)
            } else if (iban.isEmpty()) {
                Text(
                    lang.t("بيانات البنك لم تكتمل بعد. تواصل مع إدارة المقصف.", "The bank details are not complete yet. Contact the cafeteria."),
                    style = Type.footnote,
                    color = Tone.AMBER.ink,
                )
            }
        }
    }
}

@Composable
private fun BankFact(title: String, value: String?, lang: LanguageStore, ltr: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = Type.subheadline, color = Brand.secondary)
        Spacer(Modifier.width(12.dp))
        Spacer(Modifier.weight(1f))
        val text = if (value.isNullOrEmpty()) lang.t("لم يحدد بعد", "Not set yet") else value
        if (ltr) {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Text(text, style = Type.subheadlineBold, color = Brand.text, textAlign = TextAlign.End)
            }
        } else {
            Text(text, style = Type.subheadlineBold, color = Brand.text, textAlign = TextAlign.End)
        }
    }
}

/** A bordered text box that always runs left to right (numbers, references), as the iOS fields do. */
@Composable
private fun LtrField(value: String, onChange: (String) -> Unit, placeholder: String, decimal: Boolean = false) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            placeholder = { Text(placeholder) },
            singleLine = true,
            keyboardOptions = if (decimal) {
                KeyboardOptions(keyboardType = KeyboardType.Decimal)
            } else {
                KeyboardOptions(keyboardType = KeyboardType.Ascii, autoCorrectEnabled = false)
            },
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

/** The bytes of a picked file, or null when it cannot be read or is larger than `limit`. */
private fun readLimited(context: Context, uri: Uri, limit: Int): ByteArray? =
    try {
        context.contentResolver.openInputStream(uri)?.use { input ->
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            var total = 0
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                total += count
                if (total > limit) return null
                out.write(buffer, 0, count)
            }
            out.toByteArray()
        }
    } catch (error: Exception) {
        null
    }

/** The name the picked file has on the phone («receipt.pdf»). */
private fun displayName(context: Context, uri: Uri): String? =
    try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    } catch (error: Exception) {
        null
    }

/** Makes a receipt picture small enough for the server (4 MB): a screenshot becomes a JPEG at most 2000 pixels on its long side. */
object ReceiptFile {
    const val maxBytes: Int = 4 * 1024 * 1024

    fun picture(data: ByteArray): FormFile? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        // Decode a smaller copy of a very big picture first, so a camera photo does not fill the memory.
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 2000) sample *= 2
        val image = BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val longSide = maxOf(image.width, image.height).toFloat()
        val scale = if (longSide > 2000f) 2000f / longSide else 1f
        val width = maxOf(1, (image.width * scale).toInt())
        val height = maxOf(1, (image.height * scale).toInt())
        // Flattened on white: a transparent screenshot would turn black as a JPEG.
        val flattened = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(flattened)
        canvas.drawColor(android.graphics.Color.WHITE)
        canvas.drawBitmap(image, null, Rect(0, 0, width, height), null)
        image.recycle()
        try {
            for (quality in listOf(82, 68, 50, 35)) {
                val out = ByteArrayOutputStream()
                flattened.compress(Bitmap.CompressFormat.JPEG, quality, out)
                val jpeg = out.toByteArray()
                if (jpeg.size <= maxBytes - 200_000) {
                    return FormFile(field = "file", filename = "receipt.jpg", mime = "image/jpeg", data = jpeg)
                }
            }
            return null
        } finally {
            flattened.recycle()
        }
    }
}

// MARK: Statement

@Composable
fun StatementSection(record: CafeRecord, cafe: CafeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var viewing by remember { mutableStateOf<ReceiptDoc?>(null) }
    var opening by remember { mutableStateOf(false) }

    fun open(row: TransferRow) {
        scope.launch {
            opening = true
            try {
                cafe.receipt(row)?.let { (data, type) -> viewing = ReceiptDoc(id = row.id, data = data, type = type) }
            } finally {
                opening = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val history = cafe.history
        if (history == null) {
            Loading()
        } else {
            // The transfers.
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                IconLabel(lang.t("الحوالات", "Transfers"), Icons.Rounded.SwapHoriz, style = Type.headline, color = Tone.BLUE.ink, iconSize = 20.dp)
                val rows = history.transfers
                if (rows.isEmpty()) {
                    Text(lang.t("لا توجد حوالات.", "No transfers found."), style = Type.subheadline, color = Brand.secondary)
                } else {
                    rows.forEachIndexed { index, row ->
                        Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Pill(text = TransferStyle.label(row.status, lang), tone = TransferStyle.tone(row.status), icon = TransferStyle.icon(row.status))
                                Spacer(Modifier.weight(1f))
                                Text(Money.text(row.amountMinor, lang), style = Type.subheadlineBold, color = Brand.text)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(DateText.medium(DateText.riyadhDay(row.createdAt), lang.language), style = Type.footnote, color = Brand.secondary)
                                val bankReference = row.bankReference
                                if (!bankReference.isNullOrEmpty()) {
                                    Spacer(Modifier.width(6.dp))
                                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                        Text("• $bankReference", style = Type.footnote, color = Brand.secondary, maxLines = 1)
                                    }
                                }
                                Spacer(Modifier.weight(1f))
                                SoftButton(text = lang.t("الإيصال", "Receipt"), onClick = { open(row) }, tone = Tone.BLUE, enabled = !opening)
                            }
                            val note = row.reviewNote
                            if (!note.isNullOrEmpty()) {
                                IconLabel(note, Icons.Rounded.ChatBubble, style = Type.footnote, color = Tone.AMBER.ink, iconSize = 14.dp)
                            }
                        }
                        if (index < rows.size - 1) HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                    }
                }
            }
            // The ledger.
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                IconLabel(lang.t("السجل المالي", "Financial history"), Icons.Rounded.History, style = Type.headline, color = Tone.SLATE.ink, iconSize = 20.dp)
                val rows = history.ledger
                if (rows.isEmpty()) {
                    Text(lang.t("لا توجد عمليات شحن أو شراء بعد.", "No transactions recorded yet."), style = Type.subheadline, color = Brand.secondary)
                } else {
                    rows.forEachIndexed { index, row ->
                        LedgerRow(row, lang)
                        if (index < rows.size - 1) HorizontalDivider(thickness = 0.5.dp, color = Brand.separator)
                    }
                }
            }
        }
    }

    viewing?.let { doc ->
        FullSheet(onDismiss = { viewing = null }) { ReceiptViewer(doc = doc) }
    }
}

@Composable
private fun LedgerRow(row: LedgerEntry, lang: LanguageStore) {
    val credit = row.amountMinor > 0
    val tone = if (credit) Tone.GREEN else Tone.AMBER
    val day = DateText.medium(DateText.riyadhDay(row.createdAt), lang.language)
    val whenText = day + " • " + DateText.clock(row.createdAt)
    val sign = if (credit) "+" else if (row.amountMinor < 0) "−" else ""
    val figure = sign + Money.amount(kotlin.math.abs(row.amountMinor))
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(tone.soft), contentAlignment = Alignment.Center) {
            Icon(if (credit) Icons.Rounded.Add else Icons.Rounded.ShoppingCart, contentDescription = null, tint = tone.ink, modifier = Modifier.size(18.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(row.description, style = Type.subheadline, color = Brand.text, maxLines = 2)
            Text(whenText, style = Type.caption, color = Brand.secondary)
        }
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Text(figure, style = Type.subheadlineBold, color = if (credit) Tone.GREEN.ink else Brand.text)
        }
    }
}

object TransferStyle {
    fun label(status: String, lang: LanguageStore): String = when (status) {
        "pending" -> lang.t("بانتظار مراجعة البنك", "Awaiting bank verification")
        "approved" -> lang.t("معتمدة", "Approved")
        "rejected" -> lang.t("مرفوضة", "Rejected")
        else -> status
    }

    fun tone(status: String): Tone = when (status) {
        "pending" -> Tone.AMBER
        "approved" -> Tone.GREEN
        "rejected" -> Tone.RED
        else -> Tone.SLATE
    }

    fun icon(status: String): ImageVector = when (status) {
        "approved" -> Icons.Rounded.Check
        "rejected" -> Icons.Rounded.Close
        else -> Icons.Rounded.Schedule
    }
}

/** A receipt the server handed over: a picture or a PDF. */
class ReceiptDoc(val id: String, val data: ByteArray, val type: String)

@Composable
fun ReceiptViewer(doc: ReceiptDoc) {
    val lang = LocalLang.current
    val close = LocalSheetClose.current
    val isPdf = doc.type.contains("pdf") || doc.data.startsWithBytes("%PDF".toByteArray(Charsets.UTF_8))
    val image = remember(doc) { if (isPdf) null else BitmapFactory.decodeByteArray(doc.data, 0, doc.data.size)?.asImageBitmap() }
    PageFrame(
        title = lang.t("إيصال التحويل", "Transfer receipt"),
        actions = { TextButton(onClick = { close?.invoke() }) { Text(lang.t("تم", "Done"), style = Type.headline) } },
    ) {
        when {
            isPdf -> PDFPreview(data = doc.data, modifier = Modifier.fillMaxSize())
            image != null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                Image(bitmap = image, contentDescription = null, contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth())
            }
            else -> EmptyState(icon = Icons.Rounded.Description, title = lang.t("تعذر عرض الملف", "This file cannot be shown"))
        }
    }
}

private fun ByteArray.startsWithBytes(prefix: ByteArray): Boolean {
    if (size < prefix.size) return false
    for (i in prefix.indices) if (this[i] != prefix[i]) return false
    return true
}

/** A PDF shown page under page (PDFKit's PDFView on iOS), drawn with the platform's PdfRenderer. */
@Composable
fun PDFPreview(data: ByteArray, modifier: Modifier = Modifier) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val pages by produceState<List<ImageBitmap>?>(null, data) {
        value = withContext(Dispatchers.IO) { renderPdf(context, data) }
    }
    Box(modifier) {
        val shown = pages
        when {
            shown == null -> CircularProgressIndicator(color = Brand.solid, modifier = Modifier.align(Alignment.Center))
            shown.isEmpty() -> EmptyState(icon = Icons.Rounded.Description, title = lang.t("تعذر عرض الملف", "This file cannot be shown"))
            else -> Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (page in shown) {
                    Image(bitmap = page, contentDescription = null, contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}

/** Every page (up to 20) as a picture about 1600 pixels wide; an empty list when the file is not a PDF that can be opened. */
private fun renderPdf(context: Context, data: ByteArray): List<ImageBitmap> {
    val file = try {
        File.createTempFile("receipt", ".pdf", context.cacheDir)
    } catch (error: Exception) {
        return emptyList()
    }
    try {
        file.writeBytes(data)
        val result = ArrayList<ImageBitmap>()
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
            PdfRenderer(descriptor).use { renderer ->
                for (index in 0 until minOf(renderer.pageCount, 20)) {
                    renderer.openPage(index).use { page ->
                        val scale = if (page.width > 0) 1600f / page.width else 2f
                        val width = maxOf(1, (page.width * scale).toInt())
                        val height = maxOf(1, (page.height * scale).toInt())
                        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                        bitmap.eraseColor(android.graphics.Color.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        result.add(bitmap.asImageBitmap())
                    }
                }
            }
        }
        return result
    } catch (error: Exception) {
        return emptyList()
    } finally {
        file.delete()
    }
}

// MARK: Rules

/** The spending rules: daily and monthly limits, which products are allowed, and the purchase switch. */
@Composable
fun RulesSection(record: CafeRecord, cafe: CafeStore) {
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    var daily by remember { mutableStateOf(Money.plain(record.dailyLimitMinor)) }
    var monthly by remember { mutableStateOf(Money.plain(record.monthlyLimitMinor)) }
    var purchases by remember { mutableStateOf(record.purchasesAllowed) }
    var allowed by remember { mutableStateOf(record.allowedItemIds.toSet()) }

    val d = Money.parseRiyals(daily)
    val m = Money.parseRiyals(monthly)
    val canSave = record.cafeteria.isActive && !cafe.busy && d != null && m != null && d <= Money.maxDailyRiyals && m <= Money.maxMonthlyRiyals

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            IconLabel(lang.t("حدود الصرف", "Spending limits"), Icons.Rounded.Tune, style = Type.headline, color = Tone.VIOLET.ink, iconSize = 20.dp)
            RuleField(lang.t("الحد اليومي (ر.س)", "Daily limit (SAR)"), daily, { daily = it }, note = null)
            RuleField(lang.t("الحد الشهري (ر.س)", "Monthly limit (SAR)"), monthly, { monthly = it }, note = lang.t("0 تعني بدون حد", "0 means no limit"))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(lang.t("السماح بالشراء", "Allow purchases"), style = Type.subheadlineBold, color = Brand.text)
                    Text(
                        lang.t("أوقفه لمنع أي شراء ببطاقة هذا الطالب.", "Turn it off to block every purchase with this student's card."),
                        style = Type.footnote,
                        color = Brand.secondary,
                    )
                }
                Spacer(Modifier.width(10.dp))
                Switch(checked = purchases, onCheckedChange = { purchases = it }, colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid))
            }
        }

        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            IconLabel(lang.t("المنتجات المسموحة", "Allowed products"), Icons.Rounded.Checklist, style = Type.headline, color = Tone.GREEN.ink, iconSize = 20.dp)
            Text(
                if (allowed.isEmpty()) {
                    lang.t("لم تحدد أي منتج، لذلك جميع المنتجات مسموحة.", "Nothing selected, so every product is allowed.")
                } else {
                    lang.t("${allowed.size} منتج محدد، وغيرها غير مسموح.", "${allowed.size} selected; everything else is blocked.")
                },
                style = Type.footnote,
                color = Brand.secondary,
            )
            if (cafe.menu.isEmpty()) {
                Text(lang.t("لا توجد منتجات في القائمة بعد.", "There are no products on the menu yet."), style = Type.subheadline, color = Brand.secondary)
            } else {
                for (item in cafe.menu) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(item.name, style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                        Text(Money.text(item.priceMinor, lang), style = Type.footnote, color = Brand.secondary)
                        Spacer(Modifier.width(10.dp))
                        Switch(
                            checked = item.id in allowed,
                            onCheckedChange = { on -> allowed = if (on) allowed + item.id else allowed - item.id },
                            colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid),
                        )
                    }
                }
                if (allowed.isNotEmpty()) {
                    SoftButton(text = lang.t("السماح بكل المنتجات", "Allow every product"), onClick = { allowed = emptySet() }, tone = Tone.SLATE)
                }
            }
        }

        PrimaryButton(
            text = lang.t("حفظ الحدود والخيارات", "Save spending rules"),
            onClick = {
                if (d != null && m != null) {
                    val ids = cafe.menu.map { it.id }.filter { it in allowed }
                    scope.launch {
                        cafe.saveSettings(
                            record,
                            daily = Money.plain(Money.minorOf(d)),
                            monthly = Money.plain(Money.minorOf(m)),
                            allowed = ids,
                            purchases = purchases,
                        )
                    }
                }
            },
            enabled = canSave,
            loading = cafe.busy,
            tone = Tone.VIOLET,
            icon = Icons.Rounded.Check,
        )
    }
}

@Composable
private fun RuleField(title: String, value: String, onChange: (String) -> Unit, note: String?) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, style = Type.subheadlineBold, color = Brand.text)
        LtrField(value = value, onChange = onChange, placeholder = "0", decimal = true)
        if (note != null) Text(note, style = Type.caption, color = Brand.secondary)
    }
}

// MARK: The card

/** The child's permanent cafeteria card as a QR code, and the way to cancel a lost one. */
@Composable
fun CardSection(record: CafeRecord, cafe: CafeStore) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var confirmRevoke by remember { mutableStateOf(false) }
    val token = cafe.cardToken
    val picture = remember(token) { token?.let { QRCode.image(it) } }

    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            IconLabel(lang.t("بطاقة الطالب للمقصف", "Student cafeteria card"), Icons.Rounded.QrCode, style = Type.headline, color = Tone.TEAL.ink, iconSize = 20.dp)
            Text(
                lang.t(
                    "رمز QR دائم يقرؤه الكاشير عند الشراء. اعرضه من جوالك أو اطبعه كالبطاقة المدرسية.",
                    "A permanent QR code the cashier scans at the till. Show it from your phone or print it like a school card.",
                ),
                style = Type.footnote,
                color = Brand.secondary,
            )
            if (picture != null) {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(record.studentName, style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text)
                    Text(
                        (record.schoolName ?: "") + " — " + record.cafeteria.name,
                        style = Type.footnote,
                        color = Brand.secondary,
                        textAlign = TextAlign.Center,
                    )
                    Box(Modifier.clip(RoundedCornerShape(16.dp)).background(Color.White).padding(14.dp)) {
                        Image(
                            bitmap = picture.asImageBitmap(),
                            contentDescription = record.studentName,
                            filterQuality = FilterQuality.None,
                            modifier = Modifier.size(240.dp),
                        )
                    }
                    SoftButton(
                        text = lang.t("مشاركة أو طباعة البطاقة", "Share or print the card"),
                        onClick = {
                            val out = ByteArrayOutputStream()
                            picture.compress(Bitmap.CompressFormat.PNG, 100, out)
                            Share.shareFile(context, out.toByteArray(), record.studentName + ".png", "image/png")
                        },
                        tone = Tone.TEAL,
                        icon = Icons.Rounded.Share,
                    )
                }
            } else {
                PrimaryButton(
                    text = lang.t("عرض البطاقة الدائمة", "Show the permanent card"),
                    onClick = { scope.launch { cafe.showCard(record) } },
                    enabled = !cafe.busy && record.cafeteria.isActive,
                    loading = cafe.busy,
                    tone = Tone.TEAL,
                    icon = Icons.Rounded.QrCodeScanner,
                )
            }
        }

        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            IconLabel(lang.t("فُقدت البطاقة؟", "Lost the card?"), Icons.Rounded.ReportProblem, style = Type.headline, color = Tone.RED.ink, iconSize = 20.dp)
            Text(
                lang.t("ألغِها وأصدر أخرى، فتتوقف البطاقة القديمة عن العمل فورًا.", "Cancel it and issue a new one; the old card stops working immediately."),
                style = Type.footnote,
                color = Brand.secondary,
            )
            SoftButton(text = lang.t("إلغاء بطاقة مفقودة", "Cancel a lost card"), onClick = { confirmRevoke = true }, tone = Tone.RED, enabled = !cafe.busy)
        }
    }

    if (confirmRevoke) {
        ConfirmChoiceDialog(
            title = lang.t("هل فُقدت البطاقة؟ ستُلغى البطاقة المطبوعة السابقة نهائيًا.", "Lost card? The previously printed card is cancelled for good."),
            confirmLabel = lang.t("نعم، إلغاء البطاقة", "Yes, cancel the card"),
            cancelLabel = lang.t("لا", "No"),
            onConfirm = { scope.launch { cafe.revokeCard(record) } },
            onDismiss = { confirmRevoke = false },
        )
    }
}

object QRCode {
    /** Pixels per module of the picture, and the white margin around the code (in modules). */
    const val scale: Int = 10
    const val margin: Int = 2

    /** The modules of the QR code of a text (error correction M, as on iOS): `true` is dark; null when the text is too long. */
    fun matrix(text: String): Array<BooleanArray>? = QrEncoder.encode(text, QrEncoder.Level.M)

    /** The QR picture of a text, sharp when drawn without smoothing. */
    fun image(text: String): Bitmap? {
        val modules = matrix(text) ?: return null
        val side = (modules.size + margin * 2) * scale
        val pixels = IntArray(side * side) { android.graphics.Color.WHITE }
        for (y in modules.indices) {
            for (x in modules[y].indices) {
                if (!modules[y][x]) continue
                val left = (x + margin) * scale
                val top = (y + margin) * scale
                for (dy in 0 until scale) {
                    val row = (top + dy) * side
                    for (dx in 0 until scale) pixels[row + left + dx] = android.graphics.Color.BLACK
                }
            }
        }
        return Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888)
    }
}

// MARK: QR encoder

/**
 * A QR code encoder (byte mode, ISO/IEC 18004), written out because the app has no barcode-writing library: ML Kit only reads codes.
 * It does what Core Image's CIQRCodeGenerator does on iOS: the smallest version that holds the text at the chosen error correction level,
 * and the mask with the lowest penalty. `true` is a dark module; rows are indexed [y][x].
 */
object QrEncoder {
    /** Error correction levels with their two format bits. */
    enum class Level(val ordinalIndex: Int, val formatBits: Int) { L(0, 1), M(1, 0), Q(2, 3), H(3, 2) }

    fun encode(text: String, level: Level = Level.M): Array<BooleanArray>? = encode(text.toByteArray(Charsets.UTF_8), level)

    fun encode(data: ByteArray, level: Level = Level.M): Array<BooleanArray>? {
        var version = 1
        var countBits: Int
        while (true) {
            countBits = if (version <= 9) 8 else 16
            val used = 4 + countBits + data.size * 8
            if (data.size < (1 shl countBits) && used <= dataCodewords(version, level) * 8) break
            if (version >= 40) return null
            version++
        }
        val capacity = dataCodewords(version, level) * 8
        val bits = ArrayList<Boolean>(capacity)
        fun append(value: Int, length: Int) {
            for (i in length - 1 downTo 0) bits.add(((value ushr i) and 1) != 0)
        }
        append(0x4, 4)
        append(data.size, countBits)
        for (byte in data) append(byte.toInt() and 0xFF, 8)
        append(0, minOf(4, capacity - bits.size))
        append(0, (8 - bits.size % 8) % 8)
        var pad = 0xEC
        while (bits.size < capacity) {
            append(pad, 8)
            pad = pad xor 0xEC xor 0x11
        }
        val codewords = ByteArray(capacity / 8)
        for (i in bits.indices) if (bits[i]) codewords[i ushr 3] = (codewords[i ushr 3].toInt() or (1 shl (7 - (i and 7)))).toByte()
        return Grid(version, level).build(addEccAndInterleave(codewords, version, level))
    }

    private class Grid(val version: Int, val level: Level) {
        val size = version * 4 + 17
        val modules = Array(size) { BooleanArray(size) }
        val isFunction = Array(size) { BooleanArray(size) }

        fun build(allCodewords: ByteArray): Array<BooleanArray> {
            drawFunctionPatterns()
            drawCodewords(allCodewords)
            var best = 0
            var bestPenalty = Int.MAX_VALUE
            for (mask in 0 until 8) {
                applyMask(mask)
                drawFormatBits(mask)
                val penalty = penaltyScore()
                if (penalty < bestPenalty) {
                    best = mask
                    bestPenalty = penalty
                }
                applyMask(mask) // undo: XOR twice
            }
            applyMask(best)
            drawFormatBits(best)
            return modules
        }

        private fun set(x: Int, y: Int, dark: Boolean) {
            modules[y][x] = dark
            isFunction[y][x] = true
        }

        private fun drawFunctionPatterns() {
            for (i in 0 until size) {
                set(6, i, i % 2 == 0)
                set(i, 6, i % 2 == 0)
            }
            drawFinder(3, 3)
            drawFinder(size - 4, 3)
            drawFinder(3, size - 4)
            val positions = alignmentPositions()
            val count = positions.size
            for (i in 0 until count) {
                for (j in 0 until count) {
                    if ((i == 0 && j == 0) || (i == 0 && j == count - 1) || (i == count - 1 && j == 0)) continue
                    drawAlignment(positions[i], positions[j])
                }
            }
            drawFormatBits(0)
            drawVersion()
        }

        private fun drawFinder(x: Int, y: Int) {
            for (dy in -4..4) {
                for (dx in -4..4) {
                    val distance = maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy))
                    val xx = x + dx
                    val yy = y + dy
                    if (xx in 0 until size && yy in 0 until size) set(xx, yy, distance != 2 && distance != 4)
                }
            }
        }

        private fun drawAlignment(x: Int, y: Int) {
            for (dy in -2..2) for (dx in -2..2) set(x + dx, y + dy, maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy)) != 1)
        }

        private fun alignmentPositions(): IntArray {
            if (version == 1) return IntArray(0)
            val count = version / 7 + 2
            val step = (version * 8 + count * 3 + 5) / (count * 4 - 4) * 2
            val result = IntArray(count)
            result[0] = 6
            var position = size - 7
            for (i in count - 1 downTo 1) {
                result[i] = position
                position -= step
            }
            return result
        }

        private fun drawFormatBits(mask: Int) {
            val data = (level.formatBits shl 3) or mask
            var remainder = data
            for (i in 0 until 10) remainder = (remainder shl 1) xor ((remainder ushr 9) * 0x537)
            val bits = ((data shl 10) or remainder) xor 0x5412
            for (i in 0..5) set(8, i, bit(bits, i))
            set(8, 7, bit(bits, 6))
            set(8, 8, bit(bits, 7))
            set(7, 8, bit(bits, 8))
            for (i in 9 until 15) set(14 - i, 8, bit(bits, i))
            for (i in 0 until 8) set(size - 1 - i, 8, bit(bits, i))
            for (i in 8 until 15) set(8, size - 15 + i, bit(bits, i))
            set(8, size - 8, true)
        }

        private fun drawVersion() {
            if (version < 7) return
            var remainder = version
            for (i in 0 until 12) remainder = (remainder shl 1) xor ((remainder ushr 11) * 0x1F25)
            val bits = (version shl 12) or remainder
            for (i in 0 until 18) {
                val dark = bit(bits, i)
                val a = size - 11 + i % 3
                val b = i / 3
                set(a, b, dark)
                set(b, a, dark)
            }
        }

        private fun drawCodewords(data: ByteArray) {
            var i = 0
            var right = size - 1
            while (right >= 1) {
                if (right == 6) right = 5
                for (vertical in 0 until size) {
                    for (j in 0..1) {
                        val x = right - j
                        val upward = ((right + 1) and 2) == 0
                        val y = if (upward) size - 1 - vertical else vertical
                        if (!isFunction[y][x] && i < data.size * 8) {
                            modules[y][x] = bit(data[i ushr 3].toInt(), 7 - (i and 7))
                            i++
                        }
                    }
                }
                right -= 2
            }
        }

        private fun applyMask(mask: Int) {
            for (y in 0 until size) {
                for (x in 0 until size) {
                    val invert = when (mask) {
                        0 -> (x + y) % 2 == 0
                        1 -> y % 2 == 0
                        2 -> x % 3 == 0
                        3 -> (x + y) % 3 == 0
                        4 -> (x / 3 + y / 2) % 2 == 0
                        5 -> x * y % 2 + x * y % 3 == 0
                        6 -> (x * y % 2 + x * y % 3) % 2 == 0
                        else -> ((x + y) % 2 + x * y % 3) % 2 == 0
                    }
                    if (invert && !isFunction[y][x]) modules[y][x] = !modules[y][x]
                }
            }
        }

        /** The four penalty rules of the standard (runs, 2×2 blocks, finder-like patterns, dark balance). */
        private fun penaltyScore(): Int {
            var result = 0
            for (line in 0 until size) {
                result += runPenalty { modules[line][it] }
                result += runPenalty { modules[it][line] }
                result += finderLikePenalty { modules[line][it] }
                result += finderLikePenalty { modules[it][line] }
            }
            for (y in 0 until size - 1) {
                for (x in 0 until size - 1) {
                    val color = modules[y][x]
                    if (color == modules[y][x + 1] && color == modules[y + 1][x] && color == modules[y + 1][x + 1]) result += 3
                }
            }
            var dark = 0
            for (row in modules) for (cell in row) if (cell) dark++
            val total = size * size
            val k = (kotlin.math.abs(dark * 20 - total * 10) + total - 1) / total - 1
            result += k * 10
            return result
        }

        private inline fun runPenalty(at: (Int) -> Boolean): Int {
            var result = 0
            var run = 1
            for (i in 1 until size) {
                if (at(i) == at(i - 1)) {
                    run++
                } else {
                    if (run >= 5) result += 3 + (run - 5)
                    run = 1
                }
            }
            if (run >= 5) result += 3 + (run - 5)
            return result
        }

        private inline fun finderLikePenalty(at: (Int) -> Boolean): Int {
            val pattern = booleanArrayOf(true, false, true, true, true, false, true)
            var result = 0
            for (start in 0..size - 7) {
                var match = true
                for (k in 0 until 7) if (at(start + k) != pattern[k]) { match = false; break }
                if (!match) continue
                // Four light modules on either side (the edge of the symbol counts as light).
                var before = true
                for (k in 1..4) if (start - k >= 0 && at(start - k)) { before = false; break }
                var after = true
                for (k in 0 until 4) if (start + 7 + k < size && at(start + 7 + k)) { after = false; break }
                if (before) result += 40
                if (after) result += 40
            }
            return result
        }
    }

    private fun bit(value: Int, index: Int): Boolean = ((value ushr index) and 1) != 0

    // MARK: Capacity tables (the standard's, indexed by level then version; index 0 unused)

    private val ECC_CODEWORDS_PER_BLOCK = arrayOf(
        intArrayOf(-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30),
        intArrayOf(-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28),
        intArrayOf(-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30),
        intArrayOf(-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30),
    )

    private val NUM_ERROR_CORRECTION_BLOCKS = arrayOf(
        intArrayOf(-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25),
        intArrayOf(-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49),
        intArrayOf(-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68),
        intArrayOf(-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81),
    )

    private fun rawDataModules(version: Int): Int {
        var result = (16 * version + 128) * version + 64
        if (version >= 2) {
            val count = version / 7 + 2
            result -= (25 * count - 10) * count - 55
            if (version >= 7) result -= 36
        }
        return result
    }

    internal fun dataCodewords(version: Int, level: Level): Int =
        rawDataModules(version) / 8 -
            ECC_CODEWORDS_PER_BLOCK[level.ordinalIndex][version] * NUM_ERROR_CORRECTION_BLOCKS[level.ordinalIndex][version]

    private fun addEccAndInterleave(data: ByteArray, version: Int, level: Level): ByteArray {
        val blockCount = NUM_ERROR_CORRECTION_BLOCKS[level.ordinalIndex][version]
        val eccLength = ECC_CODEWORDS_PER_BLOCK[level.ordinalIndex][version]
        val rawCodewords = rawDataModules(version) / 8
        val shortBlocks = blockCount - rawCodewords % blockCount
        val shortLength = rawCodewords / blockCount
        val divisor = reedSolomonDivisor(eccLength)
        val blocks = ArrayList<ByteArray>(blockCount)
        var k = 0
        for (i in 0 until blockCount) {
            val length = shortLength - eccLength + (if (i < shortBlocks) 0 else 1)
            val dat = data.copyOfRange(k, k + length)
            k += length
            val ecc = reedSolomonRemainder(dat, divisor)
            val block = dat.copyOf(shortLength + 1)
            System.arraycopy(ecc, 0, block, block.size - eccLength, ecc.size)
            blocks.add(block)
        }
        val result = ByteArray(rawCodewords)
        var index = 0
        for (i in 0 until shortLength + 1) {
            for (j in 0 until blockCount) {
                if (i != shortLength - eccLength || j >= shortBlocks) {
                    result[index++] = blocks[j][i]
                }
            }
        }
        return result
    }

    private fun reedSolomonDivisor(degree: Int): ByteArray {
        val result = ByteArray(degree)
        result[degree - 1] = 1
        var root = 1
        for (i in 0 until degree) {
            for (j in 0 until degree) {
                result[j] = multiply(result[j].toInt() and 0xFF, root).toByte()
                if (j + 1 < degree) result[j] = (result[j].toInt() xor result[j + 1].toInt()).toByte()
            }
            root = multiply(root, 0x02)
        }
        return result
    }

    private fun reedSolomonRemainder(data: ByteArray, divisor: ByteArray): ByteArray {
        val result = ByteArray(divisor.size)
        for (byte in data) {
            val factor = (byte.toInt() xor result[0].toInt()) and 0xFF
            System.arraycopy(result, 1, result, 0, result.size - 1)
            result[result.size - 1] = 0
            for (i in result.indices) result[i] = (result[i].toInt() xor multiply(divisor[i].toInt() and 0xFF, factor)).toByte()
        }
        return result
    }

    /** Multiplication in GF(2^8) modulo x^8 + x^4 + x^3 + x^2 + 1. */
    internal fun multiply(x: Int, y: Int): Int {
        var z = 0
        for (i in 7 downTo 0) {
            z = (z shl 1) xor ((z ushr 7) * 0x11D)
            z = z xor (((y ushr i) and 1) * x)
        }
        return z and 0xFF
    }
}
