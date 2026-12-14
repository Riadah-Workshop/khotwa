package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.ReportCalendar
import com.riadah.khotwa.core.ReportCalendarSaved
import com.riadah.khotwa.core.ReportData
import com.riadah.khotwa.core.ReportPeople
import com.riadah.khotwa.core.ReportPerson
import com.riadah.khotwa.core.ReportSetup
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.get
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.serialization.KSerializer

/** The other reports a comparison needs, besides the one on the overview: the period compared with, and a student in the two periods. */
enum class ReportSlotName { OTHER, STUDENT_NOW, STUDENT_BEFORE }

/** One of those reports: what is on screen (kept while the next one comes), whether the next one is coming, and why it could not be loaded. */
data class ReportSlot(val data: ReportData? = null, val loading: Boolean = false, val error: String? = null)

/**
 * «تقارير الحضور والغياب»: the setup (today, the school calendar, grades and classes), one report at a time, the reports a comparison needs,
 * the student finder for a report about chosen students, the Excel files of the report, and the school calendar (the only thing it writes).
 */
class ReportStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var setup: ReportSetup? by mutableStateOf(null)
        private set
    var report: ReportData? by mutableStateOf(null)
        private set
    /** A report is being loaded (the one on screen is dimmed meanwhile). */
    var refreshing: Boolean by mutableStateOf(false)
        private set
    /** The report asked for could not be loaded: shown under the controls, with what was loaded before kept on screen. */
    var reportError: String? by mutableStateOf(null)
        private set
    var found: List<ReportPerson> by mutableStateOf(emptyList())
        private set
    var slots: Map<ReportSlotName, ReportSlot> by mutableStateOf(emptyMap())
        private set
    /** The Excel files of the report on screen: the classes, and (a detailed report) the students. */
    var exports: List<ReportExportFile> by mutableStateOf(emptyList())
        private set
    /** The school calendar is being saved or reset. */
    var savingCalendar: Boolean by mutableStateOf(false)
        private set

    fun slot(name: ReportSlotName): ReportSlot = slots[name] ?: ReportSlot()

    suspend fun loadSetup() {
        loading = true
        loadError = null
        try {
            run { api.get<ReportSetup>(PATH, listOf(Query("op", "setup"))) }?.let { setup = it }
        } finally {
            loading = false
        }
    }

    /** One report. A newer request cancels an older one, which must leave what the newer one shows alone. */
    suspend fun loadReport(items: List<Query>) {
        refreshing = true
        loadError = null
        val value = run { api.get<ReportData>(PATH, items) }
        if (!currentCoroutineContext().isActive) return
        refreshing = false
        if (value != null) {
            report = value
            reportError = null
            rebuildExports()
        } else {
            reportError = loadError ?: lang.t("تعذر تحميل التقرير", "The report could not be loaded")
        }
        loadError = null
    }

    /** No period to show a report for (it has not begun, or the dates are wrong): nothing is loaded and nothing stays on screen. */
    fun clearReport() {
        report = null
        reportError = null
        refreshing = false
        exports = emptyList()
    }

    /** Writes the Excel files again (the report changed, or the language did, and the headings are in it). */
    fun rebuildExports() {
        val data = report
        if (data == null) {
            exports = emptyList()
            return
        }
        exports = ReportExport.write(data, lang.language.isArabic)
    }

    /** One more report for a comparison. null items means there is nothing to compare now: the slot is emptied. A newer request cancels an older one. */
    suspend fun loadSlot(name: ReportSlotName, items: List<Query>?) {
        if (items == null) {
            slots = slots - name
            return
        }
        slots = slots + (name to slot(name).copy(loading = true, error = null))
        loadError = null
        val value = run { api.get<ReportData>(PATH, items) }
        if (!currentCoroutineContext().isActive) return
        var next = slot(name).copy(loading = false)
        next = if (value != null) {
            next.copy(data = value, error = null)
        } else {
            next.copy(error = loadError ?: lang.t("تعذر تحميل التقرير", "The report could not be loaded"))
        }
        slots = slots + (name to next)
        loadError = null
    }

    // MARK: School calendar

    /** Saves the school year and its terms. The route answers with the calendar now in force, and the reports use it at once. */
    suspend fun saveCalendar(calendar: ReportCalendar): Boolean =
        changeCalendar(ReportCalendarPayload.serializer(), ReportCalendarPayload("calendar", calendar))

    /** Goes back to the approximate calendar. */
    suspend fun resetCalendar(): Boolean =
        changeCalendar(ReportResetPayload.serializer(), ReportResetPayload("reset-calendar"))

    private suspend fun <B> changeCalendar(serializer: KSerializer<B>, body: B): Boolean {
        savingCalendar = true
        actionError = null
        try {
            val saved = run(asAction = true) { api.post(ReportCalendarSaved.serializer(), PATH, serializer, body) } ?: return false
            val old = setup ?: return false
            setup = ReportSetup(old.today, saved.calendar, saved.custom, saved.stale, old.grades, old.limits)
            return true
        } finally {
            savingCalendar = false
        }
    }

    /** A few active students by name; two letters at least, as the route wants. */
    suspend fun search(text: String) {
        val word = text.trim()
        if (word.length < ReportLogic.searchMin || word.length > ReportLogic.searchMax) {
            found = emptyList()
            return
        }
        delay(300)
        if (!currentCoroutineContext().isActive) return
        val items = listOf(Query("op", "students"), Query("q", word))
        val value = run { api.get<ReportPeople>(PATH, items) }
        if (value != null && currentCoroutineContext().isActive) found = value.students
        loadError = null
    }

    companion object {
        const val PATH = "/api/attendance-report"
    }
}
