package com.riadah.khotwa.features.manager

import androidx.compose.runtime.Composable
import com.riadah.khotwa.core.Account
import com.riadah.khotwa.features.common.LimitedHome

/** Placeholder until this role's screens are ported from ios/Khotwa/Features (replaced in the same pull request). */
@Composable
fun ManagerHome(account: Account) {
    LimitedHome(account, note = "…")
}
