package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.StaffMovement
import com.riadah.khotwa.core.StaffMovementList
import com.riadah.khotwa.core.StaffMovementSaved
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post

/** «القبول والنقل»: the school's requests, and saving one (new or changed). The server checks the revision. */
class MovementsStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var rows: List<StaffMovement>? by mutableStateOf(null)
        private set
    var saving: Boolean by mutableStateOf(false)
        private set
    var notice: String? by mutableStateOf(null)

    suspend fun load() {
        loading = true
        loadError = null
        try {
            run { api.get<StaffMovementList>("/api/student-movements") }?.let { rows = it.rows }
        } finally {
            loading = false
        }
    }

    /**
     * Saves one request. True when the server took it. A conflicting update (someone else saved it first) reloads the list,
     * as the message says, and nothing is lost: the draft stays on screen.
     */
    suspend fun save(draft: MovementDraft): Boolean {
        if (saving) return false
        saving = true
        notice = null
        try {
            val saved = run(asAction = true) { api.post<StaffMovementSaved, StaffMovement>("/api/student-movements", draft.row) }
            if (saved == null) {
                if ((actionError ?: "").startsWith("تغير")) load()
                return false
            }
            rows = listOf(saved.row) + (rows ?: emptyList()).filter { it.id != saved.row.id }
            notice = lang.t("تم حفظ الطلب.", "Request saved.")
            return true
        } finally {
            saving = false
        }
    }
}
