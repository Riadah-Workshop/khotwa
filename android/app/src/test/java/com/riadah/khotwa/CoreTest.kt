package com.riadah.khotwa

import com.riadah.khotwa.core.AppLanguage
import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.Share
import com.riadah.khotwa.features.common.PasswordRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class CoreTest {
    private val en = LanguageStore(null, AppLanguage.EN)

    @Test
    fun passwordRulesMatchTheWebsite() {
        assertNull(PasswordRules.problem("", "", en))
        assertNotNull(PasswordRules.problem("short", "", en))
        assertNotNull(PasswordRules.problem("كلمةمرورطويلةجدا", "", en))
        assertNull(PasswordRules.problem("Abcdefgh123!", "", en))
        assertNotNull(PasswordRules.problem("Abcdefgh123!", "Abcdefgh123?", en))
        assertNull(PasswordRules.problem("Abcdefgh123!", "Abcdefgh123!", en))
    }

    @Test
    fun saudiNumbersBecomeInternational() {
        assertEquals("966501234567", Share.saudiInternational("0501234567"))
        assertEquals("966501234567", Share.saudiInternational("+966 50 123 4567"))
        assertEquals("966501234567", Share.saudiInternational("00966501234567"))
        assertEquals("966501234567", Share.saudiInternational("501234567"))
    }

    @Test
    fun languagePicksTheRightWords() {
        assertEquals("Sign in", en.t("دخول", "Sign in"))
        assertEquals("دخول", LanguageStore(null, AppLanguage.AR).t("دخول", "Sign in"))
    }
}
