import Foundation

// The cafeteria administrator's side of Fushati: the staff and what each may do, the cafeteria's short name, who is at the cafeteria now,
// the subscription (to read) and the stock desk (receive, return, waste, damage, expiry and count).
// What a person may see or do is decided by the server for each cafeteria; the app only shows what it allows (see CafeStaffStore.administers).

// MARK: Staff

struct CafeUser: Codable, Equatable, Identifiable {
    let id: String
    let email: String?
    let loginIdentifier: String?
    let phone: String?
    let fullName: String
    let role: String
    let active: Int
    let mustChangePassword: Int?
    let activatedAt: String?
    let createdAt: String?

    enum CodingKeys: String, CodingKey {
        case id, email, phone, role, active
        case loginIdentifier = "login_identifier"
        case fullName = "full_name"
        case mustChangePassword = "must_change_password"
        case activatedAt = "activated_at"
        case createdAt = "created_at"
    }

    var isActive: Bool { active != 0 }
    var isAgent: Bool { role == "fushati_agent" }
    /// An agent whose temporary password has not been replaced yet.
    var waitingForFirstSignIn: Bool { (mustChangePassword ?? 0) != 0 }

    /// The number to call: the contact phone if one was set, otherwise the login number when he signs in with a mobile (lib/fushati/identifiers.ts agentContactPhone).
    var callNumber: String {
        if let own = phone, !own.isEmpty { return own }
        guard let login = loginIdentifier, login.hasPrefix("phone:") else { return "" }
        return StaffIdentity.loginNumber(login)
    }
}

struct CafeAssignment: Codable, Equatable {
    let userId: String
    let cafeteriaId: String
    let permissions: [String]

    enum CodingKeys: String, CodingKey {
        case permissions
        case userId = "user_id"
        case cafeteriaId = "cafeteria_id"
    }
}

struct CafePermissionEntry: Identifiable, Equatable {
    let id: String
    let ar: String
    let en: String
}

/// What an agent may be given in a cafeteria (the nine on lib/fushati/permissions.ts that an agent can hold; «presence_view» is never granted to an agent).
enum CafePermissions {
    static let assignable: [CafePermissionEntry] = [
        CafePermissionEntry(id: "pos", ar: "نقطة البيع (مسح الطالب وتسجيل البيع)", en: "Point of sale (scan and sell)"),
        CafePermissionEntry(id: "menu_propose", ar: "اقتراح منتجات جديدة", en: "Propose menu items"),
        CafePermissionEntry(id: "menu_manage", ar: "إدارة المنتجات والأسعار", en: "Manage menu and prices"),
        CafePermissionEntry(id: "inventory_view", ar: "عرض المخزون", en: "View inventory"),
        CafePermissionEntry(id: "inventory_manage", ar: "إدارة المخزون", en: "Manage inventory"),
        CafePermissionEntry(id: "sales_view", ar: "عرض المبيعات", en: "View sales"),
        CafePermissionEntry(id: "balances_view", ar: "عرض أرصدة الطلاب", en: "View student balances"),
        CafePermissionEntry(id: "transfers_review", ar: "مراجعة الحوالات البنكية", en: "Review bank transfers"),
        CafePermissionEntry(id: "reports", ar: "التقارير والتصدير", en: "Reports and export"),
    ]

    /// What a new agent has until someone grants more.
    static let agentDefault = ["pos", "menu_propose"]

    static func label(_ id: String, _ lang: LanguageStore) -> String {
        guard let entry = assignable.first(where: { $0.id == id }) else { return id }
        return lang.language.isArabic ? entry.ar : entry.en
    }

    /// The canonical order of the server, each once; a name the server does not know is dropped.
    static func clean(_ chosen: [String]) -> [String] {
        assignable.map { $0.id }.filter { chosen.contains($0) }
    }
}

