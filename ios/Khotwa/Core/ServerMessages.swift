import Foundation

/// The website answers a refusal in Arabic (its own words, the same as on the web). When the app is in English it says the same thing in
/// English for the answers it knows; any other answer is shown as the server wrote it. Matching is on the exact Arabic sentence, so a
/// sentence the server changes simply falls back to the server's own text. scripts/test-ios-app.mjs keeps this table in step with the
/// leave requests' own list of sentences (lib/leave-requests.ts).
enum ServerMessages {
    /// Arabic sentence the server sends → the same sentence in English.
    static let table: [String: String] = [
        // The leave request (Istithan) rules.
        "اختر تاريخًا صحيحًا": "Choose a valid date.",
        "لا يمكن طلب استئذان لتاريخ مضى": "A leave request cannot be made for a date that has passed.",
        "لا يمكن طلب استئذان ليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة": "A leave request cannot be made for a day off (Friday, Saturday or an official holiday). Choose a school day.",
        "اختر وقت خروج الابن (مثل 10:30)": "Choose the time your child leaves (for example 10:30).",
        "وقت الاستئذان يجب أن يكون أثناء الدوام المدرسي": "The time of the leave must be during school hours.",
        "وقت الاستئذان لليوم قد مضى. اختر وقتًا لاحقًا أو يومًا آخر": "That time has already passed today. Choose a later time or another day.",
        "يمكن طلب الاستئذان حتى 30 يومًا من اليوم": "Leave can be requested up to 30 days ahead.",
        "اكتب سبب الاستئذان (من 3 إلى 500 حرفًا)": "Write the reason for the leave (3 to 500 characters).",
        "اختر أحد أبنائك": "Choose one of your children.",
        "لديك طلب استئذان قائم لهذا الابن في هذا التاريخ": "You already have an open leave request for this child on this date.",
        "تجاوزت الحد اليومي لطلبات الاستئذان. حاول غدًا أو تواصل مع المدرسة": "You have reached today's limit of leave requests. Try again tomorrow or contact the school.",
        "الطلب غير موجود": "The request was not found.",
        "تم الرد على هذا الطلب مسبقًا": "This request has already been answered.",
        "الملاحظة أطول من 300 حرفًا": "The note is longer than 300 characters.",
        "اختر الموافقة أو الرفض": "Choose approve or decline.",
        "اكتب وقت البداية ووقت النهاية بصيغة الساعة والدقيقة، مثل 08:00": "Write the start and end times as hours and minutes, like 08:00.",
        "يجب أن يكون وقت نهاية الدوام بعد وقت بدايته": "The end of the school day must be after its start.",
        "تعذر حفظ طلب الاستئذان. حاول مرة أخرى.": "The leave request could not be saved. Try again.",
        "تعذر تحميل طلبات الاستئذان": "The leave requests could not be loaded.",
        // Answers every write can give.
        "طلب غير مسموح": "The school's server did not accept this request.",
        "غير مصرح": "This account is not allowed to do this.",
        "يرجى تسجيل الدخول": "Please sign in.",
        "الطلب كبير": "The request is too large.",
        "طلب غير صحيح": "The request is not valid.",
    ]

    /// «طلب غير مسموح (origin_not_allowed)»: the leave request says which check refused it, in brackets after the sentence.
    private static let refusedPrefix = "طلب غير مسموح"

    /// The English for a server sentence, or nil when the app does not know it (the caller then shows the server's own text).
    static func english(for text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let known = table[trimmed] { return known }
        if trimmed.hasPrefix(refusedPrefix + " ("), trimmed.hasSuffix(")") {
            let code = String(trimmed.dropFirst(refusedPrefix.count + 2).dropLast())
            let sentence: String = table[refusedPrefix] ?? ""
            return sentence + " (" + code + ")"
        }
        return nil
    }
}
