import SwiftUI

/// Words and colours for the statuses the server uses.
enum AttendanceStyle {
    static func label(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "present": return lang.t("حاضر", "Present")
        case "late": return lang.t("متأخر", "Late")
        case "absent": return lang.t("غائب", "Absent")
        case "unmarked": return lang.t("لم يُسجَّل", "Not recorded")
        default: return status
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "present": return .green
        case "late": return .amber
        case "absent": return .red
        default: return .slate
        }
    }

    static func icon(_ status: String) -> String {
        switch status {
        case "present": return "checkmark.circle.fill"
        case "late": return "clock.fill"
        case "absent": return "xmark.circle.fill"
        default: return "circle.dashed"
        }
    }
}

enum LeaveStyle {
    static func label(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "pending": return lang.t("بانتظار الرد", "Waiting for a reply")
        case "approved": return lang.t("تمت الموافقة", "Approved")
        case "declined": return lang.t("مرفوض", "Declined")
        case "cancelled": return lang.t("ملغي", "Cancelled")
        default: return status
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "pending": return .amber
        case "approved": return .green
        case "declined": return .red
        default: return .slate
        }
    }

    static func icon(_ status: String) -> String {
        switch status {
        case "pending": return "hourglass"
        case "approved": return "checkmark"
        case "declined": return "xmark"
        default: return "minus"
        }
    }
}

enum FollowStyle {
    /// The follow-up state of a case: only the two states a parent needs are named; anything else shows nothing.
    static func pill(_ status: String?, _ lang: LanguageStore) -> (String, Tone)? {
        switch status ?? "" {
        case "open": return (lang.t("قيد المتابعة", "Being followed up"), .amber)
        case "closed", "done": return (lang.t("مغلقة", "Closed"), .green)
        default: return nil
        }
    }
}