/// How the website's staff form reads a mobile number or an ID (lib/fushati/identifiers.ts): the same rules, so the app refuses what the server would.
enum StaffIdentity {
    /// Arabic-Indic digits to Latin ones.
    static func latinDigits(_ typed: String) -> String {
        let arabic = Array("٠١٢٣٤٥٦٧٨٩")
        var out = ""
        for ch in typed {
            if let n = arabic.firstIndex(of: ch) { out.append(String(n)) } else { out.append(ch) }
        }
        return out
    }

    /// Latin digits, with spaces, brackets and hyphens removed.
    static func tidy(_ typed: String) -> String {
        latinDigits(typed.trimmingCharacters(in: .whitespacesAndNewlines)).filter { $0 != " " && $0 != "(" && $0 != ")" && $0 != "-" }
    }

    private static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) != nil
    }

    /// A Saudi mobile (05xxxxxxxx, 9665xxxxxxxx) or a 10-digit national ID / residence number starting with 1 or 2: what an agent signs in with.
    static func isLogin(_ typed: String) -> Bool {
        let raw = tidy(typed)
        let digits = raw.hasPrefix("+") ? String(raw.dropFirst()) : raw
        return matches(digits, "^05[0-9]{8}$") || matches(digits, "^9665[0-9]{8}$") || matches(digits, "^[12][0-9]{9}$")
    }

    /// «+9665XXXXXXXX» for a Saudi mobile in any of the usual forms, or an empty text when it is not one.
    static func contactPhone(_ typed: String) -> String {
        let raw = tidy(typed)
        var digits = raw.hasPrefix("+") ? String(raw.dropFirst()) : raw
        if digits.hasPrefix("00") { digits = String(digits.dropFirst(2)) }
        if matches(digits, "^05[0-9]{8}$") { return "+966" + String(digits.dropFirst()) }
        if matches(digits, "^5[0-9]{8}$") { return "+966" + digits }
        if matches(digits, "^9665[0-9]{8}$") { return "+" + digits }
        return ""
    }

    /// The stored login («phone:+9665…», «iqama:123…») as people read it.
    static func loginNumber(_ stored: String?) -> String {
        guard let stored = stored else { return "" }
        if stored.hasPrefix("phone:") { return String(stored.dropFirst("phone:".count)) }
        if stored.hasPrefix("iqama:") { return String(stored.dropFirst("iqama:".count)) }
        return stored
    }
}

struct AgentCreate: Encodable {
    let fullName: String
    let identifier: String
    let phone: String?
    let role = "fushati_agent"
    let cafeteriaIds: [String]
    let permissions: [String]
}

/// Only the fields that changed are sent: an agent who also works in another cafeteria may have his permissions changed here but not his name or status.
struct AgentEdit: Encodable {
    let id: String
    let fullName: String?
    let phone: String?
    let active: Bool?
    let cafeteriaIds: [String]?
    let permissions: [String]?
}

struct UserIdBody: Encodable {
    let id: String
}

struct AgentCreated: Codable, Equatable {
    let ok: Bool?
    let id: String?
    let loginIdentifier: String?
    let temporaryPassword: String?
}

struct CafeAliasBody: Encodable {
    let id: String
    let alias: String
}

/// A temporary password the server just made. It is shown once, on screen, and is never saved or logged.
struct IssuedPassword: Identifiable, Equatable {
    let id = UUID().uuidString
    let name: String
    let login: String
    let password: String
}

// MARK: Who is at the cafeteria

struct PresenceCafe: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let alias: String?
    let schoolName: String?
    let active: Bool
    let latitude: Double?
    let longitude: Double?
    let radiusM: Double?
    let canManage: Bool?

    /// «short name (official name)», the way the website's list reads.
    var title: String {
        guard let short = alias, !short.isEmpty else { return name }
        return short + " (" + name + ")"
    }
}

struct PresenceVisit: Codable, Equatable, Identifiable {
    let id: String
    let cafeteriaId: String
    let userId: String
    let name: String
    let phone: String?
    let arrivedAt: String
    let leftAt: String?
    let leaveReason: String?
    let state: String
    let durationMin: Double?
    let arriveDistanceM: Double?

