import Foundation

/// «وش عندي اليوم؟» and «حصاد اليوم والأسبوع»: what waits for Student Affairs, and what the team has done and documented. Both are worked out on the
/// phone from the data the app already holds plus the parents' messages, by the website's own rules (`lib/work-desk.ts` and `lib/harvest.ts`); the
/// contract test runs the same data through the website's functions.

/// A parent's message as the desk and the harvest read it (the website's `/api/messages?backup=1`): lenient, so one odd row cannot stop the screen.
struct DeskMessage: Codable, Equatable, Identifiable {
    let id: String
    let studentName: String?
    let teacherName: String?
    let kind: String?
    let details: String?
    let status: String
    let createdAt: String?
}

/// A step in a message's history (`events` of the same answer).
struct DeskMessageEvent: Codable, Equatable {
    let id: String?
    let messageId: String
    let kind: String?
    let status: String
    let at: String
    let actor: String?
}

struct DeskMessages: Codable, Equatable {
    let messages: [DeskMessage]
    let events: [DeskMessageEvent]
}

/// A trip or activity as the harvest reads it (`/api/school-work`): only what tells whether it was carried out and closed.
struct HarvestTrip: Codable, Equatable, Identifiable {
    let id: String
    let title: String
    let executionStatus: String?
    let actualDate: String?
    let completedAt: String?
    let completedBy: String?
}

struct HarvestTrips: Codable, Equatable {
    let trips: [HarvestTrip]
}

// MARK: The desk

enum DeskKind: String, CaseIterable, Identifiable {
    case message, thanks, follow
    case caseNotify = "case-notify"
    case absenceNotify = "absence-notify"
    case absenceFollow = "absence-follow"

    var id: String { rawValue }

    /// The website's names for the six groups, in its order.
    var arabic: String {
        switch self {
        case .message: return "رسائل أولياء الأمور"
        case .thanks: return "شكر المعلّمين"
        case .follow: return "متابعة الحالات"
        case .caseNotify: return "إشعارات حالات اليوم"
        case .absenceNotify: return "إشعارات غياب اليوم"
        case .absenceFollow: return "متابعة الغياب"
        }
    }

    var english: String {
        switch self {
        case .message: return "Parents' messages"
        case .thanks: return "Thanking teachers"
        case .follow: return "Case follow-up"
        case .caseNotify: return "Today's case notices"
        case .absenceNotify: return "Today's absence notices"
        case .absenceFollow: return "Absence follow-up"
        }
    }

    func name(_ lang: LanguageStore) -> String { lang.t(arabic, english) }

    var icon: String {
        switch self {
        case .message: return "envelope.fill"
        case .thanks: return "heart.fill"
        case .follow: return "checklist"
        case .caseNotify: return "phone.fill"
        case .absenceNotify: return "person.crop.circle.badge.exclamationmark"
        case .absenceFollow: return "clock.fill"
        }
    }
}

struct DeskTask: Equatable, Identifiable {
    let id: String
    let kind: DeskKind
    let recordId: String
    let studentId: String?
    let title: String
    let detail: String
    let at: String
    /// The parent has no usable number (only for the two notice kinds).
    let phoneMissing: Bool
}

struct DeskResult: Equatable {
    let tasks: [DeskTask]
    /// Distinct documented tasks finished today, by the whole team.
    let completed: Int
    let today: String

    func count(_ kind: DeskKind) -> Int { tasks.filter { $0.kind == kind }.count }
}

enum WorkDesk {
    /// The website's `day()`: the Riyadh day of a time, or empty when it is not a time.
    static func day(_ text: String?) -> String {
        guard let text = text, let date = DateText.instant(fromISO: text) else { return "" }
        return DateText.day(date)
    }

    /// The website's `phoneReady`: digits only, «00» dropped, «05…» made «9665…», then 9 to 15 digits.
    static func phoneReady(_ phone: String?) -> Bool {
        var digits = (phone ?? "").filter { $0 >= "0" && $0 <= "9" }
        if digits.hasPrefix("00") { digits = String(digits.dropFirst(2)) }
        if digits.hasPrefix("05") { digits = "966" + String(digits.dropFirst()) }
        return (9...15).contains(digits.count)
    }

