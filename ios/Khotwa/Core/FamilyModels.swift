import Foundation

// What the parent's app reads and sends for four things the school's website also offers (docs/ABSENCE-NOTICES.md, ACTIVITY-APPROVALS.md,
// FAMILY-INFO.md, COMPLAINTS.md): telling the school a child will be away, answering a trip or activity, emergency contacts and notes, and
// complaints. Every shape is the one the website's own routes send (app/api/parent/absence, activities, child-info, complaints).

// MARK: Absence excuses («تقديم عذر غياب»)

struct AbsenceNoticeList: Codable, Equatable {
    let today: String?
    /// The earliest day an absence can still be excused (five school days back from today).
    let earliestDay: String?
    /// The last day a notice may reach (the 30th school day from today).
    let lastDay: String?
    let notices: [AbsenceNotice]
}

struct AbsenceNotice: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String
    let studentId: String
    let studentName: String
    let from: String
    let to: String
    let kind: String
    let note: String
    /// The report that went with the request, if any.
    let file: AbsenceFile?
    /// `active` or `cancelled`.
    let status: String
    /// `under_review` from the moment it is saved until Student Affairs has read it, then `reviewed`; `cancelled` when it was taken back.
    let review: String?
    /// Student Affairs has opened it.
    let seen: Bool
    let can: AbsenceAbilities

    /// Where the request stands, whatever an older server sent.
    var reviewState: String { review ?? (status == "cancelled" ? "cancelled" : (seen ? "reviewed" : "under_review")) }
}

struct AbsenceFile: Codable, Equatable {
    let name: String
    let mime: String
    let size: Int
}

struct AbsenceAbilities: Codable, Equatable {
    let change: Bool
    let cancel: Bool
}

struct AbsenceCreate: Encodable {
    let op = "create"
    let schoolId: String
    let studentId: String
    let from: String
    let to: String
    let kind: String
    let note: String
}

struct AbsenceCancel: Encodable {
    let op = "cancel"
    let id: String
}

/// The kinds of absence the school's list has, in its order.
enum AbsenceKinds {
    static let all = ["hospital", "sick", "travel", "family", "other"]

    static func label(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "hospital": return lang.t("موعد في المستشفى أو العيادة", "Hospital or clinic appointment")
        case "sick": return lang.t("إجازة مرضية", "Sick leave")
        case "travel": return lang.t("سفر", "Travel")
        case "family": return lang.t("ظرف عائلي", "Family matter")
        default: return lang.t("سبب آخر", "Another reason")
        }
    }
}

// MARK: Trips and activities («الرحلات والأنشطة»)

struct ActivityList: Codable, Equatable {
    let today: String?
    let waiting: Int?
    let items: [ActivityItem]
}

struct ActivityItem: Codable, Equatable, Identifiable {
    let answerId: String
    let schoolId: String
    let studentId: String
    let studentName: String
    let offer: ActivityOffer
    /// `pending`, `approved` or `declined`.
    let answer: String
    let declineKind: String
    let declineNote: String
    /// `open` while the parent can still answer or change his answer.
    let window: String

    var id: String { answerId }
    var isOpen: Bool { window == "open" }
}

struct ActivityOffer: Codable, Equatable {
    let id: String
    let title: String
    let destination: String
    let date: String
    let meetingTime: String
    let departureTime: String
    let returnTime: String
    let supervisor: String
    let details: String
    let bring: String
    let priceHalalas: Int
    let paymentNote: String
    let replyBy: String
    let status: String

    /// «45 ريال» / «Free», the same wording as the website.
    func price(_ lang: LanguageStore) -> String {
        if priceHalalas <= 0 { return lang.t("مجاني", "Free") }
        let riyals = priceHalalas % 100 == 0 ? String(priceHalalas / 100) : String(format: "%.2f", Double(priceHalalas) / 100)
        return lang.t("\(riyals) ريال", "\(riyals) SAR")
    }
}

struct ActivityAnswer: Encodable {
    let op = "answer"
    let answerId: String
    /// `approved` or `declined`.
    let answer: String
    /// `price`, `type` or `other` when declining; empty when approving.
    let declineKind: String
    let note: String
}

enum DeclineKinds {
    static let all = ["price", "type", "other"]

    static func label(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "price": return lang.t("السعر غير مناسب", "The price does not suit me")
        case "type": return lang.t("نوع النشاط غير مناسب", "The kind of activity does not suit me")
        default: return lang.t("سبب آخر", "Another reason")
        }
    }
}

// MARK: Emergency contacts and notes («الطوارئ والملاحظات»)

struct FamilyInfo: Codable, Equatable {
    let contacts: [FamilyContact]
    let notes: [FamilyNote]
}

struct FamilyContact: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String
    let studentId: String
    let name: String
    let relation: String
    let relationText: String
    let phone: String
}