    var isInside: Bool { state == "inside" }
    /// A stay nobody ended for too long: shown as not confirmed, never as a long shift.
    var isUnconfirmed: Bool { state == "unconfirmed" }
}

struct PresenceMap: Codable, Equatable {
    let now: String?
    let canSetLocation: Bool?
    let canEmail: Bool?
    let emailAlerts: Bool?
    let cafeterias: [PresenceCafe]
    let visits: [PresenceVisit]
}

struct PresenceCheckoutBody: Encodable {
    let visitId: String
}

struct PresenceEmailBody: Encodable {
    let enabled: Bool
}

struct PresenceChanged: Codable, Equatable {
    let ok: Bool?
    let closed: Bool?
    let emailAlerts: Bool?
}

enum PresenceText {
    /// «45 دقيقة» / «2 h 05 min».
    static func duration(_ minutes: Double?, _ lang: LanguageStore) -> String {
        guard let minutes = minutes, minutes >= 0 else { return lang.t("لم يُسجَّل الخروج", "Departure not recorded") }
        let total = Int(minutes.rounded())
        let hours = total / 60
        let rest = total % 60
        if hours == 0 { return lang.t("\(rest) دقيقة", "\(rest) min") }
        let padded = rest < 10 ? "0" + String(rest) : String(rest)
        return lang.t("\(hours) س \(padded) د", "\(hours) h \(padded) min")
    }
}

// MARK: Subscription (to read)

struct SubscriptionState: Codable, Equatable {
    let state: String
    let paidUntil: String?
    let daysLeft: Int?
    let daysOver: Int?
    let graceLeft: Int?
    let notice: Bool?
    let tone: String?
}

struct SubscriptionPayment: Codable, Equatable, Identifiable {
    let id: String
    let plan: String?
    let quantity: Int?
    let amountMinor: Int?
    let status: String
    let reviewNote: String?
    let periodStart: String?
    let periodEnd: String?
    let createdAt: String?
}

struct SubscriptionInfo: Codable, Equatable {
    let role: String?
    let enabled: Bool
    let today: String?
    let status: SubscriptionState?
    let payments: [SubscriptionPayment]?
}

enum SubscriptionText {
    static func state(_ state: String, _ lang: LanguageStore) -> String {
        switch state {
        case "active": return lang.t("مشترك", "Subscribed")
        case "ending": return lang.t("ينتهي قريبًا", "Ending soon")
        case "grace": return lang.t("انتهى — فترة سماح", "Ended — grace period")
        case "expired": return lang.t("منتهٍ", "Expired")
        case "none": return lang.t("لا يوجد اشتراك", "No subscription yet")
        case "exempt": return lang.t("معفى من الاشتراك", "Exempt")
        default: return lang.t("الاشتراكات غير مفعّلة", "Subscriptions are off")
        }
    }

    static func tone(_ state: String) -> Tone {
        switch state {
        case "active": return .green
        case "ending", "grace", "none": return .amber
        case "expired": return .red
        case "exempt": return .blue
        default: return .slate
        }
    }

    static func payment(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "approved": return lang.t("معتمدة", "Approved")
        case "rejected": return lang.t("مرفوضة", "Rejected")
        default: return lang.t("قيد المراجعة", "In review")
        }
    }

    static func paymentTone(_ status: String) -> Tone {
        switch status {
        case "approved": return .green
        case "rejected": return .red
        default: return .amber
        }
    }
}

// MARK: The stock desk (GET/POST /api/fushati/inventory)

struct StockItem: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let category: String
    let priceMinor: Int
    let active: Bool
    let available: Bool
    let tracked: Bool
    let onHand: Int
    let threshold: Int
    let costMinor: Int?
    let updatedAt: String?
    let sold30d: Int
    let status: String
}

struct StockItems: Codable, Equatable {
    let cafeteriaId: String
    let canManage: Bool
    let items: [StockItem]
}

struct StockMovement: Codable, Equatable, Identifiable {
    let id: String
    let menuId: String
    let item: String
    let delta: Int
    let type: String
    let note: String?
    let unitCostMinor: Int?
    let at: String
    let actor: String?
}

