import Foundation

/// Activity approvals, the school's side: a trip or activity sent to the parents of its children through the app, who answered and why.
/// Shapes and rules are `lib/activity-offers.ts` and `app/api/activity-offers/route.ts`.
struct ActivityOffer: Codable, Equatable, Identifiable {
    let id: String
    let tripId: String
    let title: String
    let date: String
    let bring: String?
    let priceHalalas: Int
    let paymentNote: String?
    let replyBy: String?
    let status: String
    let sentAt: String?
}

struct ActivityCounts: Codable, Equatable {
    let total: Int
    let pending: Int
    let approved: Int
    let declined: Int
    let price: Int
    let type: Int
    let other: Int
}

struct ActivityAnswer: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    /// «pending», «approved» or «declined».
    let answer: String
    /// «price», «type» or «other» when declined.
    let declineKind: String?
    let declineNote: String?
    let answeredAt: String?
}

/// `GET /api/activity-offers?trip=<id>`: the open offer of one trip, if there is one.
struct ActivityOfferState: Codable, Equatable {
    let today: String
    let offer: ActivityOffer?
    let remindedToday: Bool?
    let counts: ActivityCounts
    let answers: [ActivityAnswer]
}

/// What the school adds to the trip when it sends it to parents.
struct ActivityOfferSend: Encodable {
    let op = "send"
    let tripId: String
    let price: String
    let paymentNote: String
    let bring: String
    let replyBy: String
}

struct ActivityOfferCommand: Encodable {
    let op: String
    let offerId: String
}

/// The answer of send, remind and cancel (each fills what it has).
struct ActivityOfferDone: Codable, Equatable {
    let ok: Bool
    let id: String?
    let sent: Int?
    let noPhone: Int?
    let reminded: Int?
    let notified: Bool?
}

enum ActivityOfferRules {
    static let maxPriceRiyals = 5000
    static let paymentNoteMax = 300
    static let bringMax = 500
    static let declineKinds = ["price", "type", "other"]

    static func declineName(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "price": return lang.t("السعر غير مناسب", "The price does not suit me")
        case "type": return lang.t("نوع النشاط غير مناسب", "The kind of activity does not suit me")
        default: return lang.t("سبب آخر", "Another reason")
        }
    }

    private static let digits: [Character: Character] = {
        var map: [Character: Character] = [:]
        for (index, letter) in "٠١٢٣٤٥٦٧٨٩".enumerated() { map[letter] = Character(String(index)) }
        return map
    }()

    /// The price in halalas (the website's `priceHalalas`): empty is free; up to four digits and two decimals; Arabic digits and «٫» are read.
    /// Nil when it is not a price.
    static func halalas(_ value: String) -> Int? {
        let mapped = String(value.map { digits[$0] ?? $0 }).replacingOccurrences(of: "٫", with: ".").trimmingCharacters(in: .whitespacesAndNewlines)
        if mapped.isEmpty { return 0 }
        guard mapped.range(of: "^[0-9]{1,4}(\\.[0-9]{1,2})?$", options: .regularExpression) != nil, let number = Double(mapped) else { return nil }
        let halalas = Int((number * 100).rounded())
        return halalas >= 0 && halalas <= maxPriceRiyals * 100 ? halalas : nil
    }

    /// «مجاني» or «45 ريال»: the halalas only when there are some.
    static func price(_ halalas: Int, _ lang: LanguageStore) -> String {
        if halalas == 0 { return lang.t("مجاني", "Free") }
        let riyals = halalas % 100 == 0 ? String(halalas / 100) : String(format: "%.2f", Double(halalas) / 100)
        return lang.t(riyals + " ريال", riyals + " SAR")
    }

    /// Why the form cannot be sent, in the user's language (the server's own words for each problem).
    static func problem(price: String, paymentNote: String, bring: String, replyBy: String, today: String, eventDate: String, arabic: Bool) -> String? {
        if halalas(price) == nil { return arabic ? "اكتب السعر بالريال (من 0 إلى \(maxPriceRiyals)) وبحد أقصى خانتين عشريتين" : "Write the price in riyals (0 to \(maxPriceRiyals)) with at most two decimals" }
        if paymentNote.count > paymentNoteMax { return arabic ? "طريقة الدفع أطول من \(paymentNoteMax) حرفًا" : "How to pay is longer than \(paymentNoteMax) characters" }
        if bring.count > bringMax { return arabic ? "قائمة ما يحضره الطالب أطول من \(bringMax) حرفًا" : "What to bring is longer than \(bringMax) characters" }
        if !replyBy.isEmpty && (replyBy < today || replyBy > eventDate) { return arabic ? "اختر يوم الرد من اليوم إلى يوم النشاط" : "Choose a reply day from today to the activity day" }
        return nil
    }

    /// The offer can be sent while the trip is open, still being planned, and its day has not come.
    static func canSend(_ trip: StaffTrip, today: String) -> Bool {
        (trip.status ?? "open") == "open" && (trip.executionStatus ?? "planning") == "planning" && trip.eventDate > today
    }
}
