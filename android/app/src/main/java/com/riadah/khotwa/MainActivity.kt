package com.riadah.khotwa

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.fragment.app.FragmentActivity
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.features.gateway.RootView
import com.riadah.khotwa.ui.KhotwaTheme

/**
 * The one screen of the app (KhotwaApp.swift on iOS). A FragmentActivity because the fingerprint check (BiometricPrompt) needs one.
 * The activity is not rebuilt on rotation, language or dark-mode changes (android:configChanges): Compose redraws instead, so a half-typed
 * form is never lost.
 */
class MainActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        setTheme(R.style.Theme_Khotwa)
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val env = AppEnv.get()
        env.activity = this
        setContent {
            val lang = env.lang
            CompositionLocalProvider(
                LocalLang provides lang,
                LocalSession provides env.session,
                LocalLayoutDirection provides lang.language.layoutDirection,
            ) {
                KhotwaTheme {
                    LaunchedEffect(Unit) {
                        env.session.enablePush()
                        env.session.enableSavedLogin()
                        env.session.restore()
                    }
                    RootView()
                }
            }
        }
    }

    override fun onDestroy() {
        val env = AppEnv.get()
        if (env.activity === this) env.activity = null
        super.onDestroy()
    }
}
