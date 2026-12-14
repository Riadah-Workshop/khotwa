package com.riadah.khotwa.features.staff

import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.text.style.StyleSpan
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.StaffTrip
import com.riadah.khotwa.core.StaffTripStudent
import java.io.ByteArrayOutputStream

/**
 * The printable consent forms of a trip: one A4 page per student, with the website's wording (app/trip-consents.tsx `TripPrint`).
 * The file is opened in a PDF viewer (to print) or shared from the phone.
 *
 * What goes on a page is worked out in plain Kotlin ([blocks], [facts], [fileName]) so it can be checked without Android; [make] draws
 * it with the platform's PdfDocument, each block through a StaticLayout so Arabic is shaped and runs right to left.
 */
object TripConsentPDF {
    /** A4 in points (595.2 × 841.8 on iOS; PdfDocument takes whole points). */
    const val pageWidth = 595
    const val pageHeight = 842
    private const val margin = 48f

    /** A file name that is safe on any system: the day and the start of the trip's id. */
    fun fileName(trip: StaffTrip): String = "consents-" + trip.eventDate + "-" + trip.id.take(8).lowercase() + ".pdf"

    // MARK: Words

    /** The facts of the form, label then value (a row with no value is left out). */
    fun facts(trip: StaffTrip, row: StaffTripStudent, arabic: Boolean, lang: LanguageStore): List<Pair<String, String>> {
        val out = mutableListOf<Pair<String, String>>()
        out.add(lang.t("اسم الطالب", "Student name") to row.name)
        out.add(lang.t("الصف / الفصل", "Grade / Class") to row.grade + " / " + row.classroom)
        val destination = trip.destination
        if (!destination.isNullOrEmpty()) out.add(lang.t("الوجهة", "Destination") to destination)
        out.add(lang.t("التاريخ", "Date") to trip.eventDate)
        out.add(lang.t("موعد التجمع", "Meeting time") to TripLogic.formatTime(trip.meetingTime, arabic))
        val departure = trip.departureTime
        if (!departure.isNullOrEmpty()) out.add(lang.t("موعد الانطلاق", "Departure time") to TripLogic.formatTime(departure, arabic))
        out.add(lang.t("موعد العودة", "Return time") to TripLogic.formatTime(trip.returnTime, arabic))
        out.add(lang.t("المشرف المسؤول", "Supervising staff member") to trip.supervisor)
        return out
    }

    /**
     * One piece of a page, top to bottom. `before` is the space above it, `gap` the space under it. A block with a `label` is written
     * «label: text» with the label in bold. A `rule` is the thin line under the school's name (it has no text).
     */
    data class Block(
        val text: String,
        val size: Float,
        val bold: Boolean = false,
        val centered: Boolean = false,
        val before: Float = 0f,
        val gap: Float = 8f,
        val label: String? = null,
        val rule: Boolean = false,
    )

