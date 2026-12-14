package com.riadah.khotwa.features.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.OpenInBrowser
import androidx.compose.material.icons.rounded.PanTool
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.AppConfig
import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.AppRole
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.ConfirmDialog
import com.riadah.khotwa.ui.GroupCaption
import com.riadah.khotwa.ui.ListRow
import com.riadah.khotwa.ui.LocalNavigator
import com.riadah.khotwa.ui.RoleStyle
import com.riadah.khotwa.ui.RowDivider
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Segmented
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import com.riadah.khotwa.ui.groupCard
import kotlinx.coroutines.launch

/**
 * «حسابي»: who is signed in, the language, the website, the account's data, sign out. The same screen in every role's home
 * (AccountView.swift). There is no self-service deletion: the school administration creates and switches off accounts.
 *
 * @param changePassword when set, the account can change its password from here (sends old, new; returns the error text or null).
 */
@Composable
fun AccountScreen(
    account: Account,
    note: String? = null,
    changePassword: (suspend (String, String) -> String?)? = null,
) {
    val session = LocalSession.current
    val lang = LocalLang.current
    val context = LocalContext.current
    val navigator = LocalNavigator.current
    val scope = rememberCoroutineScope()
    var confirmSignOut by remember { mutableStateOf(false) }

    ScreenScaffold(title = lang.t("حسابي", "My account"), spacing = 18) {
        Row(Modifier.card(), verticalAlignment = Alignment.CenterVertically) {
            val tone = RoleStyle.tone(account.kind)
            Box(Modifier.size(54.dp).clip(RoundedCornerShape(16.dp)).background(tone.soft), contentAlignment = Alignment.Center) {
                Icon(RoleStyle.icon(account.kind), contentDescription = null, tint = tone.ink, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.width(14.dp))
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(displayName(account, lang), style = Type.headline, color = Brand.text)
                Text(RoleStyle.label(account.kind, lang), style = Type.subheadline, color = Brand.secondary)
                if (account.school.isNotEmpty()) Text(account.school, style = Type.footnote, color = Brand.secondary)
            }
        }

        if (note != null) {
            Row(Modifier.card(), verticalAlignment = Alignment.Top) {
                Icon(Icons.Rounded.Info, contentDescription = null, tint = Tone.BLUE.ink, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
                Text(note, style = Type.subheadline, color = Tone.BLUE.ink)
            }
        }

        if (changePassword != null && navigator != null) {
            Column(Modifier.groupCard()) {
                ListRow(
                    title = lang.t("تغيير كلمة المرور", "Change password"),
                    icon = Icons.Rounded.Key,
                    onClick = { navigator.push { PasswordChangeScreen(changePassword) } },
                )
            }
        }

        Column {
            GroupCaption(lang.t("اللغة", "Language"))
            Segmented(
                options = AppLanguage.entries.map { it to it.nativeName },
                selection = lang.language,
                onSelect = { lang.choose(it) },
            )
        }

        Column(Modifier.groupCard()) {
            ListRow(lang.t("فتح موقع خطوة", "Open the Khotwa website"), icon = Icons.Rounded.OpenInBrowser, onClick = {
                Share.openUrl(context, AppConfig.webPage("", lang.english))
            })
            RowDivider(52.dp)
            ListRow(lang.t("سياسة الخصوصية", "Privacy policy"), icon = Icons.Rounded.PanTool, onClick = {
                Share.openUrl(context, AppConfig.privacyUrl(lang.english))
            })
            RowDivider(52.dp)
            ListRow(lang.t("شروط الاستخدام", "Terms of use"), icon = Icons.Rounded.Description, onClick = {
                Share.openUrl(context, AppConfig.termsUrl(lang.english))
            })
        }

        // The account's own data: the website's pages, opened in the browser, where the person signs in and is brought back.
        if (account.kind != AppRole.MAIN_ADMIN) {
            Column {
                Column(Modifier.groupCard()) {
                    if (account.kind in listOf(AppRole.DEPUTY, AppRole.MANAGER, AppRole.ABSENCE_OFFICER)) {
                        ListRow(lang.t("الاسم والبريد وكلمة المرور", "Name, e-mail and password"), icon = Icons.Rounded.Badge, onClick = {
                            Share.openUrl(context, AppConfig.webPage("account", lang.english))
                        })
                        RowDivider(52.dp)
                    }
                    ListRow(lang.t("تنزيل بياناتي", "Download my data"), icon = Icons.Rounded.Download, onClick = {
                        Share.openUrl(context, AppConfig.webPage("account/data", lang.english))
                    })
                }
                GroupCaption(lang.t("حسابك أنشأته المدرسة وتديره إدارتها.", "Your account was created by the school and is managed by its administration."))
            }
        }

        Column {
            Column(Modifier.groupCard()) {
                ListRow(
                    lang.t("تسجيل الخروج", "Sign out"),
                    icon = Icons.AutoMirrored.Rounded.Logout,
                    titleColor = Tone.RED.ink,
                    onClick = if (session.busy) null else ({ confirmSignOut = true }),
                )
            }
            Text(
                lang.t("إصدار التطبيق ", "App version ") + AppConfig.version,
                style = Type.footnote,
                color = Brand.secondary,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            )
        }
    }

    if (confirmSignOut) {
        ConfirmDialog(
            title = lang.t("تسجيل الخروج من خطوة؟", "Sign out of Khotwa?"),
            confirmLabel = lang.t("تسجيل الخروج", "Sign out"),
            destructive = true,
            onConfirm = { scope.launch { session.signOut() } },
            onDismiss = { confirmSignOut = false },
        )
    }
}

private fun displayName(account: Account, lang: LanguageStore): String {
    if (account.name.isNotEmpty()) return account.name
    if (account.kind == AppRole.PARENT) {
        return lang.t("ولي الأمر", "Parent") + if (account.phoneTail.isEmpty()) "" else "  •••" + account.phoneTail
    }
    return RoleStyle.label(account.kind, lang)
}

/** The home of an account whose tools are not in the app: their account, and where to go (LimitedHome on iOS). */
@Composable
fun LimitedHome(account: Account, note: String) {
    com.riadah.khotwa.ui.NavStack { AccountScreen(account, note = note) }
}
