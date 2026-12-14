package com.riadah.khotwa.features.cafestaff

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.ErrorAlert
import com.riadah.khotwa.ui.FullSheet
import com.riadah.khotwa.ui.LocalSheetClose
import com.riadah.khotwa.ui.Pill
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.SoftButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** «الحوالات»: bank transfers parents report, waiting for the cafeteria to check them against the bank and approve (which adds the credit). */
@Composable
fun StaffTransfersScreen(store: CafeStaffStore, topMenu: @Composable () -> Unit = {}) {
    val lang = LocalLang.current
    var filter by rememberSaveable { mutableStateOf("pending") }
    var open by remember { mutableStateOf<StaffTransfer?>(null) }

    val rows = if (filter == "all") store.transfers else store.transfers.filter { it.status == filter }
    val waitingLabel = lang.t("بانتظار المراجعة", "Waiting") + " (" + store.pendingTransfers.size + ")"

    LaunchedEffect(Unit) { store.loadBalances() }

    ScreenScaffold(
        title = lang.t("الحوالات", "Transfers"),
        actions = { topMenu() },
        spacing = 12,
        refresh = {
            store.load()
            store.loadBalances()
        },
    ) {
        Segmented(
            options = listOf(
                "pending" to waitingLabel,
                "approved" to lang.t("المعتمدة", "Approved"),
                "rejected" to lang.t("المرفوضة", "Rejected"),
                "all" to lang.t("الكل", "All"),
            ),
            selection = filter,
            onSelect = { filter = it },
        )
        if (rows.isEmpty()) {
            EmptyState(
                icon = Icons.Rounded.Payments,
                title = if (filter == "pending") lang.t("لا توجد حوالات بانتظار المراجعة", "No transfers are waiting") else lang.t("لا توجد حوالات", "No transfers"),
            )
        }
        for (transfer in rows) {
            TransferLine(transfer, name = store.studentName(transfer), modifier = Modifier.clickable { open = transfer })
        }
    }

    val shown = open
    if (shown != null) {
        FullSheet(onDismiss = { open = null }) {
            TransferReviewSheet(store, shown)
        }
    }
}

@Composable
private fun TransferLine(transfer: StaffTransfer, name: String?, modifier: Modifier = Modifier) {
    val lang = LocalLang.current
    val day = DateText.medium(DateText.riyadhDay(transfer.createdAt), lang.language)
    Column(Modifier.clip(RoundedCornerShape(Brand.radius)).then(modifier).card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(Money.text(transfer.amountMinor, lang), style = Type.title3.copy(fontWeight = FontWeight.Bold), color = Brand.text, modifier = Modifier.weight(1f))
            Pill(text = TransferStyle.label(transfer.status, lang), tone = TransferStyle.tone(transfer.status))
        }
        if (name != null) PersonLine(name)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(transfer.bankReference ?: "", style = Type.footnote, color = Brand.secondary, modifier = Modifier.weight(1f))
            Text(day, style = Type.footnote, color = Brand.secondary)
        }
    }
}

@Composable
private fun PersonLine(name: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Person, contentDescription = null, tint = Brand.solid, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(name, style = Type.subheadline, color = Brand.text)
    }
}

/** The receipt as the server sent it: the PDF's pages drawn as pictures, or the picture itself. */
private sealed class ReceiptPreview {
    class Pages(val pages: List<ImageBitmap>) : ReceiptPreview()
    class Picture(val image: ImageBitmap) : ReceiptPreview()
    object Blank : ReceiptPreview()
}

