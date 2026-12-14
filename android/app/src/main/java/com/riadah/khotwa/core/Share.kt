package com.riadah.khotwa.core

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.FileProvider
import java.io.File

/** Opening links, sharing text and files, calling and WhatsApp: what ShareLink, Link and openURL do on iOS. */
object Share {
    /** A web page in a browser tab over the app (Safari on iOS). */
    fun openUrl(context: Context, url: String) {
        val uri = Uri.parse(url)
        try {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, uri)
        } catch (_: ActivityNotFoundException) {
            startQuietly(context, Intent(Intent.ACTION_VIEW, uri))
        }
    }

    /** The system share sheet with some text (a summary, a message to copy). */
    fun shareText(context: Context, text: String, title: String? = null) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
            if (title != null) putExtra(Intent.EXTRA_SUBJECT, title)
        }
        startQuietly(context, Intent.createChooser(send, title))
    }

    /** Writes a file the app made (an Excel report, a PDF) to the app's share folder and offers it to other apps. */
    fun shareFile(context: Context, data: ByteArray, fileName: String, mimeType: String) {
        val file = writeShared(context, data, fileName)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mimeType
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startQuietly(context, Intent.createChooser(send, fileName).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }

    /** The same file, opened in the app that shows its kind (a PDF viewer). Falls back to sharing. */
    fun openFile(context: Context, data: ByteArray, fileName: String, mimeType: String) {
        val file = writeShared(context, data, fileName)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val view = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            context.startActivity(view.addNewTaskIfNeeded(context))
        } catch (_: ActivityNotFoundException) {
            shareFile(context, data, fileName, mimeType)
        }
    }

    /** The phone app with the number filled in (no call is placed without the person pressing call). */
    fun dial(context: Context, phone: String) {
        startQuietly(context, Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.filter { it.isDigit() || it == '+' })))
    }

    /** A WhatsApp chat with the number, with the text ready to send (wa.me opens WhatsApp or its web page). */
    fun whatsApp(context: Context, phone: String, text: String? = null) {
        val digits = saudiInternational(phone)
        val query = if (text.isNullOrEmpty()) "" else "?text=" + Uri.encode(text)
        startQuietly(context, Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digits$query")))
    }

    /** 05xxxxxxxx → 9665xxxxxxxx; numbers already in international form are kept. */
    fun saudiInternational(phone: String): String {
        val digits = phone.filter { it.isDigit() }
        return when {
            digits.startsWith("00") -> digits.drop(2)
            digits.startsWith("966") -> digits
            digits.startsWith("05") && digits.length == 10 -> "966" + digits.drop(1)
            digits.startsWith("5") && digits.length == 9 -> "966$digits"
            else -> digits
        }
    }

    private fun writeShared(context: Context, data: ByteArray, fileName: String): File {
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        val safe = fileName.replace(Regex("[\\\\/:*?\"<>|]"), "-")
        return File(dir, safe).apply { writeBytes(data) }
    }

    private fun startQuietly(context: Context, intent: Intent) {
        try {
            context.startActivity(intent.addNewTaskIfNeeded(context))
        } catch (_: ActivityNotFoundException) {
            // Nothing on the phone opens it; the screen stays as it was.
        }
    }

    private fun Intent.addNewTaskIfNeeded(context: Context): Intent =
        if (context is android.app.Activity) this else addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
