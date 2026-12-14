package com.riadah.khotwa.core

/**
 * The website answers a refusal in Arabic (its own words, the same as on the web). When the app is in English it says the same thing in
 * English for the answers it knows; any other answer is shown as the server wrote it. Matching is on the exact Arabic sentence, so a
 * sentence the server changes simply falls back to the server's own text. The same table as ios/Khotwa/Core/ServerMessages.swift;
 * scripts/test-android-app.mjs keeps the two in step.
 */
object ServerMessages {
    /** Arabic sentence the server sends → the same sentence in English. */
    val table: Map<String, String> = mapOf(
        // The leave request (Istithan) rules.
        "اختر تاريخًا صحيحًا" to "Choose a valid date.",
        "لا يمكن طلب استئذان لتاريخ مضى" to "A leave request cannot be made for a date that has passed.",
        "يمكن طلب الاستئذان حتى 30 يومًا من اليوم" to "Leave can be requested up to 30 days ahead.",
        "اكتب سبب الاستئذان (من 3 إلى 500 حرفًا)" to "Write the reason for the leave (3 to 500 characters).",
        "اختر أحد أبنائك" to "Choose one of your children.",
        "لديك طلب استئذان قائم لهذا الابن في هذا التاريخ" to "You already have an open leave request for this child on this date.",
        "تجاوزت الحد اليومي لطلبات الاستئذان. حاول غدًا أو تواصل مع المدرسة" to "You have reached today's limit of leave requests. Try again tomorrow or contact the school.",
        "الطلب غير موجود" to "The request was not found.",
        "تم الرد على هذا الطلب مسبقًا" to "This request has already been answered.",
        "الملاحظة أطول من 300 حرفًا" to "The note is longer than 300 characters.",
        "اختر الموافقة أو الرفض" to "Choose approve or decline.",
        "تعذر حفظ طلب الاستئذان. حاول مرة أخرى." to "The leave request could not be saved. Try again.",
        "تعذر تحميل طلبات الاستئذان" to "The leave requests could not be loaded.",
        // Answers every write can give.
        "طلب غير مسموح" to "The school's server did not accept this request.",
        "غير مصرح" to "This account is not allowed to do this.",
        "يرجى تسجيل الدخول" to "Please sign in.",
        "الطلب كبير" to "The request is too large.",
        "طلب غير صحيح" to "The request is not valid.",
    )

    /** «طلب غير مسموح (origin_not_allowed)»: the leave request says which check refused it, in brackets after the sentence. */
    private const val REFUSED_PREFIX = "طلب غير مسموح"

    /** The English for a server sentence, or null when the app does not know it (the caller then shows the server's own text). */
    fun english(text: String): String? {
        val trimmed = text.trim()
        table[trimmed]?.let { return it }
        if (trimmed.startsWith("$REFUSED_PREFIX (") && trimmed.endsWith(")")) {
            val code = trimmed.drop(REFUSED_PREFIX.length + 2).dropLast(1)
            return (table[REFUSED_PREFIX] ?: "") + " (" + code + ")"
        }
        return null
    }
}
