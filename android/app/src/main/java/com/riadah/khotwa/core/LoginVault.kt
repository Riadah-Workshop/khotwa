package com.riadah.khotwa.core

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.Serializable
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.spec.MGF1ParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** The details typed on the sign-in screen (the email, mobile number or Iqama, and the password) kept for the next sign-in. */
@Serializable
data class SavedLogin(val identifier: String, val password: String)

/** What the phone uses to check the person: a fingerprint, a face, or nothing set up. */
enum class BiometryKind { FINGERPRINT, FACE, NONE }

sealed class LoginVaultError : Exception() {
    /** The phone cannot check a fingerprint or a face (none set up, or not allowed). */
    class Unavailable : LoginVaultError()
    /** The person closed the check, or it did not recognise them. */
    class Cancelled : LoginVaultError()
    /** Nothing is saved (or the phone's fingerprints changed, which makes the saved copy unreadable). */
    class Missing : LoginVaultError()
    class Failed(val reason: String) : LoginVaultError()
}

/** The saved sign-in. Reading it asks the phone to check the person first; the app never sees the details without that check. */
interface LoginVault {
    val biometryKind: BiometryKind
    val hasSavedLogin: Boolean
    fun save(login: SavedLogin)
    suspend fun load(reason: String, cancel: String): SavedLogin
    fun forget()
}

/**
 * The real vault (KeychainLoginVault on iOS). The details are encrypted with a random AES key, and that key is wrapped with an RSA key pair
 * kept in the phone's secure hardware (Android Keystore). Saving needs only the public half, so no check is asked when saving; reading
 * needs the private half, which opens only after a strong fingerprint or face check, only on this phone (keys never leave the hardware,
 * and the app's data is excluded from backups), and only while a screen lock is set. Enrolling a new fingerprint invalidates the key, so
 * the person signs in with the password again, the same as a change of faces on an iPhone.
 */
class KeystoreLoginVault(private val context: Context) : LoginVault {
    private val prefs = context.getSharedPreferences("khotwa.saved-login", Context.MODE_PRIVATE)

    override val biometryKind: BiometryKind
        get() {
            val manager = BiometricManager.from(context)
            if (manager.canAuthenticate(BIOMETRIC_STRONG) != BiometricManager.BIOMETRIC_SUCCESS) return BiometryKind.NONE
            val pm = context.packageManager
            return if (!pm.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT) && Build.VERSION.SDK_INT >= 29 &&
                pm.hasSystemFeature(PackageManager.FEATURE_FACE)
            ) BiometryKind.FACE else BiometryKind.FINGERPRINT
        }

    override val hasSavedLogin: Boolean
        get() = prefs.contains(DATA) && keyStore().containsAlias(ALIAS)

    override fun save(login: SavedLogin) {
        if (biometryKind == BiometryKind.NONE) throw LoginVaultError.Unavailable()
        forget()
        val publicKey = createKeyPair().public
        // The payload: AES-GCM with a fresh key; the AES key itself travels wrapped with RSA-OAEP.
        val aesKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        val aes = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, aesKey) }
        val sealed = aes.doFinal(KhotwaJson.encodeToString(SavedLogin.serializer(), login).toByteArray(Charsets.UTF_8))
        val rsa = Cipher.getInstance(RSA_MODE).apply { init(Cipher.ENCRYPT_MODE, publicKey, OAEP) }
        val wrapped = rsa.doFinal(aesKey.encoded)
        prefs.edit()
            .putString(DATA, encode(sealed))
            .putString(IV, encode(aes.iv))
            .putString(KEY, encode(wrapped))
            .apply()
    }

    override suspend fun load(reason: String, cancel: String): SavedLogin {
        val data = prefs.getString(DATA, null) ?: throw LoginVaultError.Missing()
        val iv = prefs.getString(IV, null) ?: throw LoginVaultError.Missing()
        val wrapped = prefs.getString(KEY, null) ?: throw LoginVaultError.Missing()
        val privateKey = keyStore().getKey(ALIAS, null) as? PrivateKey ?: throw LoginVaultError.Missing()
        val rsa = try {
            Cipher.getInstance(RSA_MODE).apply { init(Cipher.DECRYPT_MODE, privateKey, OAEP) }
        } catch (error: KeyPermanentlyInvalidatedException) {
            forget()
            throw LoginVaultError.Missing()
        } catch (error: Exception) {
            throw LoginVaultError.Failed(error.javaClass.simpleName)
        }
        val unlocked = authenticate(rsa, reason, cancel)
        return try {
            val aesKey = javax.crypto.spec.SecretKeySpec(unlocked.doFinal(decode(wrapped)), "AES")
            val aes = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, aesKey, GCMParameterSpec(128, decode(iv))) }
            KhotwaJson.decodeFromString(SavedLogin.serializer(), aes.doFinal(decode(data)).toString(Charsets.UTF_8))
        } catch (error: Exception) {
            throw LoginVaultError.Missing()
        }
    }

    override fun forget() {
        prefs.edit().clear().apply()
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    /** Shows the system's fingerprint sheet and hands back the cipher it unlocked. */
    private suspend fun authenticate(cipher: Cipher, reason: String, cancel: String): Cipher {
        val activity = AppEnv.get().activity ?: throw LoginVaultError.Cancelled()
        return suspendCancellableCoroutine { continuation ->
            val prompt = BiometricPrompt(
                activity,
                ContextCompat.getMainExecutor(activity),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        val unlocked = result.cryptoObject?.cipher
                        if (unlocked != null) continuation.resume(unlocked) else continuation.resumeWithException(LoginVaultError.Missing())
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        if (!continuation.isActive) return
                        val error = when (errorCode) {
                            BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_CANCELED,
                            BiometricPrompt.ERROR_LOCKOUT, BiometricPrompt.ERROR_LOCKOUT_PERMANENT, BiometricPrompt.ERROR_TIMEOUT,
                            -> LoginVaultError.Cancelled()
                            BiometricPrompt.ERROR_NO_BIOMETRICS, BiometricPrompt.ERROR_HW_NOT_PRESENT, BiometricPrompt.ERROR_HW_UNAVAILABLE,
                            -> LoginVaultError.Unavailable()
                            else -> LoginVaultError.Failed(errString.toString())
                        }
                        continuation.resumeWithException(error)
                    }
                },
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(reason)
                .setNegativeButtonText(cancel)
                .setAllowedAuthenticators(BIOMETRIC_STRONG)
                .setConfirmationRequired(false)
                .build()
            prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
            continuation.invokeOnCancellation { runCatching { prompt.cancelAuthentication() } }
        }
    }

    private fun createKeyPair(): java.security.KeyPair {
        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(2048)
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true)
            .apply {
                if (Build.VERSION.SDK_INT >= 30) setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            }
            .build()
        generator.initialize(spec)
        return generator.generateKeyPair()
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    private fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun decode(text: String): ByteArray = Base64.decode(text, Base64.NO_WRAP)

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "com.riadah.khotwa.saved-login"
        const val DATA = "data"
        const val IV = "iv"
        const val KEY = "key"
        const val RSA_MODE = "RSA/ECB/OAEPWithSHA-256AndMGF1Padding"
        // Android's secure hardware supports only SHA-1 for the mask function of OAEP; both sides must name it the same way.
        val OAEP = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)
    }
}