struct StockHistory: Codable, Equatable {
    let cafeteriaId: String
    let days: Int
    let movements: [StockMovement]
}

struct StockMoveBody: Encodable {
    let menuId: String
    let kind: String
    let quantity: Int
    let note: String
    let cost: String?
    let requestId: String
}

struct StockSetupBody: Encodable {
    let menuId: String
    let tracked: Bool
    let threshold: Int
    let cost: String?
}

struct StockMoved: Codable, Equatable {
    let ok: Bool?
    let duplicate: Bool?
    let onHand: Int?
    let delta: Int?
}

struct StockScanProduct: Encodable {
    let name: String
    let category: String
    let price: String?
}

struct StockScanBody: Encodable {
    let cafeteriaId: String
    let barcode: String
    let quantity: Int
    let cost: String?
    let requestId: String
    let product: StockScanProduct?
}

struct StockScanned: Codable, Equatable {
    let ok: Bool?
    let created: Bool?
    let pending: Bool?
    let id: String?
    let name: String?
    let received: Int?
    let onHand: Int?
    let duplicate: Bool?
}

struct BarcodeItem: Codable, Equatable {
    let id: String
    let name: String
    let category: String
    let priceMinor: Int
    let tracked: Bool?
    let onHand: Int?
    let threshold: Int?
    let costMinor: Int?
}

struct BarcodeCan: Codable, Equatable {
    let create: Bool
    let price: Bool
    let stock: Bool
    let viewStock: Bool
}

struct BarcodeInfo: Codable, Equatable {
    let cafeteriaId: String
    let barcode: String
    let found: Bool
    let item: BarcodeItem?
    let can: BarcodeCan
}

struct StockKindEntry: Identifiable, Equatable {
    /// «add» puts the quantity on the shelf, «remove» takes it off, «count» sets the stock to the number counted.
    let id: String
    let effect: String
    let ar: String
    let en: String
    let hintAr: String
    let hintEn: String
    let tone: Tone
}

/// The six things a person can record by hand (app/fushati/stock-ui.ts MOVE_KINDS). A sale is recorded by the till, never here.
enum StockKinds {
    static let all: [StockKindEntry] = [
        StockKindEntry(id: "receipt", effect: "add", ar: "استلام بضاعة", en: "Receive stock", hintAr: "وصلت كمية جديدة من المورّد. يمكن تسجيل سعر تكلفة الوحدة.", hintEn: "A delivery arrived. You can record the unit cost.", tone: .green),
        StockKindEntry(id: "return", effect: "add", ar: "إرجاع إلى المخزون", en: "Return to stock", hintAr: "منتج صالح عاد إلى المخزون.", hintEn: "A good item came back to stock.", tone: .blue),
        StockKindEntry(id: "waste", effect: "remove", ar: "هدر", en: "Waste", hintAr: "كمية أُتلفت أثناء التحضير أو التقديم.", hintEn: "Thrown away while preparing or serving.", tone: .amber),
        StockKindEntry(id: "damage", effect: "remove", ar: "تلف", en: "Damaged", hintAr: "منتج تالف لا يصلح للبيع.", hintEn: "An item that cannot be sold.", tone: .red),
        StockKindEntry(id: "expired", effect: "remove", ar: "منتهي الصلاحية", en: "Expired", hintAr: "منتج انتهت صلاحيته.", hintEn: "An item past its date.", tone: .red),
        StockKindEntry(id: "stocktake", effect: "count", ar: "جرد", en: "Stock count", hintAr: "اكتب الكمية التي عددتها فعلاً؛ يصبح هذا هو المخزون.", hintEn: "Type what you actually counted; that becomes the stock.", tone: .violet),
    ]

    static func entry(_ id: String) -> StockKindEntry? { all.first(where: { $0.id == id }) }

