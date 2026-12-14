package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.StaffLeaveDecided
import com.riadah.khotwa.core.StaffLeaveList
import com.riadah.khotwa.core.StaffLeavePending
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

/** The body of an answer to a leave request: the website's route reads these keys at the top level (not inside `data`). */
@Serializable
data class LeaveDecisionBody(val op: String, val id: String, val decision: String, val note: String)

/**
 * Leave requests, the school's side: the list by status (waiting first), and the answer to one (approve or decline, with a note for the parent).
 */
class LeaveReviewStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    companion object {
        val statuses: List<String> = listOf("pending", "approved", "declined", "cancelled", "all")
        /** The website's limit for the note to the parent. */
        const val noteLimit: Int = 300
    }

    var list: StaffLeaveList? by mutableStateOf(null)
        private set
    var filter: String by mutableStateOf("pending")
        private set
    /** How many requests wait for an answer (the number on the menu). */
    var pending: Int by mutableStateOf(0)
        private set
    /** The request being answered right now. */
    var busy: String? by mutableStateOf(null)
        private set
    /** What happened to the last answer, for the green or amber line above the list. */
    var notice: String? by mutableStateOf(null)

    suspend fun select(status: String) {
        if (!statuses.contains(status) || status == filter) return
        filter = status
        list = null
        load()
    }

    suspend fun load() {
        loading = true
        loadError = null
        val wanted = filter
        try {
            val found = run { api.get<StaffLeaveList>("/api/leave", listOf(Query("status", wanted))) }
            if (found == null || wanted != filter) return
            list = found
            pending = found.counts.pending
        } finally {
            loading = false
        }
    }

    /** Only the number, quietly: a failure leaves the old number and shows nothing. */
    suspend fun loadCount() {
        val found = try {
            api.get<StaffLeavePending>("/api/leave", listOf(Query("count", "1")))
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            null
        }
        if (found != null) pending = found.pending
    }

    /** Answers one request. The list is loaded again either way, as the website does, so it shows what the server really holds. */
    suspend fun decide(id: String, decision: String, note: String): Boolean {
        if (busy != null || !(decision == "approved" || decision == "declined")) return false
        busy = id
        notice = null
        try {
            val body = LeaveDecisionBody(op = "decide", id = id, decision = decision, note = note.trim())
            val answer = run(asAction = true) { api.post<StaffLeaveDecided, LeaveDecisionBody>("/api/leave", body) }
            if (answer != null) {
                notice = when {
                    answer.notified == false -> lang.t(
                        "حُفظ القرار، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.",
                        "The answer is saved, but the notification to the parent could not be sent. Contact the parent directly.",
                    )
                    decision == "approved" -> lang.t("تمت الموافقة وأُرسل إشعار لولي الأمر.", "Approved. The parent was notified.")
                    else -> lang.t("تم الرفض وأُرسل إشعار لولي الأمر.", "Declined. The parent was notified.")
                }
            }
            load()
            return answer != null
        } finally {
            busy = null
        }
    }
}
