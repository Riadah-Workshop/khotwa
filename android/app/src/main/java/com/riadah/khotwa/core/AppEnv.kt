package com.riadah.khotwa.core

import android.content.Context
import androidx.fragment.app.FragmentActivity
import java.io.File

/**
 * The parts every screen shares, made once when the app starts: the server client (with its cookies), the language, the session,
 * push registration and the saved sign-in. Screens reach the language and the session through [LocalLang] and [LocalSession].
 */
class AppEnv private constructor(val context: Context) {
    val api: ApiClient = ApiClient(PersistentCookieJar(context))
    val lang: LanguageStore = LanguageStore(context)
    val push: PushRegistration = PushRegistration(context, api)
    val vault: LoginVault = KeystoreLoginVault(context)
    val session: SessionStore = SessionStore(api, lang, this)

    /** The screen on top (for the fingerprint check and the system pickers); null while the app is in the background. */
    @Volatile var activity: FragmentActivity? = null

    /** Where files to share are written (res/xml/file_paths.xml); emptied at every start so nothing old is left on the phone. */
    val shareDir: File get() = File(context.cacheDir, "shared").apply { mkdirs() }

    companion object {
        @Volatile private var instance: AppEnv? = null

        fun start(context: Context) {
            if (instance == null) {
                val env = AppEnv(context.applicationContext)
                env.shareDir.listFiles()?.forEach { it.deleteRecursively() }
                instance = env
            }
        }

        fun get(): AppEnv = instance ?: error("AppEnv.start was not called")
    }
}
