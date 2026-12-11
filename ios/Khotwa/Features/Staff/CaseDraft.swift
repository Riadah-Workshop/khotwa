import Foundation

/// A case being written (new, or an existing one being edited) before it is sent.
struct CaseDraft: Equatable {
    var studentId = ""
    var type = CaseKinds.morningLate
    var occurredAt = Date()
    var details = ""
    var action = ""
    var followStatus = "none"
    var extra: CaseValues = [:]
    /// Set when an existing case is being edited; `revision` is the one the screen was loaded with (the server refuses a stale one).
    var editingID: String?
    var revision = 1

    var isEditing: Bool { editingID != nil }

    /// A new case with the website's starting values for its kind: times of day are «now», the usual action is already written.
    static func new(studentID: String = "", type: String = CaseKinds.morningLate, schoolStart: String = CaseKinds.defaultSchoolStart, guardian: String = "", now: Date = Date()) -> CaseDraft {
        var draft = CaseDraft()
        draft.studentId = studentID
        draft.occurredAt = now
        draft.start(type: type, schoolStart: schoolStart, guardian: guardian, now: now)
        return draft
    }

    /// Changes the kind: the answers of the old kind are dropped and the new kind starts as the website starts it.
    mutating func start(type newType: String, schoolStart: String = CaseKinds.defaultSchoolStart, guardian: String = "", now: Date = Date()) {
        let clock = DateText.clock(now)
        type = newType
        details = ""
        action = CaseKinds.defaultAction(newType)
        followStatus = newType == CaseKinds.incident ? "open" : followStatus
        switch newType {
        case CaseKinds.morningLate:
            extra = ["arrivalTime": clock, "schoolStartTime": schoolStart]
        case CaseKinds.earlyLeave:
            extra = ["exitTime": clock]
        case CaseKinds.visit:
            extra = ["visitTime": clock]
            if !guardian.isEmpty { extra["visitorName"] = guardian }
        case CaseKinds.lessonLate:
            extra = ["lateTime": clock, "entryTime": clock]
        default:
            extra = [:]
        }
    }

    /// The draft of a saved case, ready to edit.
    static func editing(_ saved: StaffCase) -> CaseDraft {
        var draft = CaseDraft()
        draft.studentId = saved.studentId
        draft.type = saved.type
        draft.occurredAt = DateText.instant(fromISO: saved.occurredAt ?? "") ?? Date()
        draft.details = saved.details ?? ""
        draft.action = saved.action ?? ""
        draft.followStatus = (saved.followStatus ?? "").isEmpty ? "none" : (saved.followStatus ?? "none")
        draft.extra = CaseKinds.values(fromJSON: saved.extra)
        draft.editingID = saved.id
        draft.revision = saved.revision ?? 1
        return draft
    }

    /// Answers one box. In «behaviour violations» the chosen action is also the action text (unless it is «other», which is written out).
    mutating func answer(_ key: String, _ value: String) {
        if value.isEmpty { extra.removeValue(forKey: key) } else { extra[key] = value }
        if type == CaseKinds.violation && key == "actionChoice" {
            action = value == "أخرى" ? "" : value
        }
    }

    /// The action as it will be saved.
    var actionText: String {
        if type == CaseKinds.violation, let choice = extra["actionChoice"], !choice.isEmpty, choice != "أخرى" { return choice }
        return action.trimmed
    }

    /// The details as they will be saved: what was written, or (for kinds with no free-text box) a summary of the answers.
    var detailsText: String {
        if CaseKinds.detailsFromFields(type) {
            return CaseKinds.summary(type, CaseKinds.cleaned(type, extra))
        }
        return details.trimmed
    }

    /// What is missing, in words, or nil when the case can be sent. The same rules as the website's form and the server.
    func problem(_ lang: LanguageStore, now: Date = Date()) -> String? {
        if studentId.isEmpty { return lang.t("اختر الطالب", "Choose the student") }
        if occurredAt.timeIntervalSince(now) > 300 { return lang.t("تاريخ الحالة لا يمكن أن يكون في المستقبل", "The case cannot be dated in the future") }
        if let message = CaseKinds.problem(type, extra, lang) { return message }
        if detailsText.isEmpty { return lang.t("اكتب تفاصيل الحالة", "Write the details of the case") }
        if actionText.isEmpty { return lang.t("اكتب الإجراء المتخذ", "Write the action taken") }
        return nil
    }

    var payload: CasePayload {
        CasePayload(
            id: editingID,
            revision: editingID == nil ? nil : revision,
            studentId: studentId,
            type: type,
            occurredAt: DateText.iso(occurredAt),
            details: detailsText,
            action: actionText,
            extra: CaseKinds.cleaned(type, extra),
            followStatus: followStatus
        )
    }
}

/// The body of `POST /api/data {op:"case"}` and `{op:"case-edit"}`.
struct CasePayload: Encodable, Equatable {
    let id: String?
    let revision: Int?
    let studentId: String
    let type: String
    let occurredAt: String
    let details: String
    let action: String
    let extra: [String: String]
    let followStatus: String
}

struct CaseSaved: Decodable, Equatable {
    let ok: Bool?
    let id: String?
}

struct FollowPayload: Encodable, Equatable {
    let id: String
    let status: String
    let outcome: String
}

struct ContactPayload: Encodable, Equatable {
    let caseId: String
    let status: String
    let message: String
}
