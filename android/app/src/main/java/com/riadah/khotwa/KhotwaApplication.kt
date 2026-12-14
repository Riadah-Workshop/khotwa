package com.riadah.khotwa

import android.app.Application
import com.riadah.khotwa.core.AppEnv
import com.riadah.khotwa.core.KhotwaMessagingService

/** The app process. One [AppEnv] holds the parts every screen shares (the server client, the language, the session). */
class KhotwaApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        AppEnv.start(this)
        KhotwaMessagingService.ensureChannel(this)
    }
}
