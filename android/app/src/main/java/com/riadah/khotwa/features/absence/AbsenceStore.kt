package com.riadah.khotwa.features.absence

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.RollClass
import com.riadah.khotwa.core.RollCounts
import com.riadah.khotwa.core.RollDay
import com.riadah.khotwa.core.RollSet
import com.riadah.khotwa.core.RollSettle
import com.riadah.khotwa.core.RollStudent
import com.riadah.khotwa.core.RollWrite
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/** The Excel file of the Noor absence list, ready to share (a file URL on iOS). */
class ReportFile(val name: String, val data: ByteArray)

/** The absence officer's data: today's roll (GET/POST /api/absence-officer) and the Noor absence list built from it. */
class AbsenceStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var day: RollDay? by mutableStateOf(null)
    /** The student whose mark is being saved (the row shows a spinner and its buttons wait). */
    var savingID: String? by mutableStateOf(null)
    var settling: Boolean by mutableStateOf(false)

    // The Noor absence list: what to include, the optional Noor student file, and the Excel file built from them.
    var includeLate: Boolean by mutableStateOf(false)
    var noor: NoorReport.Numbers? by mutableStateOf(null)
    var noorFileName: String by mutableStateOf("")
    var noorProblem: String? by mutableStateOf(null)
    var reportFile: ReportFile? by mutableStateOf(null)
    var reportRows: List<List<String>> by mutableStateOf(emptyList())

    val classes: List<RollClass> get() = day?.classes ?: emptyList()
    val isOpen: Boolean get() = day?.window?.open ?: false

    suspend fun load() {
        loading = true
        loadError = null
        try {
            run { api.get<RollDay>("/api/absence-officer") }?.let { day = it }
        } finally {
            loading = false
        }
    }

    /** A quiet reload: skipped while a mark is being saved, and a failure keeps what is on screen. */
    suspend fun refresh() {
        if (savingID != null || settling || loading || day == null) return
        run(asAction = false) { api.get<RollDay>("/api/absence-officer") }?.let { day = it }
        loadError = null
    }

    fun rollClass(id: String): RollClass? = classes.firstOrNull { it.id == id }

    /** Marks one student. The server answers with the whole class as it is saved, and that answer replaces ours. */
    suspend fun mark(student: RollStudent, status: String, rollClass: RollClass) {
        if (savingID != null || student.status == status) return
        savingID = student.id
        try {
            val body = RollSet(studentId = student.id, status = status)
            run(asAction = true) { api.post<RollWrite, RollSet>("/api/absence-officer", body) }?.let { apply(it, rollClass) }
        } finally {
            savingID = null
        }
    }

    /** Closes the class: every student not marked yet becomes present. */
    suspend fun settle(rollClass: RollClass) {
        if (settling) return
        settling = true
        try {
            val body = RollSettle(grade = rollClass.grade, classroom = rollClass.classroom)
            run(asAction = true) { api.post<RollWrite, RollSettle>("/api/absence-officer", body) }?.let { apply(it, rollClass) }
        } finally {
            settling = false
        }
    }

    fun apply(answer: RollWrite, rollClass: RollClass) {
        val current = day ?: return
        val classes = current.classes.map { entry ->
            if (entry.id != rollClass.id) entry
            else RollClass(grade = entry.grade, classroom = entry.classroom, revision = answer.revision ?: entry.revision, students = answer.students)
        }
        day = RollDay(
            day = current.day,
            window = current.window,
            officer = current.officer,
            school = current.school,
            classes = classes,
            counts = counts(classes),
        )
    }

    // MARK: The Noor absence list

    val reportStudents: List<NoorReport.Row>
        get() = classes.flatMap { entry ->
            entry.students.map { NoorReport.Row(name = it.name, grade = entry.grade, classroom = entry.classroom, status = it.status) }
        }

    /** Changes whenever the list or its options change, so the screen rebuilds the file only then. */
    val reportKey: String
        get() {
            val marks = reportStudents.filter { it.status == "absent" || it.status == "late" }.joinToString(",") { it.name + it.status }
            val numbers = noorFileName + (noor?.map?.size ?: -1).toString()
            return (day?.day ?: "") + "|" + includeLate.toString() + "|" + numbers + "|" + marks.hashCode().toString()
        }

    /** Lists in the rows and writes the Excel file (the heading row is not counted). */
    fun rebuildReport() {
        val rows = NoorReport.rows(reportStudents, day = day?.day ?: "", includeLate = includeLate, numbers = noor?.map ?: emptyMap())
        reportRows = rows
        val today = day?.day
        if (rows.size <= 1 || today == null) {
            reportFile = null
            return
        }
        val sheet = lang.t("الغياب", "Absence")
        val data = Xlsx.make(sheet = sheet, rows = rows, widths = NoorReport.widths, rightToLeft = lang.language.isArabic)
        reportFile = ReportFile(NoorReport.fileName(today), data)
    }

    /** How many of the listed students a student number was found for. */
    val matchedNumbers: Int
        get() = reportRows.drop(1).count { (it.firstOrNull() ?: "").isNotEmpty() }

    fun clearNoorFile() {
        noor = null
        noorFileName = ""
        noorProblem = null
    }

    /** Reads a Noor student file (.xlsx or .csv) the person chose, only to find student numbers. It is read here and never sent anywhere. */
    suspend fun loadNoorFile(context: Context, uri: Uri?) {
        noorProblem = null
        if (uri == null) return
        val name = withContext(Dispatchers.IO) { displayName(context, uri) } ?: (uri.lastPathSegment ?: "")
        val ext = name.substringAfterLast('.', "").lowercase()
        if (ext == "xls") {
            noorProblem = lang.t(
                "ملف xls القديم لا يُقرأ هنا. افتحه في Excel أو Numbers واحفظه بصيغة xlsx، أو استخدم موقع خطوة.",
                "The old xls format cannot be read here. Open it in Excel or Numbers and save it as xlsx, or use the Khotwa website.",
            )
            return
        }
        val outcome: NoorReport.FileResult = withContext(Dispatchers.Default) {
            val data = withContext(Dispatchers.IO) { readLimited(context, uri, 20 * 1024 * 1024) }
            if (data == null) NoorReport.FileResult.Unreadable else NoorReport.read(data, ext)
        }
        val numbers: NoorReport.Numbers = when (outcome) {
            NoorReport.FileResult.Unreadable -> {
                noorProblem = lang.t("تعذر قراءة الملف. استخدم ملف نور بصيغة xlsx.", "The file could not be read. Use the Noor file as xlsx.")
                return
            }
            NoorReport.FileResult.NotNoor -> {
                noorProblem = lang.t(
                    "هذا ليس ملف نور للطلاب، أو لا يحتوي عمود «رقم الطالب».",
                    "This is not a Noor student file, or it has no \"رقم الطالب\" column.",
                )
                return
            }
            is NoorReport.FileResult.Found -> outcome.numbers
        }
        noor = numbers
        noorFileName = name
    }

    companion object {
        fun counts(classes: List<RollClass>): RollCounts {
            var absent = 0
            var present = 0
            var late = 0
            var unmarked = 0
            for (entry in classes) {
                for (student in entry.students) {
                    when (student.status) {
                        "absent" -> absent += 1
                        "present" -> present += 1
                        "late" -> late += 1
                        else -> unmarked += 1
                    }
                }
            }
            return RollCounts(absent = absent, present = present, late = late, unmarked = unmarked)
        }

        private fun displayName(context: Context, uri: Uri): String? = try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (column >= 0 && cursor.moveToFirst()) cursor.getString(column) else null
            }
        } catch (error: Exception) {
            null
        }

        /** The file's bytes, or null when it cannot be read or is larger than `limit`. */
        private fun readLimited(context: Context, uri: Uri, limit: Int): ByteArray? = try {
            context.contentResolver.openInputStream(uri)?.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(64 * 1024)
                var total = 0
                var tooLarge = false
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > limit) { tooLarge = true; break }
                    out.write(buffer, 0, count)
                }
                if (tooLarge) null else out.toByteArray()
            }
        } catch (error: Exception) {
            null
        }
    }
}
