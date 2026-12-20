import Foundation

// What Student Affairs reads and writes about the families: complaints, absence notices, and the notes and emergency contacts parents gave.
// The shapes are the website's own (app/api/complaints, app/api/absence-notices, app/api/child-info and the views in lib/).

// MARK: Complaints («الشكاوى»)

struct StaffComplaintList: Codable, Equatable {
    let scope: String
    let counts: StaffComplaintCounts
    let complaints: [StaffComplaint]
}

struct StaffComplaintCounts: Codable, Equatable {
    let total: Int
    /// New tickets, or ones the parent wrote on again: they wait for the school.
    let waiting: Int
    let open: Int
}

/// The number on the menu: `GET /api/complaints?count=1`.
struct StaffComplaintCount: Codable, Equatable {
    let waiting: Int
    let open: Int
}

struct StaffComplaint: Codable, Equatable, Identifiable {
    let id: String
    let kind: String
    /// `open`, `investigating`, `answered` or `closed`.
    let status: String
    let details: String
    let eventDay: String
    let place: String
    let people: String
    let messages: Int
    let createdAt: String
    let updatedAt: String
    let closedAt: String
    let closedBy: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    /// New, or the parent wrote again: nobody on the school's side has opened it since.
    let unread: Bool
    let lastBy: String
}

struct StaffComplaintDetail: Codable, Equatable {
    let complaint: StaffComplaint
    let messages: [StaffComplaintMessage]
}

struct StaffComplaintMessage: Codable, Equatable, Identifiable {
    let id: String
    /// `parent`, `staff`, or `note` (the school's private note: the parent never sees it).
    let by: String
    let name: String
    let text: String
    let at: String
}

struct StaffComplaintSeen: Encodable {
    let op = "seen"
    let id: String
}

struct StaffComplaintReply: Encodable {
    let op = "reply"
    let id: String
    let text: String
    /// `investigating`, `answered` or `closed`.
    let status: String
}

struct StaffComplaintNote: Encodable {
    let op = "note"
    let id: String
    let text: String
}

struct StaffComplaintSetStatus: Encodable {
    let op = "status"
    let id: String
    /// `investigating` or `closed`.
    let status: String
}

struct StaffComplaintDone: Codable, Equatable {
    let ok: Bool?
    let status: String?
    /// False when the answer is saved but the parent's notification could not be written.
    let told: Bool?
}

enum StaffComplaintLabels {
    static func status(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "open": return lang.t("جديدة", "New")
        case "investigating": return lang.t("قيد التحقيق", "Investigating")
        case "answered": return lang.t("تم الرد", "Answered")
        default: return lang.t("مغلقة", "Closed")
        }
    }
}

// MARK: Absence notices («إبلاغات الغياب»)

struct StaffNoticeList: Codable, Equatable {
    /// The day shown (nil for the lists of notices that start later and of excuses for days gone).
    let day: String?
    let today: String
    let upcoming: Bool
    /// The excuses for days already gone (a parent may send one until the fifth school day after the absence).
    let past: Bool?
    let counts: StaffNoticeCounts
    let notices: [StaffNotice]
}

struct StaffNoticeCounts: Codable, Equatable {
    let total: Int
    let unseen: Int
}

/// The number on the menu: `GET /api/absence-notices?count=1`.
struct StaffNoticeCount: Codable, Equatable {
    let today: Int
    /// Today's unread notices and the unread excuses for days gone, together.
    let unseen: Int
    /// How many of `unseen` are excuses for days gone.
    let past: Int?
}

struct StaffNotice: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    let from: String
    let to: String
    /// `hospital`, `sick`, `travel`, `family` or `other`.
    let kind: String
    let note: String
    let file: StaffNoticeFile?
    let status: String
    let seen: Bool
    let seenBy: String
    let createdAt: String
    let updatedAt: String
}

struct StaffNoticeFile: Codable, Equatable {
    let name: String
    let mime: String
    let size: Int
}

struct StaffNoticesSeen: Encodable {
    let op = "seen"
    let ids: [String]
}

// MARK: Parents' notes and emergency contacts («ملاحظات الأسر»)

struct StaffNoteList: Codable, Equatable {
    let scope: String
    let counts: StaffNoteCounts
    let notes: [StaffNote]
}

struct StaffNoteCounts: Codable, Equatable {
    let total: Int
    let unseen: Int
}

/// The number on the menu: `GET /api/child-info?count=1`.
struct StaffNoteCount: Codable, Equatable {
    let unseen: Int
}

struct StaffNote: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    let category: String
    let text: String
    /// The parent ticked «share with the cafeteria».
    let share: Bool
    let seen: Bool
    let seenBy: String
    let createdAt: String
    let updatedAt: String
}

/// One student's file: the emergency contacts and the notes (`GET /api/child-info?student=<id>`).
struct StaffFamilyFile: Codable, Equatable {
    let contacts: [FamilyStaffContact]
    let notes: [StaffNote]
}

struct FamilyStaffContact: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let studentName: String
    let grade: String
    let classroom: String
    let name: String
    let relation: String
    let relationText: String
    let phone: String
    let updatedAt: String
}

struct StaffNotesSeen: Encodable {
    let op = "seen"
    let ids: [String]
}

/// «الصف - الفصل» for a list row.
func classLabel(_ grade: String, _ classroom: String) -> String {
    [grade, classroom].map { $0.trimmed }.filter { !$0.isEmpty }.joined(separator: " - ")
}
