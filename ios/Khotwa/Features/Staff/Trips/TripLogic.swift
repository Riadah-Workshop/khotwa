import Foundation

/// «موافقات الرحلات والأنشطة»: the website's rules for a trip or activity, its times, its parent message and its answers.
/// lib/school-work.ts (`tripInput`, `formatTripTime`, `tripMessage`) and app/trip-consents.tsx are the source.
enum TripLogic {
    /// Students on one trip.
    static let studentsMax = 500
    /// The two kinds the form offers (the server also knows «project»).
    static let kinds = ["trip", "activity"]
    static let responses = ["pending", "approved", "declined"]
    static let sources = ["paper", "whatsapp", "other"]
    static let orderProblem = "راجع أوقات التجمع والانطلاق والعودة في اليوم نفسه"

    static func kindName(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "activity": return lang.t("نشاط", "Activity")
        case "project": return lang.t("مشروع", "Project")
        default: return lang.t("رحلة", "Trip")
        }
    }

    static func responseName(_ response: String, _ lang: LanguageStore) -> String {
        switch response {
        case "approved": return lang.t("موافق", "Approved")
        case "declined": return lang.t("غير موافق", "Declined")
        default: return lang.t("بانتظار الرد", "Awaiting response")
        }
    }

    static func sourceName(_ source: String, _ lang: LanguageStore) -> String {
        switch source {
        case "paper": return lang.t("ورقي", "Paper")
        case "whatsapp": return lang.t("واتساب", "WhatsApp")
        case "other": return lang.t("أخرى", "Other")
        default: return ""
        }
    }

    // MARK: Times and dates

    private static let arabicDigits = Array("٠١٢٣٤٥٦٧٨٩")

    private static func digits(_ number: Int, minimum: Int, arabic: Bool) -> String {
        var text = String(number)
        while text.count < minimum { text = "0" + text }
        guard arabic else { return text }
        return String(text.map { character -> Character in
            if let value = character.wholeNumberValue, value < arabicDigits.count { return arabicDigits[value] }
            return character
        })
    }

    /// «١:٠٥ مساءً» in Arabic (Arabic-Indic digits, as the website's message has them), «1:05 PM» in English; the text itself when it is not a time.
    /// `latinDigits` keeps the Arabic words but writes the numbers with Latin digits, as the rest of the app does.
    static func formatTime(_ value: String, arabic: Bool, latinDigits: Bool = false) -> String {
        if value.isEmpty { return "" }
        let parts: [String] = value.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        guard parts.count >= 2, let hour24 = Int(parts[0]), let minute = Int(parts[1]) else { return value }
        let hour: Int = hour24 % 12 == 0 ? 12 : hour24 % 12
        let period: String = arabic ? (hour24 < 12 ? "صباحًا" : "مساءً") : (hour24 < 12 ? "AM" : "PM")
        let indic: Bool = arabic && !latinDigits
        return digits(hour, minimum: 1, arabic: indic) + ":" + digits(minute, minimum: 2, arabic: indic) + " " + period
    }

    /// A day the server accepts: «2026-12-20», real, between 2020-01-01 and 2100-12-31.
    static func isSchoolDate(_ value: String) -> Bool {
        guard value.range(of: "^\\d{4}-\\d{2}-\\d{2}$", options: .regularExpression) != nil else { return false }
        guard value >= "2020-01-01" && value <= "2100-12-31" else { return false }
        guard let date = DateText.date(fromDay: value) else { return false }
        return DateText.day(date) == value
    }

    /// The times are in order: back after the meeting, and the departure (when there is one) from the meeting up to the return.
    static func timesInOrder(meeting: String, departure: String, returning: String) -> Bool {
        guard returning > meeting else { return false }
        return departure.isEmpty || (departure >= meeting && departure < returning)
    }

    // MARK: The parent's message

    /// The website's WhatsApp text for one parent (times are always written in Arabic, as there).
    static func message(trip: StaffTrip, studentName: String, school: String) -> String {
        var lines: [String] = []
        lines.append("السلام عليكم ورحمة الله وبركاته")
        lines.append("ولي أمر الطالب: " + studentName)
        lines.append(school)
        lines.append("نرجو موافقتكم على مشاركة ابنكم في: " + trip.title)
        lines.append("الوجهة: " + (trip.destination ?? ""))
        lines.append("التاريخ: " + trip.eventDate)
        lines.append("التجمع: " + formatTime(trip.meetingTime, arabic: true))
        if let departure = trip.departureTime, !departure.isEmpty { lines.append("الانطلاق: " + formatTime(departure, arabic: true)) }
        lines.append("العودة: " + formatTime(trip.returnTime, arabic: true))
        lines.append("المشرف: " + trip.supervisor)
        if let details = trip.details, !details.isEmpty { lines.append(details) }
        lines.append("يرجى الرد بعبارة «موافق» أو «غير موافق» مع اسم ولي الأمر.")
        lines.append("تُسجّل المدرسة الاستجابة بعد استلامها.")
        return lines.joined(separator: "\n")
    }

    // MARK: Lists

    /// The trips, newest saved first.
    static func newestFirst(_ trips: [StaffTrip]) -> [StaffTrip] {
        trips.enumerated().sorted { first, second in
            let a: String = first.element.createdAt ?? ""
            let b: String = second.element.createdAt ?? ""
            if a != b { return a > b }
            return first.offset < second.offset
        }.map { $0.element }
    }

    /// The students of a trip by grade, then class, then name (Arabic order).
    static func participants(_ rows: [StaffTripStudent], of tripID: String) -> [StaffTripStudent] {
        let mine: [StaffTripStudent] = rows.filter { $0.tripId == tripID }
        return mine.enumerated().sorted { first, second in
            let byGrade: ComparisonResult = BatchCases.arabicOrder(first.element.grade, second.element.grade)
            if byGrade != .orderedSame { return byGrade == .orderedAscending }
            let byClass: ComparisonResult = BatchCases.arabicOrder(first.element.classroom, second.element.classroom)
            if byClass != .orderedSame { return byClass == .orderedAscending }
            let byName: ComparisonResult = BatchCases.arabicOrder(first.element.name, second.element.name)
            if byName != .orderedSame { return byName == .orderedAscending }
            return first.offset < second.offset
        }.map { $0.element }
    }

    struct Counts: Equatable {
        let approved: Int
        let declined: Int
        let pending: Int
        var total: Int { approved + declined + pending }
    }

    /// An answer that is not «approved» or «declined» counts as still waiting.
    static func counts(_ rows: [StaffTripStudent]) -> Counts {
        var approved = 0
        var declined = 0
        var pending = 0
        for row in rows {
            switch row.response ?? "pending" {
            case "approved": approved += 1
            case "declined": declined += 1
            default: pending += 1
            }
        }
        return Counts(approved: approved, declined: declined, pending: pending)
    }

    /// Answers can be recorded while the trip is open and still being planned.
    static func acceptsAnswers(_ trip: StaffTrip) -> Bool {
        (trip.status ?? "open") == "open" && (trip.executionStatus ?? "planning") == "planning"
    }
}

