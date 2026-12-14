package com.riadah.khotwa.features.gateway

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Face
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.R
import com.riadah.khotwa.core.AppConfig
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.BiometryKind
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import kotlinx.coroutines.launch

/**
 * One box for every account, as on the website: an email, a mobile number or an Iqama, and the password (SignInView.swift). Nothing
 * else is said about the accounts here; the server decides which one opens. With the fingerprint set up, the next sign-in is one touch.
 */
@Composable
fun SignInScreen() {
    val session = LocalSession.current
    val lang = LocalLang.current
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()

    var identifier by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    // Keep the details behind the fingerprint for the next time (on by default; only offered when the phone can check one).
    var remember by rememberSaveable { mutableStateOf(true) }
    val passwordFocus = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        // The saved sign-in opens by itself once (a session that ended, or the app opened again), never right after a sign-out.
        session.signInWithBiometrics(automatic = true)
    }

    fun submit() {
        if (session.busy) return
        focus.clearFocus()
        scope.launch {
            session.signIn(identifier, password, remember = remember && session.biometryKind != BiometryKind.NONE)
        }
    }

    Column(
        Modifier.fillMaxSize().background(Brand.page).verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding(),
    ) {
        Header()
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(lang.t("تسجيل الدخول", "Sign in"), style = Type.title2, color = Brand.text)

            if (session.hasSavedLogin) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    PrimaryButton(
                        biometricButtonText(session.biometryKind, lang),
                        onClick = { focus.clearFocus(); scope.launch { session.signInWithBiometrics() } },
                        enabled = !session.busy,
                        icon = biometricIcon(session.biometryKind),
                    )
                    TextButton(onClick = { session.forgetSavedLogin() }, enabled = !session.busy) {
                        Text(lang.t("استخدام حساب آخر", "Use another account"), style = Type.footnoteBold, color = Brand.solid)
                    }
                }
            }

            FieldLabel(lang.t("البريد الإلكتروني أو رقم الجوال أو الإقامة", "Email, mobile number or Iqama"))
            LtrField {
                OutlinedTextField(
                    value = identifier,
                    onValueChange = { identifier = it },
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                    singleLine = true,
                    textStyle = TextStyle(textAlign = if (lang.language.isArabic) TextAlign.End else TextAlign.Start),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next, autoCorrectEnabled = false),
                    keyboardActions = KeyboardActions(onNext = { passwordFocus.requestFocus() }),
                    shape = RoundedCornerShape(14.dp),
                    colors = fieldColors(),
                )
            }

            FieldLabel(lang.t("كلمة المرور", "Password"))
            LtrField {
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    modifier = Modifier.fillMaxWidth().focusRequester(passwordFocus).semantics { contentType = ContentType.Password },
                    singleLine = true,
                    textStyle = TextStyle(textAlign = if (lang.language.isArabic) TextAlign.End else TextAlign.Start),
                    visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                    keyboardActions = KeyboardActions(onGo = { submit() }),
                    trailingIcon = {
                        IconButton(onClick = { reveal = !reveal }) {
                            Icon(
                                if (reveal) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                contentDescription = lang.t("إظهار كلمة المرور", "Show password"),
                                tint = Brand.secondary,
                            )
                        }
                    },
                    shape = RoundedCornerShape(14.dp),
                    colors = fieldColors(),
                )
            }

            if (session.biometryKind != BiometryKind.NONE) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable { remember = !remember }) {
                    Icon(biometricIcon(session.biometryKind), contentDescription = null, tint = Brand.solid, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(10.dp))
                    Text(biometricToggleText(session.biometryKind, lang), style = Type.subheadline, color = Brand.text, modifier = Modifier.weight(1f))
                    Switch(
                        checked = remember,
                        onCheckedChange = { remember = it },
                        colors = SwitchDefaults.colors(checkedTrackColor = Brand.solid),
                    )
                }
            }

            session.errorText?.let { text ->
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Tone.RED.soft).padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Rounded.Warning, contentDescription = null, tint = Tone.RED.ink, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(text, style = Type.subheadline, color = Tone.RED.ink)
                }
            }

            PrimaryButton(
                lang.t("دخول", "Sign in"),
                onClick = { submit() },
                enabled = !session.busy && identifier.isNotBlank() && password.isNotEmpty(),
                loading = session.busy,
                modifier = Modifier.padding(top = 4.dp),
            )

            TextButton(
                onClick = { Share.openUrl(context, AppConfig.webPage("forgot-password", lang.english)) },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(lang.t("نسيت كلمة المرور؟ افتح الموقع", "Forgot your password? Open the website"), style = Type.footnoteBold, color = Brand.solid)
            }

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                TextButton(onClick = { Share.openUrl(context, AppConfig.privacyUrl(lang.english)) }) {
                    Text(lang.t("سياسة الخصوصية", "Privacy policy"), style = Type.captionBold, color = Brand.solid)
                }
                TextButton(onClick = { Share.openUrl(context, AppConfig.termsUrl(lang.english)) }) {
                    Text(lang.t("شروط الاستخدام", "Terms of use"), style = Type.captionBold, color = Brand.solid)
                }
            }
            Text("v" + AppConfig.version, style = Type.caption2, color = Brand.secondary, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun Header() {
    val lang = LocalLang.current
    var menu by remember { mutableStateOf(false) }
    Box(
        Modifier.fillMaxWidth()
            .clip(RoundedCornerShape(bottomStart = 32.dp, bottomEnd = 32.dp))
            .background(Brand.deep)
            .statusBarsPadding()
            .padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 36.dp),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                Box {
                    Row(
                        Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.16f)).clickable { menu = true }.padding(horizontal = 12.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Rounded.Language, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(lang.language.nativeName, style = Type.footnoteBold, color = Color.White)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        for (option in AppLanguage.entries) {
                            DropdownMenuItem(text = { Text(option.nativeName) }, onClick = { menu = false; lang.choose(option) })
                        }
                    }
                }
            }
            Image(painterResource(R.drawable.logo), contentDescription = null, modifier = Modifier.size(84.dp).clip(RoundedCornerShape(20.dp)))
            Text(lang.t("خطوة", "Khotwa"), style = Type.largeTitle, color = Color.White)
        }
    }
}

@Composable
private fun FieldLabel(text: String) {
    Text(text, style = Type.footnoteBold, color = Brand.text, modifier = Modifier.padding(top = 2.dp))
}

/** Addresses, numbers and passwords are typed left to right in both languages, as on iOS. */
@Composable
private fun LtrField(content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) { content() }
}

@Composable
internal fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = Brand.card,
    unfocusedContainerColor = Brand.card,
    unfocusedBorderColor = Color.Transparent,
    focusedBorderColor = Brand.solid,
)

internal fun biometricIcon(kind: BiometryKind): ImageVector = if (kind == BiometryKind.FACE) Icons.Rounded.Face else Icons.Rounded.Fingerprint

private fun biometricButtonText(kind: BiometryKind, lang: com.riadah.khotwa.core.LanguageStore): String =
    if (kind == BiometryKind.FACE) lang.t("الدخول ببصمة الوجه", "Sign in with face unlock") else lang.t("الدخول بالبصمة", "Sign in with fingerprint")

private fun biometricToggleText(kind: BiometryKind, lang: com.riadah.khotwa.core.LanguageStore): String =
    if (kind == BiometryKind.FACE) lang.t("حفظ الدخول ببصمة الوجه", "Save sign-in with face unlock") else lang.t("حفظ الدخول بالبصمة", "Save sign-in with fingerprint")
