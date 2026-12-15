import Foundation

// «أوراق عدم التفاعل»: the papers handed to students whose parents have not interacted with the school platform (app/api/platform-papers,
// lib/platform-papers.ts). The statuses are the server's own words.

struct PaperList: Codable, Equatable {
    let rows: [PlatformPaper]
}

struct PlatformPaper: Codable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let name: String
    let grade: String
    let classroom: String
    /// The day the paper was handed over, YYYY-MM-DD.
    let deliveredAt: String
    let status: String
    /// 1 when the parent signed it.
    let signed: Int
    /// 1 when the student brought it back.
    let returned: Int
    let notes: String
    /// The edit counter: a change is refused when somebody else saved first.
    let revision: Int
    let updatedAt: String
}

/// A new paper (no id), or a change of the one with `id` and the `revision` it was read at.
struct PaperSave: Encodable, Equatable {
    let id: String?
    let revision: Int?
    let studentId: String
    let deliveredAt: String
    let status: String
    let signed: Int
    let returned: Int
    let notes: String
}

struct PaperSaved: Codable, Equatable {
    let row: PlatformPaper
}

enum PaperRules {
    static let delivered = "سُلّمت"
    static let signed = "موقعة"
    static let returned = "أُعيدت"
    static let notReturned = "لم تُعد"
    static let followUp = "تحتاج متابعة"
    static let statuses = [delivered, signed, returned, notReturned, followUp]
    static let notesMax = 5000

    static func statusName(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case delivered: return lang.t("سُلّمت", "Delivered")
        case signed: return lang.t("موقعة", "Signed")
        case returned: return lang.t("أُعيدت", "Returned")
        case notReturned: return lang.t("لم تُعد", "Not returned")
        case followUp: return lang.t("تحتاج متابعة", "Needs follow-up")
        default: return status
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case returned: return .green
        case signed: return .teal
        case notReturned: return .red
        case followUp: return .amber
        default: return .blue
        }
    }

    /// The website's check: «returned» needs the returned mark, «signed» the signed mark, «not returned» no returned mark.
    static func consistent(status: String, signed: Int, returned: Int) -> Bool {
        guard statuses.contains(status), [0, 1].contains(signed), [0, 1].contains(returned) else { return false }
        if status == Self.returned && returned == 0 { return false }
        if status == Self.signed && signed == 0 { return false }
        if status == notReturned && returned == 1 { return false }
        return true
    }

    /// A real day written YYYY-MM-DD.
    static func validDay(_ text: String) -> Bool {
        guard text.count == 10, let date = DateText.date(fromDay: text) else { return false }
        return DateText.day(date) == text
    }

    /// The papers that match the list's filters (the website's `filterPapers`): words in the name, a status, and «not returned yet».
    static func filter(_ rows: [PlatformPaper], query: String, status: String, pending: Bool) -> [PlatformPaper] {
        let words = query.trimmed
        return rows.filter { row in
            (words.isEmpty || row.name.contains(words))
                && (status.isEmpty || row.status == status)
                && (!pending || row.returned == 0)
        }
    }

    /// The paper after the class round marks it «returned» or «not returned»: the saved one with only those fields changed, or a new one.
    static func roundMark(_ saved: PlatformPaper?, studentId: String, day: String, returned: Bool) -> PaperSave {
        PaperSave(
            id: saved?.id, revision: saved?.revision, studentId: studentId, deliveredAt: day,
            status: returned ? Self.returned : notReturned, signed: saved?.signed ?? 0, returned: returned ? 1 : 0, notes: saved?.notes ?? ""
        )
    }
}