struct FamilyNote: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String
    let studentId: String
    let category: String
    let text: String
    /// The parent let the cafeteria's agent see this note.
    let share: Bool
    /// Student Affairs has opened it.
    let seen: Bool
}

struct FamilyChildRef: Encodable {
    let schoolId: String
    let studentId: String
}

struct ContactAdd: Encodable {
    let op = "contact_add"
    let children: [FamilyChildRef]
    let name: String
    let relation: String
    let relationText: String
    let phone: String
}

struct NoteAdd: Encodable {
    let op = "note_add"
    let children: [FamilyChildRef]
    let category: String
    let text: String
    let share: Bool
}

/// `contact_remove` or `note_remove`.
struct FamilyRemove: Encodable {
    let op: String
    let id: String
}

enum FamilyKinds {
    static let relations = ["father", "mother", "brother", "sister", "grandfather", "grandmother", "uncle", "aunt", "driver", "other"]
    static let categories = ["health", "allergy", "diet", "mental", "learning", "social", "family", "other"]
    /// What a food counter needs to know about: the «share with the cafeteria» tick starts on for these.
    static let food = ["allergy", "diet"]

    static func relation(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "father": return lang.t("الأب", "Father")
        case "mother": return lang.t("الأم", "Mother")
        case "brother": return lang.t("الأخ", "Brother")
        case "sister": return lang.t("الأخت", "Sister")
        case "grandfather": return lang.t("الجد", "Grandfather")
        case "grandmother": return lang.t("الجدة", "Grandmother")
        case "uncle": return lang.t("العم أو الخال", "Uncle")
        case "aunt": return lang.t("العمة أو الخالة", "Aunt")
        case "driver": return lang.t("السائق", "Driver")
        default: return lang.t("قريب آخر", "Another relative")
        }
    }

    static func category(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "health": return lang.t("حالة صحية", "Health condition")
        case "allergy": return lang.t("حساسية", "Allergy")
        case "diet": return lang.t("نظام غذائي", "Diet")
        case "mental": return lang.t("حالة نفسية", "Mental health")
        case "learning": return lang.t("احتياج تعليمي", "Learning need")
        case "social": return lang.t("ظرف اجتماعي", "Social circumstance")
        case "family": return lang.t("ظرف أسري", "Family circumstance")
        default: return lang.t("أخرى", "Other")
        }
    }
}

// MARK: Complaints («الشكاوى»)

struct ComplaintList: Codable, Equatable {
    /// Tickets with a reply of the school the parent has not opened.
    let unread: Int?
    let complaints: [Complaint]
}

struct Complaint: Codable, Equatable, Identifiable {
    let id: String
    let schoolId: String
    let studentId: String
    let kind: String
    /// `open`, `investigating`, `answered` or `closed`.
    let status: String
    let details: String
    let eventDay: String
    let place: String
    let people: String
    let createdAt: String
    let updatedAt: String
    let closedAt: String
    /// A reply of the school he has not opened.
    let unread: Bool
}

struct ComplaintDetail: Codable, Equatable {
    let complaint: Complaint
    let messages: [ComplaintMessage]
}

struct ComplaintMessage: Codable, Equatable, Identifiable {
    let id: String
    /// `parent` (his own words) or `school`. The school's private notes never reach the app.
    let by: String
    let name: String
    let text: String
    let at: String
}

struct ComplaintMade: Codable, Equatable {
    let id: String?
}

struct ComplaintCreate: Encodable {
    let op = "create"
    let schoolId: String
    let studentId: String
    let kind: String
    let details: String
    let eventDay: String
    let place: String
    let people: String
}

struct ComplaintReply: Encodable {
    let op = "reply"
    let id: String
    let text: String
}

/// `read` (he opened the school's reply) or `close`.
struct ComplaintAct: Encodable {
    let op: String
    let id: String
}

enum ComplaintKinds {
    static let all = ["hit", "verbal", "bullying", "property", "safety", "transport", "other"]

    static func label(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "hit": return lang.t("اعتداء بالضرب", "Was hit")
        case "verbal": return lang.t("ألفاظ سيئة أو إساءة لفظية", "Bad words or verbal abuse")
        case "bullying": return lang.t("تنمر أو مضايقة متكررة", "Bullying or repeated harassment")
        case "property": return lang.t("أخذ أو إتلاف أغراضه", "Belongings taken or damaged")
        case "safety": return lang.t("قلق على السلامة", "A safety worry")
        case "transport": return lang.t("النقل المدرسي (الحافلة أو السائق)", "School transport (the bus or its driver)")
        default: return lang.t("شكوى أخرى", "Another complaint")
        }
    }

    static func status(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "open": return lang.t("بانتظار المدرسة", "Waiting for the school")
        case "investigating": return lang.t("قيد التحقيق", "Being investigated")
        case "answered": return lang.t("تم الرد", "Answered")
        default: return lang.t("مغلقة", "Closed")
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "open": return .amber
        case "investigating": return .blue
        case "answered": return .green
        default: return .slate
        }
    }
}
