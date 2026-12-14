package com.riadah.khotwa.core

import com.riadah.khotwa.BuildConfig

/** Where the app talks to and which version it is (AppConfig.swift). The host is set at build time (KHOTWA_HOST), never by the user. */
object AppConfig {
    val host: String get() = BuildConfig.KHOTWA_HOST.ifBlank { "khotwa-ksa.com" }
    val origin: String get() = "https://$host"

    /** The website's public privacy policy and terms of use (they open without signing in), in the app's language. */
    fun privacyUrl(english: Boolean): String = legalPage("privacy", english)
    fun termsUrl(english: Boolean): String = legalPage("terms", english)

    private fun legalPage(name: String, english: Boolean): String = "$origin/$name" + if (english) "?lang=en" else ""

    /** A page of the website, in the app's language («account», «account/data», «forgot-password»). */
    fun webPage(path: String, english: Boolean): String = "$origin/${path.trimStart('/')}" + if (english) "?lang=en" else ""

    /** «1.0.0»: the server reads it from the X-Khotwa-App header and the user agent (digits and dots only). */
    val version: String get() = BuildConfig.VERSION_NAME.substringBefore('-').ifBlank { "1.0.0" }

    /** The same shape as the iPhone app's, with «android»: lib/login-stamps.ts and lib/request-origin.ts read it. */
    val userAgent: String get() = "KhotwaApp/$version (android)"
    val clientHeader: String get() = "android/$version"
}