    /** Everything on one student's page in order, the footer aside ([footer]). */
    fun blocks(trip: StaffTrip, row: StaffTripStudent, school: String, principal: String, arabic: Boolean, lang: LanguageStore): List<Block> {
        val out = mutableListOf<Block>()
        out.add(Block(school, 15f, bold = true, centered = true, gap = 10f))
        out.add(Block("", 0f, rule = true))
        out.add(Block(lang.t("موافقة ولي الأمر على المشاركة", "Parent consent to participate"), 21f, bold = true, centered = true, before = 6f, gap = 6f))
        out.add(Block(trip.title, 16f, bold = true, centered = true, gap = 16f))
        for ((label, value) in facts(trip, row, arabic, lang)) {
            out.add(Block(value, 13f, label = label, gap = 7f))
        }
        val details = trip.details
        if (!details.isNullOrEmpty()) out.add(Block(details, 12f, before = 4f, gap = 10f))
        val request = lang.t(
            "ولي الأمر الكريم، نرجو الاطلاع على التفاصيل وتحديد اختياركم أدناه، ثم إعادة النموذج إلى المدرسة.",
            "Dear parent, please review the details, select your choice below and return this form to the school.",
        )
        out.add(Block(request, 13f, before = 8f, gap = 16f))
        val choices = "□ " + lang.t("موافق", "Approved") + "          □ " + lang.t("غير موافق", "Declined")
        out.add(Block(choices, 15f, bold = true, gap = 22f))
        out.add(Block(lang.t("اسم ولي الأمر", "Parent / Guardian name") + ": ______________________________", 13f, gap = 14f))
        val signature = lang.t("التوقيع", "Signature") + ": __________________    " + lang.t("التاريخ", "Date") + ": ______________"
        out.add(Block(signature, 13f, gap = 30f))
        val head = principal.ifEmpty { "________________" }
        val people = lang.t("مدير المدرسة", "School Principal") + ": " + head + "      " +
            lang.t("المشرف المسؤول", "Supervising staff member") + ": " + trip.supervisor
        out.add(Block(people, 12f, gap = 10f))
        return out
    }

    /** The line at the foot of every page: «خطوة — 3F2B8C1E». */
    fun footer(trip: StaffTrip, lang: LanguageStore): String = lang.t("خطوة", "Khotwa") + " — " + trip.id.take(8).uppercase()

    // MARK: Drawing

    /** Writes the forms and returns the PDF's bytes, or null when there is nobody to write one for or the file could not be made. */
    fun make(trip: StaffTrip, rows: List<StaffTripStudent>, school: String, principal: String, lang: LanguageStore): ByteArray? {
        if (rows.isEmpty()) return null
        val arabic = lang.language.isArabic
        val document = PdfDocument()
        return try {
            rows.forEachIndexed { index, row ->
                val info = PdfDocument.PageInfo.Builder(pageWidth, pageHeight, index + 1).create()
                val page = document.startPage(info)
                drawPage(page.canvas, blocks(trip, row, school, principal, arabic, lang), footer(trip, lang), arabic)
                document.finishPage(page)
            }
            val out = ByteArrayOutputStream()
            document.writeTo(out)
            out.toByteArray()
        } catch (error: Exception) {
            null
        } finally {
            document.close()
        }
    }

    private fun drawPage(canvas: android.graphics.Canvas, blocks: List<Block>, footer: String, arabic: Boolean) {
        var y = margin
        for (block in blocks) {
            y += block.before
            y = if (block.rule) rule(canvas, y) else put(canvas, block, y, arabic)
        }
        put(canvas, Block(footer, 9f, gap = 0f), pageHeight - margin - 12f, arabic)
    }

    /** Draws the text in the width of the page below `y` and returns the next free `y`. */
    private fun put(canvas: android.graphics.Canvas, block: Block, y: Float, arabic: Boolean): Float {
        val width = (pageWidth - margin * 2).toInt()
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.BLACK
            textSize = block.size
            typeface = if (block.bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        }
        val text: CharSequence = if (block.label != null) {
            val builder = SpannableStringBuilder()
            builder.append(block.label + ": ")
            builder.setSpan(StyleSpan(Typeface.BOLD), 0, builder.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            builder.append(block.text)
            builder
        } else {
            block.text
        }
        val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
            .setAlignment(if (block.centered) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
            .setTextDirection(if (arabic) TextDirectionHeuristics.RTL else TextDirectionHeuristics.LTR)
            .setIncludePad(false)
            .build()
        canvas.save()
        canvas.translate(margin, y)
        layout.draw(canvas)
        canvas.restore()
        return y + layout.height + block.gap
    }

    private fun rule(canvas: android.graphics.Canvas, y: Float): Float {
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.DKGRAY
            strokeWidth = 0.8f
            style = Paint.Style.STROKE
        }
        canvas.drawLine(margin, y, pageWidth - margin, y, paint)
        return y + 12f
    }
}
