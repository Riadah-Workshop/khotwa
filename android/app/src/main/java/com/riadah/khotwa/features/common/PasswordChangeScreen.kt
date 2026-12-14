package com.riadah.khotwa.features.common

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.features.gateway.fieldColors
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.NoticeDialog
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/**
 * «تغيير كلمة المرور»: the current password and a new one (PasswordChangeView.swift). The server ends every session of the account when it
 * changes, so the app signs out afterwards and the person signs in again with the new one.
 */
@Composable
fun PasswordChangeScreen(change: suspend (String, String) -> String?) {
    val lang = LocalLang.current
    val session = LocalSession.current
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var fresh by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var finished by remember { mutableStateOf(false) }

    val problem = PasswordRules.problem(fresh, again, lang)
    val canSend = !working && current.isNotEmpty() && fresh.length >= 12 && again == fresh && problem == null

    ScreenScaffold(title = lang.t("تغيير كلمة المرور", "Change password"), spacing = 12) {
        PasswordBox(current, { current = it }, lang.t("كلمة المرور الحالية", "Current password"), ContentType.Password)
        PasswordBox(fresh, { fresh = it }, lang.t("كلمة المرور الجديدة", "New password"), ContentType.NewPassword)
        PasswordBox(again, { again = it }, lang.t("أعد كتابة الجديدة", "New password again"), ContentType.NewPassword)
        Text(PasswordRules.hint(lang), style = Type.footnote, color = Brand.secondary)
        if (problem != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.AMBER.ink, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(problem, style = Type.footnote, color = Tone.AMBER.ink)
            }
        }
        error?.let { Text(it, style = Type.subheadline, color = Tone.RED.ink) }
        PrimaryButton(
            lang.t("حفظ كلمة المرور", "Save password"),
            enabled = canSend,
            loading = working,
            onClick = {
                scope.launch {
                    working = true
                    error = null
                    try {
                        val text = change(current, fresh)
                        if (text != null) {
                            error = text
                        } else {
                            current = ""; fresh = ""; again = ""
                            finished = true
                        }
                    } finally {
                        working = false
                    }
                }
            },
        )
    }

    if (finished) {
        NoticeDialog(
            title = lang.t("تم تغيير كلمة المرور", "Password changed"),
            message = lang.t("سجّل الدخول من جديد بكلمة المرور الجديدة.", "Sign in again with your new password."),
            button = lang.t("تسجيل الدخول", "Sign in"),
            onDismiss = { finished = false; scope.launch { session.signOut() } },
        )
    }
}

/** The website's rule for a new password (lib/password-policy.ts): 12 or more printable English characters. */
object PasswordRules {
    fun hint(lang: LanguageStore): String =
        lang.t("12 حرفًا على الأقل: حروف إنجليزية وأرقام ورموز فقط.", "At least 12 characters: English letters, digits and symbols only.")

    /** What is wrong with the new password, before the server is asked; null when nothing is. */
    fun problem(fresh: String, again: String, lang: LanguageStore): String? {
        if (fresh.isEmpty()) return null
        if (fresh.any { it.code < 0x20 || it.code > 0x7E }) {
            return lang.t("استخدم حروفًا إنجليزية وأرقامًا ورموزًا فقط.", "Use English letters, digits and symbols only.")
        }
        if (fresh.length < 12) return lang.t("كلمة المرور الجديدة أقصر من 12 حرفًا.", "The new password is shorter than 12 characters.")
        if (again.isNotEmpty() && again != fresh) return lang.t("كلمتا المرور غير متطابقتين.", "The two passwords do not match.")
        return null
    }
}

@Composable
fun PasswordBox(value: String, onChange: (String) -> Unit, label: String, type: ContentType) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            label = { Text(label) },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth().semantics { contentType = type },
            shape = RoundedCornerShape(14.dp),
            colors = fieldColors(),
        )
    }
}
