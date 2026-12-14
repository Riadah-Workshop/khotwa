package com.riadah.khotwa.features.gateway

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.OpenInBrowser
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.riadah.khotwa.R
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.core.AppConfig
import com.riadah.khotwa.core.AppRole
import com.riadah.khotwa.core.LocalLang
import com.riadah.khotwa.core.LocalSession
import com.riadah.khotwa.core.SessionPhase
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.features.absence.AbsenceHome
import com.riadah.khotwa.features.cafestaff.CafeStaffHome
import com.riadah.khotwa.features.manager.ManagerHome
import com.riadah.khotwa.features.parent.ParentHome
import com.riadah.khotwa.features.parent.ParentPasswordFirst
import com.riadah.khotwa.features.staff.StaffHome
import com.riadah.khotwa.ui.Brand
import com.riadah.khotwa.ui.EmptyState
import com.riadah.khotwa.ui.PrimaryButton
import com.riadah.khotwa.ui.SoftButton
import kotlinx.coroutines.launch

/** The gateway (RootView.swift). The server tells which kind of account signed in; this opens the matching home (RoleRouter). */
@Composable
fun RootView() {
    val session = LocalSession.current
    val lang = LocalLang.current
    Crossfade(targetState = session.phase, label = "phase") { phase ->
        when (phase) {
            SessionPhase.Launching -> LaunchView()
            is SessionPhase.LaunchFailed -> LaunchFailedView(phase.message)
            SessionPhase.SignedOut -> SignInScreen()
            is SessionPhase.Choosing -> ChooseAccountScreen(phase.accounts)
            // A new language is built again from scratch, as on iOS: the home opens on its first tab, nobody is signed out.
            is SessionPhase.SignedIn -> key(lang.language) { RoleRouter(phase.account) }
            is SessionPhase.Unsupported -> UnsupportedScreen()
        }
    }
}

/** Which home each kind of account opens. One place, so a new role is one new case. */
@Composable
fun RoleRouter(account: Account) {
    when (account.kind) {
        // A parent on the school's temporary password chooses a new one first; the server refuses everything else until then.
        AppRole.PARENT -> if (account.mustChangePassword == true) ParentPasswordFirst(account) else ParentHome(account)
        AppRole.MANAGER -> ManagerHome(account)
        AppRole.ABSENCE_OFFICER -> AbsenceHome(account)
        AppRole.DEPUTY -> StaffHome(account)
        AppRole.FUSHATI_ADMIN, AppRole.FUSHATI_AGENT -> CafeStaffHome(account)
        AppRole.MAIN_ADMIN, AppRole.UNKNOWN -> UnsupportedScreen()
    }
}

@Composable
fun LaunchView() {
    Box(Modifier.fillMaxSize().background(Brand.deep), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(18.dp)) {
            Image(
                painterResource(R.drawable.logo),
                contentDescription = null,
                modifier = Modifier.size(96.dp).clip(RoundedCornerShape(22.dp)),
            )
            CircularProgressIndicator(color = Color.White)
        }
    }
}

@Composable
fun LaunchFailedView(message: String) {
    val session = LocalSession.current
    val lang = LocalLang.current
    val scope = rememberCoroutineScope()
    Column(
        Modifier.fillMaxSize().background(Brand.page).systemBarsPadding().padding(horizontal = 40.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        EmptyState(icon = Icons.Rounded.WifiOff, title = message)
        PrimaryButton(lang.t("إعادة المحاولة", "Try again"), onClick = { scope.launch { session.restore() } })
    }
}

/** The account is one the app does not open (the system administrator's). */
@Composable
fun UnsupportedScreen() {
    val session = LocalSession.current
    val lang = LocalLang.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    Column(
        Modifier.fillMaxSize().background(Brand.page).systemBarsPadding().padding(horizontal = 40.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        EmptyState(
            icon = Icons.Rounded.Computer,
            title = lang.t("لوحة مدير النظام على الموقع", "The administrator console is on the website"),
            message = lang.t(
                "لأمان النظام، لا يفتح التطبيق حساب مدير النظام. استخدم موقع خطوة من الحاسب.",
                "For safety the app does not open the system administrator's account. Use the Khotwa website on a computer.",
            ),
        )
        SoftButton(lang.t("فتح الموقع", "Open the website"), onClick = { Share.openUrl(context, AppConfig.origin) }, icon = Icons.Rounded.OpenInBrowser)
        Spacer(Modifier.size(4.dp))
        PrimaryButton(lang.t("رجوع", "Back"), onClick = { scope.launch { session.signOut() } })
    }
}
