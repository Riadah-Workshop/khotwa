import Foundation

// MARK: Online top-up (POST/GET /api/fushati/topup, docs/ONLINE-TOPUP.md)
//
// The parent pays on the payment provider's own page, shown in a sheet: this app never sees a card number. The wallet is credited by the server only
// after the provider itself confirms the payment, so the app's job is to open the page and, when it is closed, ask the server what happened.

/// What the server says about paying online: on only once the owner has added the payment provider's key.
struct OnlineTopupConfig: Codable, Equatable {
    let enabled: Bool
    let mode: String?
    let minMinor: Int
    let maxMinor: Int

    /// The provider's test mode: nothing real is charged.
    var isTest: Bool { mode == "test" }
}

struct OnlinePaymentText: Codable, Equatable {
    let ar: String
    let en: String
}

/// One attempt to pay online, as the server tells it. `status`: created (waiting), paid (credited), failed, review (a person must look), refunded.
struct OnlinePayment: Codable, Equatable, Identifiable {
    let id: String
    let status: String
    let amountMinor: Int
    let createdAt: String
    let paidAt: String
    let text: OnlinePaymentText
    let checkoutUrl: String
    /// False when the server could not ask the provider just now: the status is the last one it knows.
    let verified: Bool
}

struct OnlinePaymentList: Codable, Equatable {
    let payments: [OnlinePayment]
}

struct OnlinePaymentOne: Codable, Equatable {
    let payment: OnlinePayment
}

struct TopupStarted: Codable, Equatable {
    let id: String
    let url: String
}

struct TopupBody: Encodable {
    let cafeteriaId: String
    let studentId: String
    let amount: String
}

/// The provider's page while the parent pays.
struct CheckoutPage: Identifiable, Equatable {
    let paymentId: String
    let url: URL
    var id: String { paymentId }
}

enum OnlinePayments {
    /// Only the provider's own https page is ever opened: never another site, never a link with a password in it.
    static func checkoutURL(_ text: String) -> URL? {
        guard let url = URL(string: text), url.scheme == "https", url.user == nil, url.password == nil, let host = url.host?.lowercased() else { return nil }
        return host == "moyasar.com" || host.hasSuffix(".moyasar.com") ? url : nil
    }

    /// «50», «75.5», «٥٠», «50,5» → halalas; anything else (a sign, an exponent, three decimals, a thousand-riyal typo) is nil. No floating point on the way.
    static func minor(from text: String) -> Int? {
        var digits = ""
        for character in text.trimmed {
            if let value = character.wholeNumberValue, !character.isASCII { digits += String(value); continue }
            digits.append(character == "," || character == "\u{066B}" ? "." : character)
        }
        guard digits.range(of: "^[0-9]{1,6}(\\.[0-9]{1,2})?$", options: .regularExpression) != nil else { return nil }
        let parts = digits.split(separator: ".", omittingEmptySubsequences: false)
        guard let whole = Int(parts[0]) else { return nil }
        let fraction = parts.count > 1 ? Int(parts[1].padding(toLength: 2, withPad: "0", startingAt: 0)) ?? 0 : 0
        return whole * 100 + fraction
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "paid": return .green
        case "created", "review": return .amber
        default: return .slate
        }
    }

    static func icon(_ status: String) -> String {
        switch status {
        case "paid": return "checkmark"
        case "failed": return "xmark"
        case "refunded": return "arrow.uturn.backward"
        default: return "clock.fill"
        }
    }

    /// What the parent is told after the provider's page is closed.
    static func outcome(_ payment: OnlinePayment?, _ lang: LanguageStore) -> String {
        switch payment?.status {
        case "paid": return lang.t("تم الدفع وأُضيف المبلغ إلى الرصيد.", "Payment received and added to the balance.")
        case "failed": return lang.t("لم تكتمل عملية الدفع. لم يُضف أي مبلغ إلى الرصيد.", "The payment was not completed. Nothing was added to the balance.")
        case "review": return lang.t("عملية الدفع قيد المراجعة من المقصف قبل إضافة الرصيد.", "The payment is being reviewed by the cafeteria before the credit is added.")
        case "refunded": return lang.t("أُعيد المبلغ إليك ولم يُضف إلى الرصيد.", "The money was returned to you and not added to the balance.")
        default: return lang.t("لم يصلنا تأكيد الدفع بعد. إن كنت قد دفعت فسيُضاف الرصيد تلقائيًا خلال دقائق.", "The payment is not confirmed yet. If you paid, the credit is added automatically within minutes.")
        }
    }
}
