package com.riadah.khotwa.features.inbox

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.Done
import com.riadah.khotwa.core.Query
import com.riadah.khotwa.core.RemoteStore
import com.riadah.khotwa.core.get
import com.riadah.khotwa.core.post
import com.riadah.khotwa.features.cafeteria.EmptyData
import com.riadah.khotwa.features.cafeteria.OpBody
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

/** The answer to `GET /api/inbox?count=1`: only the unread number. */
@Serializable
internal data class InboxCount(val unread: Int)

/**
 * The notifications of any signed-in account (parents, managers, Student Affairs, cafeteria staff): the list, the unread count, reading
 * and marking.
 */
class InboxStore(env: AppEnv = AppEnv.get()) : RemoteStore(env) {
    var list: InboxList? by mutableStateOf(null)
    var opened: InboxFull? by mutableStateOf(null)
    var opening: Boolean by mutableStateOf(false)

    val unread: Int get() = list?.unread ?: 0
    val items: List<InboxItem> get() = list?.items ?: emptyList()

    suspend fun load() {
        loading = true
        loadError = null
        try {
            run { api.get<InboxList>("/api/inbox") }?.let { list = it }
        } finally {
            loading = false
        }
    }

    /** Only the unread number: cheap, for the badge. A failure is silent (the badge keeps what it had). */
    suspend fun refreshCount() {
        val count = quietly { api.get<InboxCount>("/api/inbox", query = listOf(Query("count", "1"))) }
        val current = list
        if (count != null && current != null) {
            if (count.unread != current.unread) load()
        } else if (list == null) {
            val again = quietly { api.get<InboxCount>("/api/inbox", query = listOf(Query("count", "1"))) }
            if (again != null) list = InboxList(items = emptyList(), unread = again.unread)
        }
    }

    /** Opens one message in full and marks it read. */
    suspend fun open(item: InboxItem) {
        opening = true
        try {
            val detail = run(asAction = true) {
                api.get<InboxDetail>("/api/inbox", query = listOf(Query("id", item.id)))
            } ?: return
            opened = detail.item
            if (!item.read) markRead(listOf(item.id))
        } finally {
            opening = false
        }
    }

    suspend fun markRead(ids: List<String>) {
        if (ids.isEmpty()) return
        run(asAction = true) { api.post<Done, OpBody<InboxIds>>("/api/inbox", OpBody(op = "read", data = InboxIds(ids))) }
        applyRead(ids)
    }

    suspend fun markAllRead() {
        run(asAction = true) { api.post<Done, OpBody<EmptyData>>("/api/inbox", OpBody(op = "read-all", data = EmptyData())) }
        applyRead(items.map { it.id })
    }

    private fun applyRead(ids: List<String>) {
        val current = list ?: return
        val chosen = ids.toSet()
        val updated = current.items.map { item ->
            if (item.id !in chosen || item.read) item else item.copy(read = true)
        }
        list = InboxList(items = updated, unread = updated.count { !it.read })
    }

    /** `try?` on iOS: the answer, or null on any failure (a cancelled task still stops). */
    private suspend fun <T> quietly(work: suspend () -> T): T? =
        try {
            work()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            null
        }
}
