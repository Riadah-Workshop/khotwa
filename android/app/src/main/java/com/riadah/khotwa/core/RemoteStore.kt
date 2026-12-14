package com.riadah.khotwa.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * The base of every screen's data holder (RemoteStore.swift): runs one call and turns a failure into text. A 401 ends the session (the
 * gateway shows sign-in). Make one with `remember { SomeStore(env) }` in the role's home; its fields are Compose state.
 */
open class RemoteStore(val api: ApiClient, val lang: LanguageStore, private val session: SessionStore?) {
    constructor(env: AppEnv) : this(env.api, env.lang, env.session)

    /** The first load, or a refresh: drives the spinner. */
    var loading: Boolean by mutableStateOf(false)
    /** A load that failed: the screen shows it with a retry. */
    var loadError: String? by mutableStateOf(null)
    /** A change that failed (a leave request, a mark): the screen shows it in an alert. */
    var actionError: String? by mutableStateOf(null)

    /** Runs `work`; on failure returns null and sets the error text the caller chose (`asAction`: an alert, otherwise the retry box). */
    suspend fun <T> run(asAction: Boolean = false, work: suspend () -> T): T? {
        return try {
            work()
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiError.Unauthorized) {
            session?.sessionEnded()
            null
        } catch (error: ApiError) {
            val text = error.message(lang)
            if (asAction) actionError = text else loadError = text
            null
        } catch (error: Exception) {
            val text = ApiError.Offline.message(lang)
            if (asAction) actionError = text else loadError = text
            null
        }
    }
}
