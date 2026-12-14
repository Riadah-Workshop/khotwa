package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.StaffNoticeSent
import com.riadah.khotwa.core.StaffSentList
import com.riadah.khotwa.core.StaffSentNotice
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import kotlinx.serialization.Serializable

/** `POST /api/inbox {op:"send-student", data}`: every write to /api/inbox is {op, data}. */
@Serializable
data class NoticeSendBody(val op: String = "send-student", val data: SendNoticePayload)

/** `POST /api/inbox {op:"withdraw", data:{id}}`. */
@Serializable
data class NoticeWithdrawBody(val op: String = "withdraw", val data: WithdrawPayload)

/** The one notice `GET /api/inbox?id=` answers with (the full text is what the sent list opens). */
@Serializable
data class SentNoticeFull(
    val id: String,
    val kind: String? = null,
    val category: String? = null,
    val priority: String? = null,
    val title: String,
    val body: String,
    val studentName: String? = null,
    val schoolName: String? = null,
    val createdAt: String,
    val read: Boolean,
    val expiresAt: String? = null,
)

@Serializable
data class SentNoticeDetail(val item: SentNoticeFull, val withdrawn: Boolean? = null)

/** «إشعار لأولياء الأمور»: send a notice to the parents of the chosen students, and see what the school sent (read or not, withdraw). */
class NoticeStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var sent: List<StaffSentNotice>? by mutableStateOf(null)
        private set
    /** The answer to the last send: how many went, who has no app account, who was skipped. */
    var result: StaffNoticeSent? by mutableStateOf(null)
        private set
    var sending: Boolean by mutableStateOf(false)
        private set
    /** The notice whose full text is open, and that text. */
    var openedID: String? by mutableStateOf(null)
        private set
    var openedBody: String by mutableStateOf("")
        private set
    /** The notice being withdrawn right now. */
    var withdrawing: String? by mutableStateOf(null)
        private set
    /** The sent list could not be read (shown under the list, the form stays usable). */
    var sentError: String? by mutableStateOf(null)
        private set

    suspend fun loadSent() {
        sentError = null
        loadError = null
        val found = run(asAction = false) { api.get<StaffSentList>("/api/inbox", listOf(Query("sent", "student"))) }
        if (found != null) {
            sent = found.items
        } else if (sent == null) {
            sentError = loadError ?: lang.t("تعذر تحميل الإشعارات المرسلة", "Could not load the sent notices")
        }
    }

    fun clearResult() {
        result = null
    }

    /** Sends one notice to the parents of `studentIDs`. True when the server took it (even if some students were skipped). */
    suspend fun send(studentIDs: List<String>, category: String, priority: String, title: String, body: String): Boolean {
        if (sending || studentIDs.isEmpty() || studentIDs.size > NoticeKinds.studentsMax) return false
        sending = true
        result = null
        try {
            val payload = SendNoticePayload(studentIds = studentIDs, category = category, priority = priority, title = title.trim(), body = body.trim())
            val answer = run(asAction = true) { api.post<StaffNoticeSent, NoticeSendBody>("/api/inbox", NoticeSendBody(data = payload)) }
                ?: return false
            result = answer
            loadSent()
            return answer.sent > 0
        } finally {
            sending = false
        }
    }

    /** Opens or closes the full text of one sent notice. */
    suspend fun toggle(id: String) {
        if (openedID == id) {
            openedID = null
            return
        }
        val detail = run(asAction = true) { api.get<SentNoticeDetail>("/api/inbox", listOf(Query("id", id))) }
        if (detail != null) {
            openedBody = detail.item.body
            openedID = id
        } else {
            openedID = null
        }
    }

    /** Takes one notice back from the parent's inbox. */
    suspend fun withdraw(id: String): Boolean {
        if (withdrawing != null) return false
        withdrawing = id
        try {
            val answer = run(asAction = true) { api.post<Done, NoticeWithdrawBody>("/api/inbox", NoticeWithdrawBody(data = WithdrawPayload(id))) }
            if (answer != null) {
                if (openedID == id) openedID = null
                loadSent()
            }
            return answer != null
        } finally {
            withdrawing = null
        }
    }
}