    /// The attendance marks a «sent» absence notice points to (`attendance-notification-sent` events whose mark is that student's, on that day).
    static func sentAttendance(_ data: StaffData) -> Set<String> {
        var rows: [String: StaffAttendance] = [:]
        for row in data.attendance { rows[row.rowID] = row }
        var sent = Set<String>()
        for event in data.absenceEvents ?? [] where event.kind == "attendance-notification-sent" {
            guard let raw = event.notes.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
                  let markId = object["attendanceId"] as? String, let date = object["date"] as? String, let mark = rows[markId],
                  mark.studentId == event.studentId, mark.date == date else { continue }
            sent.insert(mark.rowID)
        }
        return sent
    }

    static func build(_ data: StaffData, messages: [DeskMessage], events: [DeskMessageEvent], now: Date = Date(), ui: (String) -> String = { $0 }) -> DeskResult {
        let today = DateText.day(now)
        var students: [String: StaffStudent] = [:]
        for student in data.students { students[student.id] = student }
        var activeCases: [String: StaffCase] = [:]
        for record in data.cases where !record.isDeleted { activeCases[record.id] = record }
        var tasks: [DeskTask] = []
        let sentCases = Set((data.contacts ?? []).filter { $0.status == "sent" }.map { $0.caseId })
        var marks: [String: StaffAttendance] = [:]
        for row in data.attendance { marks[row.rowID] = row }
        let sentMarks = sentAttendance(data)
        let unknown = ui("طالب من السجل")
        for record in activeCases.values {
            let student = students[record.studentId]
            if record.followStatus == "open" {
                tasks.append(DeskTask(id: "follow:" + record.id, kind: .follow, recordId: record.id, studentId: record.studentId, title: nonEmpty(student?.name) ?? unknown, detail: ui(record.type) + " • " + (record.details ?? ""), at: record.occurredAt ?? "", phoneMissing: false))
            }
            if record.followStatus != "done" && day(record.occurredAt) == today && !sentCases.contains(record.id) {
                tasks.append(DeskTask(id: "case-notify:" + record.id, kind: .caseNotify, recordId: record.id, studentId: record.studentId, title: nonEmpty(student?.name) ?? unknown, detail: ui(record.type), at: record.occurredAt ?? "", phoneMissing: !phoneReady(student?.phone)))
            }
        }
        for mark in marks.values where mark.date == today && mark.status == "absent" && !sentMarks.contains(mark.rowID) {
            tasks.append(DeskTask(id: "absence-notify:" + mark.rowID, kind: .absenceNotify, recordId: mark.rowID, studentId: mark.studentId, title: mark.name ?? "", detail: (mark.grade ?? "") + " / " + (mark.classroom ?? "") + " • " + ui("غياب اليوم"), at: mark.updatedAt ?? "", phoneMissing: !phoneReady(students[mark.studentId]?.phone)))
        }
        let eligible = RepeatedAbsence.eligibleIDs(data)
        for follow in data.absenceFollowups ?? [] where follow.status == "open" {
            guard let student = students[follow.studentId], eligible.contains(follow.studentId) else { continue }
            tasks.append(DeskTask(id: "absence-follow:" + follow.studentId, kind: .absenceFollow, recordId: follow.studentId, studentId: follow.studentId, title: student.name, detail: ui("إجمالي الغياب: ") + String(follow.totalCount) + " • " + ui("آخر غياب: ") + follow.lastAbsent, at: follow.updatedAt ?? "", phoneMissing: false))
        }
        var byMessage: [String: DeskMessage] = [:]
        for message in messages { byMessage[message.id] = message }
        for message in byMessage.values where message.status == "new" || message.status == "processing" {
            let thanks = message.kind == "شكر لمعلم" || message.kind == "اترك أثرًا"
            tasks.append(DeskTask(id: "message:" + message.id, kind: thanks ? .thanks : .message, recordId: message.id, studentId: nil, title: message.studentName ?? "", detail: thanks ? ui("كلمة تقدير إلى ") + (message.teacherName ?? "") : ui(message.kind ?? "") + " • " + (message.details ?? ""), at: message.createdAt ?? "", phoneMissing: false))
        }
        tasks.sort { a, b in a.at != b.at ? a.at < b.at : a.id < b.id }

        // Distinct documented tasks, not clicks or WhatsApp windows: team-wide, today in Riyadh.
        var completed = Set<String>()
        for followup in data.followups ?? [] where followup.status == "done" && day(followup.createdAt) == today && activeCases[followup.caseId]?.followStatus == "done" {
            completed.insert("follow:" + followup.caseId)
        }
        for contact in data.contacts ?? [] where contact.status == "sent" && day(contact.createdAt) == today && activeCases[contact.caseId] != nil {
            completed.insert("case-notify:" + contact.caseId)
        }
        for event in data.absenceEvents ?? [] where day(event.createdAt) == today && event.kind == "attendance-notification-sent" {
            guard let raw = event.notes.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
                  let markId = object["attendanceId"] as? String, let date = object["date"] as? String, let mark = marks[markId],
                  mark.studentId == event.studentId, mark.date == date else { continue }
            completed.insert("absence-notify:" + mark.rowID)
        }
        for follow in data.absenceFollowups ?? [] where follow.status == "done" && day(follow.updatedAt) == today {
            completed.insert("absence-follow:" + follow.studentId)
        }
        for event in events where day(event.at) == today {
            if event.kind == "reply-sent" && byMessage[event.messageId] != nil { completed.insert("message-reply:" + event.messageId) }
            if (event.kind == nil || event.kind == "update") && event.status == "done" && byMessage[event.messageId]?.status == "done" { completed.insert("message:" + event.messageId) }
        }
        return DeskResult(tasks: tasks, completed: completed.count, today: today)
    }

