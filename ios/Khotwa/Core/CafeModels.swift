import Foundation

// The cafeteria (Fushati) and the inbox, as the routes send them. Money is always whole halalas («Minor»); the screens show riyals.

// MARK: Cafeteria, as a parent sees it (GET /api/fushati?op=bootstrap|menu|history|qr)

struct CafeInfo: Codable, Equatable {
    let id: String
    let name: String
    let bankName: String?
    let iban: String?
    let beneficiary: String?
    let active: Int?

    enum CodingKeys: String, CodingKey {
        case id, name, iban, beneficiary, active
        case bankName = "bank_name"
    }

    var isActive: Bool { (active ?? 1) != 0 }
}

/// One child at one cafeteria: the wallet and the rules.
struct CafeRecord: Codable, Equatable, Identifiable {
    let schoolId: String
    let schoolName: String?
    let studentId: String
    let studentName: String
    let grade: String?
    let cafeteria: CafeInfo
    let balanceMinor: Int
    let dailyLimitMinor: Int
    let monthlyLimitMinor: Int
    let allowedItemIds: [String]
    let active: Int
    let todaySpentMinor: Int
    let monthSpentMinor: Int

    var id: String { cafeteria.id + ":" + studentId }
    var purchasesAllowed: Bool { active != 0 }
}

struct CafeBootstrap: Codable, Equatable {
    let students: [CafeRecord]
    /// Present when the server can take online payments (Core/OnlinePayments.swift).
    var onlineTopup: OnlineTopupConfig? = nil
}

struct MenuItem: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let category: String?
    let priceMinor: Int
    let available: Int?

    enum CodingKeys: String, CodingKey {
        case id, name, category, available
        case priceMinor = "price_minor"
    }
}

struct MenuList: Codable, Equatable {
    let menu: [MenuItem]
}

struct LedgerEntry: Codable, Equatable, Identifiable {
    let entryType: String?
    let description: String
    let amountMinor: Int
    let createdAt: String

    var id: String { createdAt + "|" + description + "|" + String(amountMinor) }

    enum CodingKeys: String, CodingKey {
        case description
        case entryType = "entry_type"
        case amountMinor = "amount_minor"
        case createdAt = "created_at"
    }
}

struct TransferRow: Codable, Equatable, Identifiable {
    let id: String
    let amountMinor: Int
    let status: String
    let bankReference: String?
    let reviewNote: String?
    let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id, status
        case amountMinor = "amount_minor"
        case bankReference = "bank_reference"
        case reviewNote = "review_note"
        case createdAt = "created_at"
    }
}

struct CafeAlert: Codable, Equatable, Identifiable {
    let id: String
    let dayKey: String
    let detail: String?
    let createdAt: String?

    enum CodingKeys: String, CodingKey {
        case id, detail
        case dayKey = "day_key"
        case createdAt = "created_at"
    }
}

struct CafeHistory: Codable, Equatable {
    let ledger: [LedgerEntry]
    let transfers: [TransferRow]
    let alerts: [CafeAlert]
}

/// The permanent card: the text inside the QR code the cashier scans.
struct CardToken: Codable, Equatable {
    let token: String
    let permanent: Bool?
}

/// Every write to /api/fushati and /api/inbox is {op, data}.
struct OpBody<Payload: Encodable>: Encodable {
    let op: String
    let data: Payload
}

struct DailyLimitData: Encodable {
    let cafeteriaId: String
    let studentId: String
    let dailyLimit: String
}

struct CafeSettingsData: Encodable {
    let cafeteriaId: String
    let studentId: String
    let dailyLimit: String
    let monthlyLimit: String
    let allowedItemIds: [String]
    let active: Bool
}

struct CardRotateData: Encodable {
    let cafeteriaId: String
    let studentId: String
}

struct LimitSaved: Codable, Equatable {
    let ok: Bool?
    let dailyLimitMinor: Int?
}

struct TransferSent: Codable, Equatable {
    let ok: Bool?
    let id: String?
    let status: String?
}

struct PasswordChange: Encodable {
    let oldPassword: String
    let newPassword: String
}

struct PasswordChanged: Codable, Equatable {
    let ok: Bool?
    let requiresLogin: Bool?
}

// MARK: Inbox (GET/POST /api/inbox, every signed-in role except the absence officer)

struct InboxItem: Codable, Equatable, Identifiable {
    let id: String
    let kind: String?
    let category: String?
    let priority: String?
    let title: String
    let preview: String?
    let studentName: String?
    let schoolName: String?
    let createdAt: String
    let read: Bool
}

struct InboxList: Codable, Equatable {
    let items: [InboxItem]
    let unread: Int
}

struct InboxFull: Codable, Equatable, Identifiable {
    let id: String
    let kind: String?
    let category: String?
    let priority: String?
    let title: String
    let body: String
    let studentName: String?
    let schoolName: String?
    let createdAt: String
    let read: Bool
    let expiresAt: String?
}

struct InboxDetail: Codable, Equatable {
    let item: InboxFull
    let withdrawn: Bool?
}

struct InboxIds: Encodable {
    let ids: [String]
}

struct EmptyData: Encodable {}

// MARK: Money

enum Money {
    /// 1250 halalas → «12.50 ر.س» / «SAR 12.50». Latin digits in both languages, as on the website.
    static func text(_ minor: Int, _ lang: LanguageStore) -> String {
        let value = amount(minor)
        return lang.language.isArabic ? value + " ر.س" : "SAR " + value
    }

    /// «12.50», and «0.00» for zero: the figure alone.
    static func amount(_ minor: Int) -> String {
        let sign = minor < 0 ? "-" : ""
        let whole = abs(minor) / 100
        let part = abs(minor) % 100
        return sign + String(whole) + "." + (part < 10 ? "0" : "") + String(part)
    }

    /// What the daily-limit and monthly-limit boxes show: «3», «7.5», «12.25» (no trailing zeros).
    static func plain(_ minor: Int) -> String {
        let whole = minor / 100
        let part = minor % 100
        if part == 0 { return String(whole) }
        if part % 10 == 0 { return String(whole) + "." + String(part / 10) }
        return String(whole) + "." + (part < 10 ? "0" : "") + String(part)
    }

    /// «7», «7.5», «7,5» and Arabic-Indic digits all mean a number of riyals; anything else is not (the same rule as the website).
    static func parseRiyals(_ text: String) -> Double? {
        var digits = ""
        for character in text.trimmed {
            if let value = character.wholeNumberValue, !character.isASCII { digits += String(value); continue }
            digits.append(character == "," || character == "\u{066B}" ? "." : character)
        }
        let pattern = "^[0-9]{1,3}(\\.[0-9]{1,2})?$"
        guard digits.range(of: pattern, options: .regularExpression) != nil else { return nil }
        return Double(digits)
    }

    /// The most a parent may set as a daily limit (the server refuses more).
    static let maxDailyRiyals = 100.0
    static let maxMonthlyRiyals = 3000.0
    static let dailyPresets: [Int] = [0, 3, 5, 10, 15, 20, 30]
}
