package com.riadah.khotwa.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** The two sign-in bodies the server reads (POST /api/app/session, /api/app/session/choose). */
@Serializable
data class SignInBody(val identifier: String, val password: String)

@Serializable
data class ChooseBody(val index: Int)

/** Where the person is in the sign-in gateway. The root view shows a different screen for each. */
sealed class SessionPhase {
    /** Asking the server whether the saved session is still good. */
    object Launching : SessionPhase()
    /** The server could not be reached at launch: show a retry, never a wrong "signed out". */
    data class LaunchFailed(val message: String) : SessionPhase()
    object SignedOut : SessionPhase()
    /** The same details opened several accounts: the person picks one. */
    data class Choosing(val accounts: List<ChoiceAccount>) : SessionPhase()
    data class SignedIn(val account: Account) : SessionPhase()
    /** The account is one the app does not open (the system administrator's console is on the website). */
    data class Unsupported(val role: String) : SessionPhase()
}

/** The sign-in gateway's state (SessionStore.swift). Every change happens on the main thread; Compose redraws from the fields below. */
class SessionStore(
    private val api: ApiClient,
    private val lang: LanguageStore,
    private val env: AppEnv? = null,
) {
    var phase: SessionPhase by mutableStateOf(SessionPhase.Launching)
        private set
    var busy: Boolean by mutableStateOf(false)
        private set
    var errorText: String? by mutableStateOf(null)

    /** A fingerprint (or face) is set up on this phone, and a sign-in is saved behind it. */
    var hasSavedLogin: Boolean by mutableStateOf(false)
        private set
    var biometryKind: BiometryKind by mutableStateOf(BiometryKind.NONE)
        private set

    /**
     * True when the sign-in screen must not open the fingerprint check by itself: the person just signed out on purpose, went back from
     * the account list, or the check was already offered since the app opened. A session that ended while the app was open turns it off again.
     */
    var skipAutomaticBiometrics: Boolean = false
        private set

    /** Null in the unit tests that do not look at push notifications. */
    private var push: PushRegistration? = null
    /** Null in the unit tests that do not look at the saved sign-in. */
    private var vault: LoginVault? = null
    /** What was just typed, held in memory until the account is really open (there may still be an account to choose). */
    private var pendingLogin: SavedLogin? = null
    private var rememberPending = false

    private val background = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** The app turns push notifications on for parents (the unit tests leave them off). */
    fun enablePush(registration: PushRegistration? = env?.push) {
        if (push == null) push = registration
    }

    /** The app offers the fingerprint for the next sign-in (the unit tests that do not look at it leave it off). */
    fun enableSavedLogin(saved: LoginVault? = env?.vault) {
        if (vault == null) vault = saved
        refreshVault()
    }

    private fun refreshVault() {
        biometryKind = vault?.biometryKind ?: BiometryKind.NONE
        hasSavedLogin = biometryKind != BiometryKind.NONE && (vault?.hasSavedLogin ?: false)
    }

    /** The person asked to forget the saved sign-in (or it stopped working). */
    fun forgetSavedLogin() {
        vault?.forget()
        refreshVault()
    }

    /** At launch: does the saved cookie still open an account? The server decides (it re-checks the account every time). */
    suspend fun restore() {
        phase = SessionPhase.Launching
        try {
            apply(api.get<SessionAnswer>("/api/app/me"))
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiError.Unauthorized) {
            phase = SessionPhase.SignedOut
        } catch (error: ApiError) {
            phase = SessionPhase.LaunchFailed(error.message(lang))
        } catch (error: Exception) {
            phase = SessionPhase.SignedOut
        }
    }

    /** `remember` saves the details behind the fingerprint once the account is open; leaving it off forgets what was saved before. */
    suspend fun signIn(identifier: String, password: String, remember: Boolean = false) {
        performSignIn(identifier, password, remember, fromVault = false)
    }

    /** The fingerprint button (and the automatic check when the sign-in screen opens): read the saved details and sign in with them. */
    suspend fun signInWithBiometrics(automatic: Boolean = false) {
        val vault = vault ?: return
        if (!hasSavedLogin || busy) return
        if (automatic) {
            if (skipAutomaticBiometrics) return
            skipAutomaticBiometrics = true
        }
        errorText = null
        try {
            val login = vault.load(lang.t("افتح خطوة بحسابك المحفوظ", "Open Khotwa with your saved account"), lang.t("إلغاء", "Cancel"))
            performSignIn(login.identifier, login.password, remember = true, fromVault = true)
        } catch (error: CancellationException) {
            throw error
        } catch (error: LoginVaultError.Cancelled) {
            return
        } catch (error: LoginVaultError.Missing) {
            // The phone's fingerprints changed (or the item was removed): the saved sign-in is gone, so the password is typed again.
            vault.forget()
            refreshVault()
            errorText = lang.t("تعذر فتح الحساب المحفوظ. اكتب كلمة المرور من جديد.", "The saved account could not be opened. Please type your password again.")
        } catch (error: Exception) {
            errorText = lang.t("تعذر استخدام البصمة الآن. اكتب كلمة المرور.", "The fingerprint could not be used now. Please type your password.")
        }
    }

    private suspend fun performSignIn(identifier: String, password: String, remember: Boolean, fromVault: Boolean) {
        val who = identifier.trim()
        if (who.isEmpty() || password.isEmpty()) {
            errorText = lang.t("اكتب بريدك أو جوالك أو إقامتك وكلمة المرور.", "Enter your email, mobile number or Iqama, and your password.")
            return
        }
        busy = true
        errorText = null
        try {
            val body = api.json.encodeToString(SignInBody.serializer(), SignInBody(who, password))
            val answer = api.send(api.makeRequest("POST", "/api/app/session", body = api.jsonBody(body)))
            if (answer.status == 401) {
                if (fromVault) {
                    // The password was changed since it was saved: the saved copy is useless now.
                    forgetSavedLogin()
                    errorText = lang.t("تغيّرت بيانات الدخول. اكتب كلمة المرور من جديد.", "Your sign-in details changed. Please type your password again.")
                } else {
                    errorText = lang.t("بيانات الدخول غير صحيحة.", "The sign-in details are not correct.")
                }
                return
            }
            if (answer.status == 403) {
                errorText = lang.t("هذا الإصدار من التطبيق لم يعد مدعومًا. حدّث التطبيق.", "This version of the app is no longer supported. Please update the app.")
                return
            }
            val data = api.check(answer)
            pendingLogin = SavedLogin(who, password)
            rememberPending = remember
            apply(api.decode(SessionAnswer.serializer(), data))
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiError) {
            errorText = error.message(lang)
        } catch (error: Exception) {
            errorText = ApiError.Offline.message(lang)
        } finally {
            busy = false
        }
    }

    suspend fun choose(account: ChoiceAccount) {
        busy = true
        errorText = null
        try {
            apply(api.post<SessionAnswer, ChooseBody>("/api/app/session/choose", ChooseBody(account.index)))
        } catch (error: CancellationException) {
            throw error
        } catch (error: ApiError.Unauthorized) {
            // The list expired (twelve hours) or an account in it was switched off.
            discardPendingLogin()
            phase = SessionPhase.SignedOut
            errorText = lang.t("انتهت صلاحية القائمة. سجّل الدخول من جديد.", "The list expired. Please sign in again.")
        } catch (error: ApiError) {
            errorText = error.message(lang)
        } catch (error: Exception) {
            errorText = ApiError.Offline.message(lang)
        } finally {
            busy = false
        }
    }

    /** Back from the account list to the sign-in form. */
    suspend fun cancelChoice() {
        api.endSession()
        pendingLogin = null
        skipAutomaticBiometrics = true
        phase = SessionPhase.SignedOut
        errorText = null
    }

    suspend fun signOut() {
        busy = true
        push?.parentSignedOut()
        api.endSession()
        busy = false
        errorText = null
        skipAutomaticBiometrics = true
        phase = SessionPhase.SignedOut
    }

    /** Any screen calls this when the server answers 401: the session ended while the app was open. */
    fun sessionEnded() {
        if (phase is SessionPhase.SignedIn) {
            api.forgetCookies()
            errorText = lang.t("انتهت الجلسة. سجّل الدخول من جديد.", "Your session ended. Please sign in again.")
            skipAutomaticBiometrics = false
            phase = SessionPhase.SignedOut
        }
    }

    /** The account is open: keep the typed details behind the fingerprint when the person asked, or forget the old copy when they did not. */
    private fun commitPendingLogin() {
        val vault = vault
        val login = pendingLogin
        try {
            if (vault == null || login == null) return
            if (rememberPending && biometryKind != BiometryKind.NONE) {
                // A failure here only means the next sign-in is by password; nothing is shown.
                runCatching { vault.save(login) }
            } else {
                vault.forget()
            }
            refreshVault()
        } finally {
            discardPendingLogin()
        }
    }

    private fun discardPendingLogin() {
        pendingLogin = null
        rememberPending = false
    }

    private fun apply(answer: SessionAnswer) {
        when (answer.status) {
            "ready" -> {
                val account = answer.account
                if (account != null) {
                    if (account.kind == AppRole.MAIN_ADMIN) discardPendingLogin() else commitPendingLogin()
                    phase = if (account.kind == AppRole.MAIN_ADMIN) SessionPhase.Unsupported(account.role) else SessionPhase.SignedIn(account)
                    val push = push
                    if (account.kind == AppRole.PARENT && push != null) background.launch { push.parentSignedIn() }
                } else {
                    phase = SessionPhase.SignedOut
                }
            }
            "choose" -> phase = SessionPhase.Choosing(answer.accounts ?: emptyList())
            "unsupported" -> {
                discardPendingLogin()
                phase = SessionPhase.Unsupported(answer.role ?: "main_admin")
            }
            else -> phase = SessionPhase.SignedOut
        }
    }
}