    private static func nonEmpty(_ text: String?) -> String? {
        guard let text = text, !text.isEmpty else { return nil }
        return text
    }
}

// MARK: The harvest

enum HarvestKind: String, CaseIterable, Identifiable {
    case cases, messages, followups, rounds, notifications, absenceFollowups, activities

    var id: String { rawValue }

    var arabic: String {
        switch self {
        case .cases: return "حالات وُثّقت"
        case .messages: return "رسائل عولجت"
        case .followups: return "متابعات حالات أُغلقت"
        case .rounds: return "فصول اكتمل حصرها"
        case .notifications: return "إشعارات أُكّد إرسالها"
        case .absenceFollowups: return "متابعات غياب أُغلقت"
        case .activities: return "أنشطة نُفذت وأُغلقت"
        }
    }

    var english: String {
        switch self {
        case .cases: return "Cases documented"
        case .messages: return "Messages handled"
        case .followups: return "Case follow-ups closed"
        case .rounds: return "Classes whose attendance is complete"
        case .notifications: return "Notices confirmed sent"
        case .absenceFollowups: return "Absence follow-ups closed"
        case .activities: return "Activities carried out and closed"
        }
    }

    func name(_ lang: LanguageStore) -> String { lang.t(arabic, english) }

    var tone: Tone {
        switch self {
        case .cases: return .teal
        case .messages: return .violet
        case .followups: return .blue
        case .rounds: return .slate
        case .notifications: return .amber
        case .absenceFollowups: return .blue
        case .activities: return .green
        }
    }
}

struct HarvestEvidence: Equatable, Identifiable {
    let id: String
    let kind: HarvestKind
    let at: String
    let actor: String
    let studentId: String?
    let label: String
}

struct HarvestResult: Equatable {
    let evidence: [HarvestEvidence]
    let from: String
    let to: String
    var total: Int { evidence.count }

    func count(_ kind: HarvestKind) -> Int { evidence.filter { $0.kind == kind }.count }
}

enum Harvest {
    /// «today» or «week» (the week starts on Sunday), in Riyadh days.
    static func range(week: Bool, now: Date = Date()) -> (from: String, to: String) {
        let to = DateText.day(now)
        guard week else { return (to, to) }
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        guard let noon = DateText.instant(fromISO: to + "T12:00:00Z") else { return (to, to) }
        let sunday = utc.component(.weekday, from: noon) - 1
        guard let start = utc.date(byAdding: .day, value: -sunday, to: noon) else { return (to, to) }
        let parts = utc.dateComponents([.year, .month, .day], from: start)
        let from = String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
        return (from, to)
    }

