import Foundation

// The cafeteria as its own staff see it (administrator, agent, supervisor): GET /api/fushati?op=bootstrap|lookup|balances and the POST operations.
// What a person may do is the server's `permissions` list per cafeteria; the app only shows what it allows.

struct StaffCafe: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let schoolName: String?
    let active: Int?
    /// The short name an administrator gave the cafeteria («مقصف البنين»).
    let alias: String?

    enum CodingKeys: String, CodingKey {
        case id, name, active, alias
        case schoolName = "school_name"
    }

    var isActive: Bool { (active ?? 1) != 0 }

    /// «short name (official name)», or the official name alone.
    var title: String {
        guard let short = alias, !short.isEmpty else { return name }
        return short + " (" + name + ")"
    }
}

struct StaffMenuItem: Codable, Equatable, Identifiable {
    let id: String
    let cafeteriaId: String
    let name: String
    let category: String
    let priceMinor: Int
    let active: Int
    let available: Int
    let barcode: String?
    let stockTracked: Int?
    let stockQty: Int?
    let lowStockThreshold: Int?

    enum CodingKeys: String, CodingKey {
        case id, name, category, active, available, barcode
        case cafeteriaId = "cafeteria_id"
        case priceMinor = "price_minor"
        case stockTracked = "stock_tracked"
        case stockQty = "stock_qty"
        case lowStockThreshold = "low_stock_threshold"
    }

    /// Sold at the till: switched on, in stock for sale and priced. A product proposed by an agent waits for a price and is not sold.
    var sellable: Bool { active != 0 && available != 0 && priceMinor > 0 }
    var waitingForPrice: Bool { priceMinor <= 0 }
    var tracked: Bool { (stockTracked ?? 0) != 0 }

    /// "untracked", "out", "low" or "ok", the same words the website's stock panel uses.
    var stockState: String {
        guard tracked else { return "untracked" }
        let onHand = stockQty ?? 0
        if onHand <= 0 { return "out" }
        return onHand <= (lowStockThreshold ?? 5) ? "low" : "ok"
    }
}

struct StaffTransfer: Codable, Equatable, Identifiable {
    let id: String
    let cafeteriaId: String
    let accountId: String
    let amountMinor: Int
    let bankReference: String?
    let status: String
    let createdAt: String
    let reviewNote: String?
    let studentId: String?

    enum CodingKeys: String, CodingKey {
        case id, status
        case cafeteriaId = "cafeteria_id"
        case accountId = "account_id"
        case amountMinor = "amount_minor"
        case bankReference = "bank_reference"
        case createdAt = "created_at"
        case reviewNote = "review_note"
        case studentId = "student_id"
    }
}

struct StaffPurchase: Codable, Equatable {
    let cafeteriaId: String
    let totalMinor: Int
    let createdAt: String

    enum CodingKeys: String, CodingKey {
        case cafeteriaId = "cafeteria_id"
        case totalMinor = "total_minor"
        case createdAt = "created_at"
    }
}

struct StaffBootstrap: Codable, Equatable {
    let cafeterias: [StaffCafe]
    let menu: [StaffMenuItem]
    let transfers: [StaffTransfer]
    let purchases: [StaffPurchase]
    let role: String
    let mustChangePassword: Bool?
    let permissions: [String: [String]]
    /// Only an administrator is sent the staff of his cafeterias.
    let users: [CafeUser]?
    let assignments: [CafeAssignment]?
}

struct LookupStudent: Codable, Equatable {
    let id: String
    let name: String
    let grade: String?
    let classroom: String?
}

/// What the till learns from a student's card.
struct CardLookup: Codable, Equatable {
    let attendanceStatus: String
    let student: LookupStudent
    let cafeteriaId: String
    let balanceMinor: Int
    let dailyLimitMinor: Int
    let monthlyLimitMinor: Int
    let todaySpentMinor: Int
    let monthSpentMinor: Int
    let allowedItemIds: [String]

    var absentToday: Bool { attendanceStatus == "absent" }
    /// What is left of today's limit (never below zero).
    var leftToday: Int { max(0, dailyLimitMinor - todaySpentMinor) }
}

struct PurchaseLine: Encodable {
    let id: String
    let quantity: Int
}

struct PurchaseData: Encodable {
    let requestId: String
    let token: String
    let cafeteriaId: String
    let items: [PurchaseLine]
}

struct PurchaseDone: Codable, Equatable {
    let ok: Bool?
    let purchaseId: String?
    let totalMinor: Int
    let balanceMinor: Int
    let duplicate: Bool?
}

struct BalanceRow: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let balanceMinor: Int
    let dailyLimitMinor: Int
    let monthlyLimitMinor: Int
    let active: Int
    let studentName: String
    let grade: String
    let classroom: String

    enum CodingKeys: String, CodingKey {
        case id, active, grade, classroom
        case studentId = "student_id"
        case balanceMinor = "balance_minor"
        case dailyLimitMinor = "daily_limit_minor"
        case monthlyLimitMinor = "monthly_limit_minor"
        case studentName = "student_name"
    }
}

struct BalanceList: Codable, Equatable {
    let accounts: [BalanceRow]
}

struct TransferReview: Encodable {
    let id: String
    let status: String
    let note: String
}

struct MenuCreate: Encodable {
    let cafeteriaId: String
    let name: String
    let category: String
    let price: String?
    let barcode: String?
}

struct MenuEdit: Encodable {
    let id: String
    let name: String
    let category: String
    let price: String
    let active: Bool
    let available: Bool
}

struct MenuDelete: Encodable {
    let id: String
}

struct MenuCreated: Codable, Equatable {
    let ok: Bool?
    let id: String?
    let pending: Bool?
}

struct StockAdjust: Encodable {
    let menuId: String
    let delta: Int
    let tracked: Bool
    let threshold: Int
    let reason: String
}

struct StaffPasswordChange: Encodable {
    let oldPassword: String
    let newPassword: String
}

/// One kind of product: the Arabic name is what is stored.
struct FushatiCategoryEntry: Identifiable {
    let ar: String
    let en: String
    var id: String { ar }
}

/// The kinds of product the website offers when adding one (lib/fushati/categories.ts).
enum FushatiCategory {
    static let all: [FushatiCategoryEntry] = [
        FushatiCategoryEntry(ar: "وجبات", en: "Meals"),
        FushatiCategoryEntry(ar: "سندويشات", en: "Sandwiches"),
        FushatiCategoryEntry(ar: "مشروبات", en: "Drinks"),
        FushatiCategoryEntry(ar: "فواكه وخضار", en: "Fruit and vegetables"),
        FushatiCategoryEntry(ar: "وجبات خفيفة", en: "Snacks"),
        FushatiCategoryEntry(ar: "حلويات", en: "Desserts"),
        FushatiCategoryEntry(ar: "ألبان", en: "Dairy"),
        FushatiCategoryEntry(ar: "مستلزمات مدرسية", en: "School supplies"),
        FushatiCategoryEntry(ar: "أخرى", en: "Other"),
    ]

    static func label(_ stored: String, _ lang: LanguageStore) -> String {
        guard !lang.language.isArabic, let match = all.first(where: { $0.ar == stored }) else { return stored }
        return match.en
    }
}