@Composable
private fun TransferReviewSheet(store: CafeStaffStore, transfer: StaffTransfer) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val dismiss = LocalSheetClose.current
    var note by rememberSaveable { mutableStateOf("") }
    var file by remember { mutableStateOf<ReceiptPreview?>(null) }
    var loadingFile by remember { mutableStateOf(false) }
    var fileProblem by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf<Boolean?>(null) }
    val pending = transfer.status == "pending"

    DisposableEffect(Unit) {
        store.sheetShown = true
        onDispose { store.sheetShown = false }
    }

    LaunchedEffect(transfer.id) {
        loadingFile = true
        val loaded = store.receiptFile(transfer)
        if (loaded != null) {
            val (bytes, type) = loaded
            file = withContext(Dispatchers.IO) { preview(context.cacheDir, bytes, type) }
        } else {
            fileProblem = true
        }
        loadingFile = false
    }

    ScreenScaffold(title = lang.t("مراجعة الحوالة", "Review the transfer"), spacing = 14) {
        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(Money.text(transfer.amountMinor, lang), style = Type.largeTitle, color = Brand.text)
            store.studentName(transfer)?.let { PersonLine(it) }
            Text(
                lang.t("رقم العملية البنكية", "Bank reference") + ": " + (transfer.bankReference ?: ""),
                style = Type.subheadline,
                color = Brand.secondary,
            )
            Pill(text = TransferStyle.label(transfer.status, lang), tone = TransferStyle.tone(transfer.status))
            val reviewed = transfer.reviewNote
            if (!reviewed.isNullOrEmpty()) Text(reviewed, style = Type.footnote, color = Brand.secondary)
        }

        Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(lang.t("إيصال ولي الأمر", "The parent's receipt"), style = Type.headline, color = Brand.text)
            val shown = file
            when {
                loadingFile -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Brand.solid) }
                shown is ReceiptPreview.Pages -> Column(
                    Modifier
                        .fillMaxWidth()
                        .height(360.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(Brand.page)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (page in shown.pages) {
                        Image(page, contentDescription = null, contentScale = ContentScale.FillWidth, modifier = Modifier.fillMaxWidth())
                    }
                }
                shown is ReceiptPreview.Picture -> Image(
                    shown.image,
                    contentDescription = null,
                    contentScale = ContentScale.FillWidth,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)),
                )
                shown is ReceiptPreview.Blank -> Unit
                else -> Text(
                    if (fileProblem) lang.t("تعذر تحميل الإيصال.", "The receipt could not be loaded.") else lang.t("لم يرفق ولي الأمر إيصالًا.", "The parent attached no receipt."),
                    style = Type.subheadline,
                    color = Brand.secondary,
                )
            }
        }

        if (pending) {
            Column(Modifier.card(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    lang.t("تأكد من وصول المبلغ في كشف البنك قبل الاعتماد.", "Check that the amount is in the bank statement before approving."),
                    style = Type.footnote,
                    color = Brand.secondary,
                )
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    placeholder = { Text(lang.t("ملاحظة (اختياري)", "Note (optional)")) },
                    minLines = 1,
                    maxLines = 3,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Brand.page,
                        unfocusedContainerColor = Brand.page,
                        unfocusedBorderColor = Brand.page,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                PrimaryButton(
                    text = lang.t("اعتماد وإضافة الرصيد", "Approve and add the credit"),
                    onClick = { asking = true },
                    enabled = !store.busy,
                )
                SoftButton(
                    text = lang.t("رفض", "Reject"),
                    onClick = { asking = false },
                    tone = Tone.RED,
                    enabled = !store.busy,
                )
            }
        }
    }

    val approve = asking
    if (approve != null) {
        AlertDialog(
            onDismissRequest = { asking = null },
            title = {
                Text(
                    if (approve) lang.t("اعتماد الحوالة؟ سيُضاف المبلغ إلى رصيد الطالب.", "Approve? The amount is added to the student's balance.")
                    else lang.t("رفض الحوالة؟", "Reject this transfer?"),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    asking = null
                    scope.launch { if (store.review(transfer, approve, note)) dismiss?.invoke() }
                }) {
                    Text(
                        if (approve) lang.t("اعتماد", "Approve") else lang.t("رفض", "Reject"),
                        color = if (approve) Brand.solid else Tone.RED.ink,
                    )
                }
            },
            dismissButton = { TextButton(onClick = { asking = null }) { Text(lang.t("رجوع", "Back")) } },
        )
    }

    ErrorAlert(
        message = store.actionError,
        onDismiss = { store.actionError = null },
        title = lang.t("تعذر إتمام الإجراء", "Could not do that"),
    )
}

/** Draws the receipt: up to ten pages of a PDF, or a picture. Something else (or a broken file) draws nothing, as on iOS. */
private fun preview(cacheDir: File, bytes: ByteArray, type: String): ReceiptPreview {
    if (type.contains("pdf")) {
        val temp = runCatching { File.createTempFile("receipt", ".pdf", cacheDir) }.getOrNull() ?: return ReceiptPreview.Blank
        return try {
            temp.writeBytes(bytes)
            ParcelFileDescriptor.open(temp, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
                PdfRenderer(descriptor).use { renderer ->
                    val pages = mutableListOf<ImageBitmap>()
                    for (index in 0 until minOf(renderer.pageCount, 10)) {
                        renderer.openPage(index).use { page ->
                            val width = 1000
                            val height = maxOf(1, (width.toLong() * page.height / maxOf(1, page.width)).toInt())
                            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                            bitmap.eraseColor(AndroidColor.WHITE)
                            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                            pages.add(bitmap.asImageBitmap())
                        }
                    }
                    ReceiptPreview.Pages(pages)
                }
            }
        } catch (_: Exception) {
            ReceiptPreview.Blank
        } finally {
            temp.delete()
        }
    }
    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return ReceiptPreview.Blank
    return ReceiptPreview.Picture(bitmap.asImageBitmap())
}
