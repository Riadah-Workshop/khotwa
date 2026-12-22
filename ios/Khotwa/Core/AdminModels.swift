import Foundation

// The system administrator's console, as the website's `/api/admin` serves it (app/api/admin/route.ts). The app offers the schools and their
// accounts; the destructive tools (deleting a school or a record, restoring a backup, cleaning students) and changing the administrator's own
// e-mail or password stay on the website.

struct AdminOverview: Codable, Equatable {
    let schools: [AdminSchool]
    let accounts: [AdminAccount]
    /// Students kept under the old MAIN section (no school owns them).
    let legacyStudents: Int
    let adminEmail: String
}

struct AdminSchool: Codable, Equatable, Identifiable {
    let id: String
    let code: String
    let name: String
    let region: String?
    let city: String?
    /// `kindergarten`, `elementary`, `intermediate`, `secondary` or `general`.
    let stage: String?
    /// 1 when the school works, 0 when it is switched off.
    let active: Int
    let createdAt: String
    let studentCount: Int
    /// Active school accounts of any kind (the website's «deputyCount»).
    let deputyCount: Int

    var isActive: Bool { active == 1 }

    enum CodingKeys: String, CodingKey {
        case id, code, name, region, city, stage, active
        case createdAt = "created_at"
        case studentCount, deputyCount
    }
}

struct AdminAccount: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String
    let email: String
    let fullName: String
    /// `deputy` (Student Affairs Agent), `manager` or `absence_officer`.
    let role: String
    let active: Int
    let createdAt: String
    let activatedAt: String?
    let firstLoginAt: String?
    let invitedAt: String?
    /// `queued`, `sent` or `failed`.
    let invitationStatus: String?
    let invitationErrorCode: String?
    let invitationExpiresAt: String?
    /// The account is locked out of signing in for a while (five wrong passwords).
    let signInLocked: Bool?

    var isActive: Bool { active == 1 }
    var activated: Bool { !(activatedAt ?? "").isEmpty }

    enum CodingKeys: String, CodingKey {
        case id, email, role, active
        case schoolId = "school_id"
        case fullName = "full_name"
        case createdAt = "created_at"
        case activatedAt = "activated_at"
        case firstLoginAt = "first_login_at"
        case invitedAt = "invited_at"
        case invitationStatus = "invitation_status"
        case invitationErrorCode = "invitation_error_code"
        case invitationExpiresAt = "invitation_expires_at"
        case signInLocked
    }
}

/// Every POST of the console is `{op, data}`.
struct AdminCommand<Payload: Encodable>: Encodable {
    let op: String
    let data: Payload
}

struct AdminCreateSchool: Encodable, Equatable {
    let name: String
    let region: String
    let city: String
    let stage: String
}

struct AdminEditSchool: Encodable, Equatable {
    let id: String
    let name: String
    let code: String
    let active: Bool
    let region: String
    let city: String
    let stage: String
}

/// `create-deputy`, `create-manager` or `create-absence-officer`.
struct AdminCreateAccount: Encodable, Equatable {
    let schoolId: String
    let fullName: String
    let email: String
}

struct AdminEditAccount: Encodable, Equatable {
    let id: String
    let schoolId: String
    let fullName: String
    let active: Bool
}

struct AdminAccountId: Encodable, Equatable {
    let id: String
}

/// Lifts the sign-in lock of any account by what its owner types to sign in (an e-mail, a parent's mobile, a cafeteria agent's mobile or ID).
struct AdminUnlockIdentifier: Encodable, Equatable {
    let identifier: String
}

struct AdminDone: Codable, Equatable {
    let ok: Bool?
    let schoolId: String?
    let code: String?
    let invitationStatus: String?
    let invitationErrorCode: String?
    let lifted: Bool?
}

enum AdminLabels {
    static let stages = ["kindergarten", "elementary", "intermediate", "secondary", "general"]

    static func stage(_ id: String?, _ lang: LanguageStore) -> String {
        switch id ?? "general" {
        case "kindergarten": return lang.t("رياض الأطفال", "Kindergarten")
        case "elementary": return lang.t("الابتدائية", "Elementary")
        case "intermediate": return lang.t("المتوسطة", "Intermediate")
        case "secondary": return lang.t("الثانوية", "Secondary / High school")
        default: return lang.t("أخرى / جميع المراحل", "Other / All stages")
        }
    }

    static func role(_ id: String, _ lang: LanguageStore) -> String {
        switch id {
        case "manager": return lang.t("مدير المدرسة", "School manager")
        case "absence_officer": return lang.t("مسؤول الغياب", "Absence officer")
        case "bus_staff": return lang.t("طاقم النقل المدرسي", "School transport staff")
        default: return lang.t("وكيل شؤون الطلاب", "Student Affairs Agent")
        }
    }

    /// The operation that makes an account of each role.
    static func createOp(_ role: String) -> String {
        switch role {
        case "manager": return "create-manager"
        case "absence_officer": return "create-absence-officer"
        default: return "create-deputy"
        }
    }

    /// Where an account stands, as the console says it.
    static func state(_ account: AdminAccount, _ lang: LanguageStore) -> (text: String, tone: Tone) {
        if !account.isActive { return (lang.t("موقوف", "Switched off"), .slate) }
        if account.activated { return ((account.firstLoginAt ?? "").isEmpty ? lang.t("مفعّل ولم يسجّل الدخول", "Activated, not signed in yet") : lang.t("فعّال", "Active"), .green) }
        if account.invitationStatus == "failed" { return (lang.t("تعذر إرسال الدعوة", "Invitation not sent"), .red) }
        return (lang.t("بانتظار تفعيل الحساب", "Waiting to activate"), .amber)
    }
}
