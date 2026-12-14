package com.riadah.khotwa.core

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.Serializable
import kotlin.coroutines.resume

/** What the app tells the server (POST /api/parent/push). Fields left out are not sent. */
@Serializable
data class PushBody(
    val op: String,
    val token: String,
    val platform: String? = null,
    val environment: String? = null,
    val appVersion: String? = null,
)

@Serializable
data class PushAnswer(val ok: Boolean? = null)

/** The two things the phone itself does, so the rest can be tested without a permission dialog. */
interface PushSystem {
    /** True when the parent allows notifications (asks once; a "no" is respected and never asked again). */
    suspend fun askPermission(): Boolean
    /** This phone's Firebase token, or null when push is not set up in this build (no google-services.json) or Google Play is missing. */
    suspend fun token(): String?
}

class LivePushSystem(private val context: Context) : PushSystem {
    private val prefs = context.getSharedPreferences("khotwa.settings", Context.MODE_PRIVATE)

    override suspend fun askPermission(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return true
        // Asked once: a "no" is respected (Android itself stops showing the question after two refusals).
        if (prefs.getBoolean("push.asked", false)) return false
        val activity = AppEnv.get().activity ?: return false
        prefs.edit().putBoolean("push.asked", true).apply()
        return suspendCancellableCoroutine { continuation ->
            val holder = arrayOfNulls<ActivityResultLauncher<String>>(1)
            val launcher = activity.activityResultRegistry.register("khotwa.push.permission", ActivityResultContracts.RequestPermission()) { granted ->
                holder[0]?.unregister()
                if (continuation.isActive) continuation.resume(granted)
            }
            holder[0] = launcher
            launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
            continuation.invokeOnCancellation { launcher.unregister() }
        }
    }

    override suspend fun token(): String? {
        if (FirebaseApp.getApps(context).isEmpty()) return null
        return suspendCancellableCoroutine { continuation ->
            try {
                FirebaseMessaging.getInstance().token
                    .addOnSuccessListener { if (continuation.isActive) continuation.resume(it) }
                    .addOnFailureListener { if (continuation.isActive) continuation.resume(null) }
            } catch (error: Exception) {
                if (continuation.isActive) continuation.resume(null)
            }
        }
    }
}

/**
 * Push notifications are for parents only (PushRegistration.swift). After a parent signs in the app asks for permission, gets the phone's
 * token from Firebase and gives it to the server; when the parent signs out the token is taken back, so the next person using the phone gets
 * nothing meant for the last one. Nothing here ever blocks or fails sign-in: with no permission, no network or no token the app works as before.
 */
class PushRegistration(context: Context?, private val api: ApiClient, private val system: PushSystem? = context?.let { LivePushSystem(it) }) {
    var token: String? = null
        private set
    private var parentIsSignedIn = false
    private var sentToken: String? = null

    suspend fun parentSignedIn() {
        parentIsSignedIn = true
        val system = system ?: return
        if (!system.askPermission()) return
        token = system.token() ?: return
        sendToken()
    }

    /** Firebase handed out a new token (KhotwaMessagingService.onNewToken). */
    suspend fun tokenArrived(value: String) {
        token = value
        sendToken()
    }

    suspend fun parentSignedOut() {
        parentIsSignedIn = false
        sentToken = null
        val token = token ?: return
        runCatching { api.post<PushAnswer, PushBody>("/api/parent/push", PushBody(op = "unregister", token = token)) }
    }

    private suspend fun sendToken() {
        val token = token ?: return
        if (!parentIsSignedIn || token == sentToken) return
        val body = PushBody(op = "register", token = token, platform = "android", environment = "production", appVersion = AppConfig.version)
        try {
            api.post<PushAnswer, PushBody>("/api/parent/push", body)
            sentToken = token
        } catch (error: Exception) {
            // The next sign-in or launch tries again.
        }
    }
}
