import Foundation

// Who may sign in to the school's platform, as Student Affairs manages it: the parents' accounts and the absence officers.
// The shapes are the website's own (app/api/parents, app/api/absence-officers).

// MARK: Parents' accounts («حسابات أولياء الأمور»)

/// `GET /api/parents`, and `GET /api/parents?phone=` for one number (then `existingParent` and `lockedUntil` are filled).
struct ParentGrantList: Codable, Equatable {
    let grants: [ParentGrant]
    let schoolName: String
    /// The parents' sign-in page, relative to the site (`/parent-login`).
    let portalUrl: String
    /// The number already has a parent account in another school: adding the children here changes no password.
    let existingParent: Bool
    /// Milliseconds since 1970 when the number's sign-in lock ends; 0 when it is not locked.
    let lockedUntil: Double
}

struct ParentGrant: Codable, Equatable, Identifiable {
    let phone: String
    /// A JSON text of the student ids this number may see in this school.
    let studentIds: String
    /// 1 when the account works in this school, 0 when it is switched off.
    let enabled: Int
    let updatedAt: String

    var id: String { phone }
    var isEnabled: Bool { enabled == 1 }

    /// The linked student ids; an unreadable text is no link at all.
    var linked: [String] {
        guard let data = studentIds.data(using: .utf8), let ids = try? JSONDecoder().decode([String].self, from: data) else { return [] }
        return ids
    }

    enum CodingKeys: String, CodingKey {
        case phone
        case studentIds = "student_ids"
        case enabled
        case updatedAt = "updated_at"
    }
}

/// `op` is `activate` (a new account, or the children linked to an account that already exists), `reset` (a new temporary password), `disable` or `unlock`.
struct ParentAccountAct: Encodable, Equatable {
    let op: String
    let phone: String
    /// Only `activate` reads it.
    let studentIds: [String]?
}

struct ParentAccountDone: Codable, Equatable {
    let ok: Bool?
    /// The number already had an account: the children were linked and nothing about the password changed.
    let linkedExisting: Bool?
    /// Shown once: it is never sent again.
    let temporaryPassword: String?
    let lifted: Bool?
}

// MARK: Absence officers («مسؤولو الغياب»)

struct AbsenceOfficerList: Codable, Equatable {
    let limit: Int
    let officers: [AbsenceOfficer]
    /// The old MAIN data: it cannot have new accounts.
    let legacy: Bool?
}

struct AbsenceOfficer: Codable, Equatable, Identifiable {
    let id: String
    let name: String
    let email: String
    let active: Bool
    let signInLocked: Bool?
    let activated: Bool
    let signedIn: Bool
    let invitation: OfficerInvitation
    let grantedBy: String
    let grantedAt: String
}

struct OfficerInvitation: Codable, Equatable {
    /// `queued`, `sent` or `failed` (empty when none was sent).
    let status: String
    let errorCode: String
    let at: String
}

struct OfficerAdd: Encodable, Equatable {
    let op = "add"
    let fullName: String
    let email: String
}

struct OfficerSetActive: Encodable, Equatable {
    let op = "set-active"
    let id: String
    let active: Bool
}

struct OfficerAct: Encodable, Equatable {
    /// `resend` or `unlock`.
    let op: String
    let id: String
}

struct OfficerRemove: Encodable, Equatable {
    let op = "remove"
    let id: String
    let confirmEmail: String
}

struct OfficerDone: Codable, Equatable {
    let ok: Bool?
    let id: String?
    let invitationStatus: String?
    let invitationErrorCode: String?
    let lifted: Bool?
}

// MARK: Rules the screens share with the website

enum OfficerRules {
    /// The website's limits for the officer's name (lib/absence-officer.ts).
    static let nameMin = 3
    static let nameMax = 150
    static let emailMax = 200

    /// The e-mail the route reads: trimmed and lower case, with an @, a dot after it and no spaces.
    static func normalizedEmail(_ text: String) -> String {
        text.trimmed.lowercased()
    }

    static func validEmail(_ text: String) -> Bool {
        let email = normalizedEmail(text)
        guard email.count <= emailMax, !email.contains(" ") else { return false }
        let parts = email.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, parts[1].contains("."), !parts[1].hasPrefix("."), !parts[1].hasSuffix(".") else { return false }
        return true
    }

    static func validName(_ text: String) -> Bool {
        (nameMin ... nameMax).contains(text.trimmed.count)
    }
}

enum ParentInvitation {
    /// The private message handed to the parent with the temporary password (the website's text, word for word in Arabic).
    static func text(phone: String, password: String, portal: String) -> String {
        "ولي الأمر الكريم، تم تفعيل حسابك في بوابة ولي الأمر — خطوة.\nالرابط: \(portal)\nرقم الجوال: \(phone)\nكلمة المرور المؤقتة: \(password)\nسيُطلب منك تغييرها عند أول دخول. لا تشاركها مع أحد."
    }
}