/// A trip or activity being written.
struct TripDraft: Equatable {
    /// One id for one attempt: the server answers «saved» for an id it already has, so sending the same trip again makes no second one.
    var id: String
    var kind = "trip"
    var title = ""
    var eventDate: Date
    /// Times of day as «HH:mm»; empty until chosen.
    var meetingTime = ""
    var departureTime = ""
    var returnTime = ""
    var supervisor = ""
    var details = ""
    var studentIds: [String] = []

    static let detailsMax = 1000
    static let titleMax = 200

    static func makeID() -> String { UUID().uuidString.lowercased() }

    static func new(now: Date = Date(), id: String = TripDraft.makeID()) -> TripDraft {
        TripDraft(id: id, eventDate: now)
    }

    /// A trip saved: the next one starts empty with a new id.
    mutating func finish(now: Date = Date()) {
        self = TripDraft.new(now: now)
    }

    /// What is missing, in words, or nil when the trip can be saved. The same rules as the website's form and the server.
    func problem(_ lang: LanguageStore) -> String? {
        if title.trimmed.count < 2 { return lang.t("أدخل عنوان الرحلة أو النشاط", "Enter the trip or activity title") }
        if !TripLogic.isSchoolDate(DateText.day(eventDate)) { return lang.t("راجع التاريخ", "Check the date") }
        if meetingTime.isEmpty { return lang.t("حدد موعد التجمع", "Set the meeting time") }
        if departureTime.isEmpty { return lang.t("حدد موعد الانطلاق", "Set the departure time") }
        if returnTime.isEmpty { return lang.t("حدد موعد العودة", "Set the return time") }
        if !TripLogic.timesInOrder(meeting: meetingTime, departure: departureTime, returning: returnTime) { return lang.t(TripLogic.orderProblem, "Check the meeting, departure and return times on the same day") }
        if supervisor.trimmed.count < 2 { return lang.t("أدخل اسم المشرف المسؤول", "Enter the supervising staff member") }
        if studentIds.isEmpty { return lang.t("اختر الطلاب أولًا", "Select students first") }
        return nil
    }

    var payload: TripPayload {
        TripPayload(
            id: id,
            kind: kind,
            goal: "",
            title: title.trimmed,
            destination: "",
            eventDate: DateText.day(eventDate),
            meetingTime: meetingTime,
            departureTime: departureTime,
            returnTime: returnTime,
            supervisor: supervisor.trimmed,
            details: details.trimmed,
            studentIds: studentIds
        )
    }
}

/// The body of `POST /api/school-work {op:"trip-create"}`.
struct TripPayload: Encodable, Equatable {
    let id: String
    let kind: String
    let goal: String
    let title: String
    let destination: String
    let eventDate: String
    let meetingTime: String
    let departureTime: String
    let returnTime: String
    let supervisor: String
    let details: String
    let studentIds: [String]
}

/// The body of `{op:"trip-response"}`: one student's answer, quoting the revision of his row.
struct TripReplyPayload: Encodable, Equatable {
    let id: String
    let revision: Int
    let response: String
    let source: String
    let notes: String
}

/// The answer being written for one student.
struct TripReplyDraft: Equatable {
    var response: String
    var source: String
    var notes: String

    init(_ row: StaffTripStudent) {
        response = row.response ?? "pending"
        source = row.source ?? ""
        notes = row.notes ?? ""
    }

    /// The source is needed for every answer but «awaiting».
    func problem(_ lang: LanguageStore) -> String? {
        if response != "pending" && source.isEmpty { return lang.t("حدد مصدر الاستجابة", "Choose where the response came from") }
        return nil
    }

    func payload(for row: StaffTripStudent) -> TripReplyPayload {
        TripReplyPayload(id: row.id, revision: row.revision ?? 1, response: response, source: response == "pending" ? "" : source, notes: notes.trimmed)
    }
}
