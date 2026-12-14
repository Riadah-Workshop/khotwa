package com.riadah.khotwa.features.gateway

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.core.ChoiceAccount
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.NavStack
import com.riadah.khotwa.ui.RoleStyle
import com.riadah.khotwa.ui.ScreenScaffold
import com.riadah.khotwa.ui.Tone
import com.riadah.khotwa.ui.Type
import com.riadah.khotwa.ui.card
import kotlinx.coroutines.launch

/** The same details opened more than one account (for example a school manager who is also a parent): pick which to open. */
@Composable
fun ChooseAccountScreen(accounts: List<ChoiceAccount>) {
    val session = LocalSession.current
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    BackHandler { scope.launch { session.cancelChoice() } }
    NavStack {
        ScreenScaffold(
            title = lang.t("اختر الحساب", "Choose an account"),
            actions = {
                TextButton(onClick = { scope.launch { session.cancelChoice() } }) { Text(lang.t("رجوع", "Back"), color = Brand.solid) }
            },
            spacing = 12,
        ) {
            Text(
                lang.t("هذه البيانات تفتح أكثر من حساب. اختر الحساب الذي تريد فتحه.", "These details open more than one account. Choose the one to open."),
                style = Type.subheadline,
                color = Brand.secondary,
            )
            for (account in accounts) {
                AccountRow(account, enabled = !session.busy) { scope.launch { session.choose(account) } }
            }
            session.errorText?.let { Text(it, style = Type.subheadline, color = Tone.RED.ink) }
        }
    }
}

@Composable
private fun AccountRow(account: ChoiceAccount, enabled: Boolean, onClick: () -> Unit) {
    val lang = LocalLang.current
    val tone = RoleStyle.tone(account.kind)
    Row(
        Modifier.card().clickable(enabled = enabled, onClick = onClick).alpha(if (enabled) 1f else 0.6f),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(46.dp).clip(RoundedCornerShape(14.dp)).background(tone.soft), contentAlignment = Alignment.Center) {
            Icon(RoleStyle.icon(account.kind), contentDescription = null, tint = tone.ink)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(lang.t(account.label, account.labelEn), style = Type.headline, color = Brand.text)
            if (account.school.isNotEmpty()) Text(account.school, style = Type.subheadline, color = Brand.secondary)
            if (account.name.isNotEmpty()) Text(account.name, style = Type.footnote, color = Brand.secondary)
            if (account.phoneTail.isNotEmpty()) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Text("•••" + account.phoneTail, style = Type.footnote, color = Brand.secondary)
                }
            }
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = Brand.secondary)
    }
}
