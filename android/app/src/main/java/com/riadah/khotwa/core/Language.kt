package com.riadah.khotwa.core

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.LayoutDirection
import java.util.Locale

/** Arabic and English, chosen by the person (first launch follows the phone's language). Every screen asks `t(arabic, english)`. */
enum class AppLanguage(val code: String) {
    AR("ar"),
    EN("en");

    val isArabic: Boolean get() = this == AR
    val layoutDirection: LayoutDirection get() = if (this == AR) LayoutDirection.Rtl else LayoutDirection.Ltr

    /** Latin digits in both languages, as on the website. */
    val locale: Locale get() = if (this == AR) Locale.forLanguageTag("ar-u-nu-latn") else Locale.ENGLISH
    val nativeName: String get() = if (this == AR) "العربية" else "English"

    companion object {
        fun fromSystem(): AppLanguage = if (Locale.getDefault().language == "en") EN else AR
        fun fromCode(code: String?): AppLanguage? = entries.firstOrNull { it.code == code }
    }
}

/** The chosen language, kept in the app's preferences (LanguageStore.swift). Reading `language` in a composable redraws it on a change. */
class LanguageStore(context: Context? = null, initial: AppLanguage? = null) {
    private val prefs = context?.getSharedPreferences("khotwa.settings", Context.MODE_PRIVATE)

    var language: AppLanguage by mutableStateOf(
        initial ?: AppLanguage.fromCode(prefs?.getString(KEY, null)) ?: AppLanguage.fromSystem(),
    )
        private set

    fun choose(value: AppLanguage) {
        language = value
        prefs?.edit()?.putString(KEY, value.code)?.apply()
    }

    fun t(arabic: String, english: String): String = if (language == AppLanguage.AR) arabic else english

    /** True in English: the legal pages and the website open in English. */
    val english: Boolean get() = !language.isArabic

    companion object {
        private const val KEY = "khotwa.language"
    }
}

/** The language of the screen being drawn. */
val LocalLang = staticCompositionLocalOf<LanguageStore> { LanguageStore(null, AppLanguage.AR) }

/** The session (who is signed in), for the screens that sign out or end the session. */
val LocalSession = staticCompositionLocalOf<SessionStore> { error("No session") }
