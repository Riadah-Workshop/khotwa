package com.riadah.khotwa.core

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

/**
 * The website's cookies, kept between launches in the app's private storage (never backed up: res/xml/data_extraction_rules.xml), the way
 * URLSession's cookie storage keeps them on iOS. Only cookies the server sets are kept; the app adds none.
 */
class PersistentCookieJar(context: Context) : CookieJar {
    private val prefs = context.getSharedPreferences("khotwa.cookies", Context.MODE_PRIVATE)
    private val lock = Any()
    private val cookies: MutableList<Cookie> = load()

    @Serializable
    private data class Stored(
        val name: String,
        val value: String,
        val expiresAt: Long,
        val domain: String,
        val path: String,
        val secure: Boolean,
        val httpOnly: Boolean,
        val hostOnly: Boolean,
        val persistent: Boolean,
    )

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        synchronized(lock) {
            for (cookie in cookies) {
                this.cookies.removeAll { it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path }
                if (cookie.expiresAt > System.currentTimeMillis()) this.cookies.add(cookie)
            }
            persist()
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> = synchronized(lock) {
        val now = System.currentTimeMillis()
        val expired = cookies.removeAll { it.expiresAt <= now }
        if (expired) persist()
        cookies.filter { it.matches(url) }
    }

    fun clear() = synchronized(lock) {
        cookies.clear()
        persist()
    }

    private fun persist() {
        val list = cookies.filter { it.persistent }.map {
            Stored(it.name, it.value, it.expiresAt, it.domain, it.path, it.secure, it.httpOnly, it.hostOnly, it.persistent)
        }
        prefs.edit().putString("cookies", KhotwaJson.encodeToString(ListSerializer(Stored.serializer()), list)).apply()
    }

    private fun load(): MutableList<Cookie> {
        val text = prefs.getString("cookies", null) ?: return mutableListOf()
        val stored = runCatching { KhotwaJson.decodeFromString(ListSerializer(Stored.serializer()), text) }.getOrNull() ?: return mutableListOf()
        val now = System.currentTimeMillis()
        return stored.filter { it.expiresAt > now }.map {
            Cookie.Builder().name(it.name).value(it.value).expiresAt(it.expiresAt).path(it.path).apply {
                if (it.hostOnly) hostOnlyDomain(it.domain) else domain(it.domain)
                if (it.secure) secure()
                if (it.httpOnly) httpOnly()
            }.build()
        }.toMutableList()
    }
}