    static func build(_ data: StaffData, trips: [HarvestTrip], messages: [DeskMessage], events: [DeskMessageEvent], from: String, to: String, ui: (String) -> String = { $0 }) -> HarvestResult {
        var evidence: [HarvestEvidence] = []
        var activeCases: [String: StaffCase] = [:]
        for record in data.cases where !record.isDeleted { activeCases[record.id] = record }
        func inRange(_ at: String?) -> Bool {
            let value = WorkDesk.day(at)
            return !value.isEmpty && value >= from && value <= to
        }
        func add(_ item: HarvestEvidence) { if inRange(item.at) { evidence.append(item) } }

        for record in activeCases.values {
            add(HarvestEvidence(id: "case:" + record.id, kind: .cases, at: record.createdAt ?? "", actor: record.actor ?? "", studentId: record.studentId, label: ui(record.type)))
        }
        // The latest step per case; reopening removes a closure from the summary.
        var latest: [String: StaffFollowup] = [:]
        for followup in data.followups ?? [] {
            if let old = latest[followup.caseId], (followup.createdAt ?? "") <= (old.createdAt ?? "") { continue }
            latest[followup.caseId] = followup
        }
        for followup in latest.values {
            guard let record = activeCases[followup.caseId], record.followStatus == "done", followup.status == "done" else { continue }
            add(HarvestEvidence(id: "follow:" + followup.caseId, kind: .followups, at: followup.createdAt ?? "", actor: followup.actor ?? "", studentId: record.studentId, label: ui("إغلاق متابعة ") + ui(record.type)))
        }
        var current: [String: DeskMessage] = [:]
        for message in messages { current[message.id] = message }
        var latestMessage: [String: DeskMessageEvent] = [:]
        for event in events where event.kind == nil || event.kind == "update" {
            if let old = latestMessage[event.messageId], event.at <= old.at { continue }
            latestMessage[event.messageId] = event
        }
        for event in latestMessage.values where event.status == "done" && current[event.messageId]?.status == "done" {
            add(HarvestEvidence(id: "message:" + event.messageId, kind: .messages, at: event.at, actor: event.actor ?? "", studentId: nil, label: ui("معالجة رسالة ولي أمر")))
        }
        for round in data.attendanceRounds ?? [] where round.completed == 1 {
            add(HarvestEvidence(id: "round:" + round.id, kind: .rounds, at: round.savedAt ?? "", actor: round.actor ?? "", studentId: nil, label: ui("حصر ") + round.grade + " / " + round.classroom + " • " + round.date))
        }
        var sent: [String: HarvestEvidence] = [:]
        for contact in data.contacts ?? [] where contact.status == "sent" && activeCases[contact.caseId] != nil && inRange(contact.createdAt) {
            let id = "notify-case:" + contact.caseId
            if let old = sent[id], (contact.createdAt ?? "") <= old.at { continue }
            sent[id] = HarvestEvidence(id: id, kind: .notifications, at: contact.createdAt ?? "", actor: contact.actor ?? "", studentId: activeCases[contact.caseId]?.studentId, label: ui("إرسال إشعار حالة مؤكّد يدويًا"))
        }
        var marks: [String: StaffAttendance] = [:]
        for row in data.attendance { marks[row.rowID] = row }
        for event in data.absenceEvents ?? [] where event.kind == "attendance-notification-sent" && inRange(event.createdAt) {
            guard let raw = event.notes.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
                  let markId = object["attendanceId"] as? String, let date = object["date"] as? String, let mark = marks[markId],
                  mark.studentId == event.studentId, mark.date == date else { continue }
            let id = "notify-attendance:" + mark.rowID
            if let old = sent[id], (event.createdAt ?? "") <= old.at { continue }
            sent[id] = HarvestEvidence(id: id, kind: .notifications, at: event.createdAt ?? "", actor: event.actor ?? "", studentId: mark.studentId, label: ui("إرسال إشعار غياب مؤكّد يدويًا"))
        }
        for item in sent.values { add(item) }
        for follow in data.absenceFollowups ?? [] where follow.status == "done" {
            add(HarvestEvidence(id: "absence-follow:" + follow.studentId, kind: .absenceFollowups, at: follow.updatedAt ?? "", actor: follow.actor ?? "", studentId: follow.studentId, label: ui("إغلاق متابعة غياب")))
        }
        var seen = Set<String>()
        for trip in trips where seen.insert(trip.id).inserted {
            guard trip.executionStatus == "completed", let done = trip.completedAt, !done.isEmpty, let actual = trip.actualDate, !actual.isEmpty, actual >= from, actual <= to else { continue }
            evidence.append(HarvestEvidence(id: "activity:" + trip.id, kind: .activities, at: actual + "T12:00:00Z", actor: trip.completedBy ?? "", studentId: nil, label: trip.title))
        }
        evidence.sort { a, b in a.at != b.at ? a.at > b.at : a.id < b.id }
        return HarvestResult(evidence: evidence, from: from, to: to)
    }
}