    /// How a stored movement type is shown; a type the app does not know is shown as stored.
    static func movementName(_ type: String, _ lang: LanguageStore) -> String {
        let names: [String: (String, String)] = [
            "opening": ("رصيد افتتاحي", "Opening balance"), "receipt": ("استلام", "Received"), "purchase": ("بيع", "Sale"),
            "correction": ("تصحيح", "Correction"), "return": ("إرجاع", "Returned"), "waste": ("هدر", "Waste"),
            "damage": ("تلف", "Damaged"), "expired": ("منتهي الصلاحية", "Expired"), "stocktake": ("جرد", "Stock count"),
        ]
        guard let known = names[type] else { return type }
        return lang.t(known.0, known.1)
    }

    static func statusName(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "ok": return lang.t("متوفر", "In stock")
        case "low": return lang.t("منخفض", "Low")
        case "out": return lang.t("نفد", "Out of stock")
        default: return lang.t("غير متتبع", "Not tracked")
        }
    }

    static func statusTone(_ status: String) -> Tone {
        switch status {
        case "ok": return .green
        case "low": return .amber
        case "out": return .red
        default: return .slate
        }
    }

    /// What the stock will be after the move; nil when the move cannot be applied (app/fushati/stock-ui.ts afterMove).
    static func after(onHand: Int, kind: String, quantity: Int) -> Int? {
        guard let effect = entry(kind)?.effect, quantity >= 0 else { return nil }
        if effect == "count" { return quantity }
        if quantity < 1 { return nil }
        if effect == "add" { return onHand + quantity }
        return onHand - quantity < 0 ? nil : onHand - quantity
    }

    /// "quantity" when the number is not usable, "insufficient" when more is taken off than is on the shelf, nil when the move is fine (moveProblem).
    static func problem(onHand: Int, kind: String, quantity: Int) -> String? {
        let effect = entry(kind)?.effect
        if quantity < 0 || quantity > 100_000 { return "quantity" }
        if effect != "count" && quantity < 1 { return "quantity" }
        if effect == "remove" && quantity > onHand { return "insufficient" }
        return nil
    }

    /// Items that need action first (out, then low), then the rest, each group by name (sortForAttention).
    static func sortedForAttention(_ items: [StockItem]) -> [StockItem] {
        func rank(_ status: String) -> Int {
            switch status {
            case "out": return 0
            case "low": return 1
            case "ok": return 2
            default: return 3
            }
        }
        return items.sorted { left, right in
            if rank(left.status) != rank(right.status) { return rank(left.status) < rank(right.status) }
            return left.name.localizedCompare(right.name) == .orderedAscending
        }
    }

    /// How many days the stock lasts at the pace of the last 30 days; nil when nothing was sold (daysOfCover).
    static func daysOfCover(_ item: StockItem) -> Int? {
        guard item.tracked, item.sold30d > 0 else { return nil }
        return max(0, Int((Double(item.onHand) / (Double(item.sold30d) / 30)).rounded(.down)))
    }

    /// A cost typed by a person («12.5», «١٢٫٥») as the text the server expects; nil when it is not a usable amount, "" when empty (costInput).
    static func costText(_ typed: String) -> String? {
        let latin = StaffIdentity.latinDigits(typed.trimmingCharacters(in: .whitespacesAndNewlines)).replacingOccurrences(of: "٫", with: ".").replacingOccurrences(of: ",", with: ".")
        if latin.isEmpty { return "" }
        return latin.range(of: "^[0-9]{1,5}(\\.[0-9]{1,2})?$", options: .regularExpression) != nil ? latin : nil
    }
}

/// The counts on the stock desk's tiles and the value of the stock on hand (summarize): only items with a cost price can be valued.
struct StockSummary: Equatable {
    var tracked = 0
    var low = 0
    var out = 0
    var untracked = 0
    var valueMinor = 0
    var withoutCost = 0

    init(_ items: [StockItem]) {
        for item in items {
            if !item.tracked { untracked += 1; continue }
            tracked += 1
            if item.status == "low" { low += 1 }
            if item.status == "out" { out += 1 }
            if let cost = item.costMinor {
                valueMinor += max(0, item.onHand) * cost
            } else if item.onHand > 0 {
                withoutCost += 1
            }
        }
    }
}
