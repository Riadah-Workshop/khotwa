package com.riadah.khotwa.features.staff

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.ApiClient
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.SessionStore
import com.riadah.khotwa.core.StaffTrip
import com.riadah.khotwa.core.StaffTripData
import com.riadah.khotwa.core.StaffTripSaved
import com.riadah.khotwa.core.StaffTripStudent
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post

/** The trips and activities the school asked parents to agree to: the list, a new one, and the answers as they come in. */
class TripStore(api: ApiClient, lang: LanguageStore, session: SessionStore?) : RemoteStore(api, lang, session) {
    constructor(env: AppEnv = AppEnv.get()) : this(env.api, env.lang, env.session)

    var data: StaffTripData? by mutableStateOf(null)
    /** A trip is being saved or an answer recorded: buttons wait. */
    var saving: Boolean by mutableStateOf(false)

    suspend fun load() {
        loading = true
        loadError = null
        try {
            run { api.get<StaffTripData>("/api/school-work") }?.let { data = it }
        } finally {
            loading = false
        }
    }

    /** A quiet reload after a change: no spinner, and a failure keeps what is on screen. */
    suspend fun reload() {
        run(asAction = false) { api.get<StaffTripData>("/api/school-work") }?.let { data = it }
        loadError = null
    }

    fun trip(id: String): StaffTrip? = data?.trips?.firstOrNull { it.id == id }

    fun participants(of: String): List<StaffTripStudent> = TripLogic.participants(data?.participants ?: emptyList(), of)

    /** Saves a trip with its students and returns its id, or null when it failed (`actionError` says why). */
    suspend fun create(draft: TripDraft): String? {
        if (saving) return null
        saving = true
        try {
            val request = TripCreateBody(op = "trip-create", data = draft.payload)
            val answer = run(asAction = true) { api.post<StaffTripSaved, TripCreateBody>("/api/school-work", request) } ?: return null
            reload()
            return answer.id ?: draft.id
        } finally {
            saving = false
        }
    }

    /** Records one parent's answer. The server refuses a row a colleague changed meanwhile (the list is reloaded either way). */
    suspend fun record(row: StaffTripStudent, reply: TripReplyDraft): Boolean {
        if (saving) return false
        saving = true
        try {
            val request = TripResponseBody(op = "trip-response", data = reply.payload(row))
            val answer = run(asAction = true) { api.post<Done, TripResponseBody>("/api/school-work", request) }
            reload()
            return answer != null
        } finally {
            saving = false
        }
    }
}
