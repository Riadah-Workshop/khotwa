package com.riadah.khotwa.features.manager

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.DateText
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.ManagerOverview
import com.riadah.khotwa.core.NamedValue
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.get

enum class ManagerRange(val rawValue: Int) {
    WEEK(7),
    MONTH(30),
    QUARTER(90);

    val id: Int get() = rawValue
}

/** The school overview of the manager's app (GET /api/manager/overview for the chosen period). */
class ManagerStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var overview: ManagerOverview? by mutableStateOf(null)
    var range: ManagerRange by mutableStateOf(ManagerRange.MONTH)

    suspend fun load() {
        loading = true
        loadError = null
        try {
            val to = DateText.today()
            val from = DateText.day(DateText.addingDays(-(range.rawValue - 1).toLong()))
            val query = listOf(Query("from", from), Query("to", to))
            run { api.get<ManagerOverview>("/api/manager/overview", query) }?.let { overview = it }
        } finally {
            loading = false
        }
    }
}

/** Figures worked out from the server's counts (kept apart from the screen so they can be tested). */
object ManagerFigures {
    fun count(list: List<NamedValue>, name: String): Int = list.firstOrNull { it.name == name }?.value ?: 0

    /** Records the school kept in the period (present + late + absent). */
    fun recorded(attendance: List<NamedValue>): Int =
        count(attendance, "present") + count(attendance, "late") + count(attendance, "absent")

    /** Share of records where the student came (present or late), as a whole percentage; null when nothing was recorded. */
    fun attendancePercent(attendance: List<NamedValue>): Int? {
        val total = recorded(attendance)
        if (total <= 0) return null
        val came = count(attendance, "present") + count(attendance, "late")
        return Math.round(came.toDouble() / total.toDouble() * 100).toInt()
    }
}
