import Foundation

/// One student's mark in a round that is being written.
struct RoundMark: Equatable {
    /// present, late (arrived late, still present) or absent.
    var status: String
    var notes: String
}

struct RosterEntry: Identifiable, Equatable {
    let id: String
    let name: String
}

// MARK: Bodies the server reads (POST /api/data)

struct RoundRecordPayload: Encodable, Equatable {
    let studentId: String
    let status: String
    let notes: String
}

struct RoundPayload: Encodable, Equatable {
    let date: String
    let grade: String
    let classroom: String
    let revision: Int
    let records: [RoundRecordPayload]
}

struct RoundSaved: Decodable, Equatable {
    let ok: Bool?
    let total: Int?
    let present: Int?
    let late: Int?
    let absent: Int?
}

struct LatePayload: Encodable, Equatable {
    let roundId: String
    let studentId: String
    let revision: Int
}

struct ScanPayload: Encodable, Equatable {
    let date: String
    let code: String
}

struct ScanAnswer: Decodable, Equatable {
    let ok: Bool?
    let duplicate: Bool?
    let name: String?
}

struct AbsenceNoticePayload: Encodable, Equatable {
    let attendanceId: String
    let status: String
    let message: String
}

struct NoPayload: Encodable, Equatable {}

/// The website's attendance rules, written once and used by every attendance screen (app/attendance-panel.tsx and lib/attendance*.ts are the source).
enum AttendanceLogic {
    static let fallbackSchool = "مدرسة الحرمين الابتدائية بالخبر"
    static let blankDeputy = "________________"

    private static let arabic = Locale(identifier: "ar")

    /// The round's id, exactly as the website writes it: JSON.stringify([date, grade, classroom]).
    static func roundID(_ date: String, _ grade: String, _ classroom: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [date, grade, classroom], options: [.withoutEscapingSlashes])) ?? Data()
        return String(decoding: data, as: UTF8.self)
    }

    static func arabicLess(_ a: String, _ b: String) -> Bool {
        a.compare(b, options: [], range: nil, locale: arabic) == .orderedAscending
    }

    private static func active(_ data: StaffData) -> [StaffStudent] {
        data.students.filter { ($0.active ?? 1) != 0 }
    }

    /// Grades with active students (and grades of saved rounds), first grade first.
    static func grades(_ data: StaffData) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        let fromStudents: [String] = active(data).map { $0.grade }
        let fromRounds: [String] = (data.attendanceRounds ?? []).map { $0.grade }
        for grade in fromStudents + fromRounds where !seen.contains(grade) {
            seen.insert(grade)
            out.append(grade)
        }
        return out.sorted { first, second in
            let a = NoorReport.gradeRank(first), b = NoorReport.gradeRank(second)
            return a != b ? a < b : arabicLess(first, second)
        }
    }

    /// Classes of a grade: those with active students and those that already have a round that day.
    static func classrooms(_ data: StaffData, grade: String, date: String) -> [String] {
        var set = Set(active(data).filter { $0.grade == grade }.map { $0.classroom })
        for round in data.attendanceRounds ?? [] where round.grade == grade && round.date == date { set.insert(round.classroom) }
        return set.sorted(by: arabicLess)
    }

    static func round(_ data: StaffData, date: String, grade: String, classroom: String) -> StaffRound? {
        let id = roundID(date, grade, classroom)
        return (data.attendanceRounds ?? []).first(where: { $0.id == id })
    }

    static func saved(_ data: StaffData, roundID id: String) -> [StaffAttendance] {
        data.attendance.filter { $0.roundId == id }
    }

    /// Who is in the round: the students it was saved with, or (before the first save) the class's active students. By name.
    static func roster(_ data: StaffData, date: String, grade: String, classroom: String) -> [RosterEntry] {
        let id = roundID(date, grade, classroom)
        let entries: [RosterEntry]
        if round(data, date: date, grade: grade, classroom: classroom) != nil {
            entries = saved(data, roundID: id).map { row -> RosterEntry in
                let known: String = data.students.first(where: { $0.id == row.studentId })?.name ?? ""
                return RosterEntry(id: row.studentId, name: row.name ?? known)
            }
        } else {
            entries = active(data).filter { $0.grade == grade && $0.classroom == classroom }.map { RosterEntry(id: $0.id, name: $0.name) }
        }
        return entries.sorted { arabicLess($0.name, $1.name) }
    }

    /// The draft a screen starts from: what was saved, and everybody else present.
    static func startingDraft(roster: [RosterEntry], saved: [StaffAttendance]) -> [String: RoundMark] {
        var draft: [String: RoundMark] = [:]
        for student in roster {
            let row = saved.first(where: { $0.studentId == student.id })
            let status = row?.status == "absent" ? "absent" : (row?.status == "late" ? "late" : "present")
            draft[student.id] = RoundMark(status: status, notes: row?.notes ?? "")
        }
        return draft
    }

    /// True when today's class lists changed after the round was started (a student moved class, or joined): the website asks for a roster update first.
    static func isOutdated(_ data: StaffData, date: String, grade: String, classroom: String, today: String) -> Bool {
        guard date == today else { return false }
        let id = roundID(date, grade, classroom)
        let hasRound = round(data, date: date, grade: grade, classroom: classroom) != nil
        let dayRows: [StaffAttendance] = data.attendance.filter { $0.date == date }
        let rows: [StaffAttendance] = dayRows.filter { $0.roundId == id }
        let current = active(data).filter { $0.grade == grade && $0.classroom == classroom }
        for student in current {
            if hasRound && !rows.contains(where: { $0.studentId == student.id }) { return true }
            if dayRows.contains(where: { $0.studentId == student.id && $0.roundId != id }) { return true }
        }
        let everyone = active(data)
        return rows.contains { row in everyone.contains { $0.id == row.studentId && ($0.grade != grade || $0.classroom != classroom) } }
    }

    struct Counts: Equatable {
        let total: Int
        let present: Int
        let late: Int
        let absent: Int
    }

    /// «Present» includes those who arrived late, as on the website; `late` is the part of them who were late.
    static func counts(roster: [RosterEntry], draft: [String: RoundMark]) -> Counts {
        let absent = roster.filter { draft[$0.id]?.status == "absent" }.count
        let late = roster.filter { draft[$0.id]?.status == "late" }.count
        return Counts(total: roster.count, present: roster.count - absent, late: late, absent: absent)
    }

    static func payload(date: String, grade: String, classroom: String, revision: Int, roster: [RosterEntry], draft: [String: RoundMark]) -> RoundPayload {
        RoundPayload(
            date: date,
            grade: grade,
            classroom: classroom,
            revision: revision,
            records: roster.map { RoundRecordPayload(studentId: $0.id, status: draft[$0.id]?.status ?? "present", notes: draft[$0.id]?.notes ?? "") }
        )
    }

    // MARK: Absence notices

    struct NoticeState: Equatable {
        /// none, opened (WhatsApp opened, not confirmed) or sent (confirmed by hand).
        let status: String
    }

    /// Whether the parent was told about this absence (lib/attendance-notifications.ts): the latest event for this very row counts, a confirmed send wins.
    static func notice(for record: StaffAttendance, events: [StaffAbsenceEvent]) -> NoticeState {
        var latest: StaffAbsenceEvent?
        var sent: StaffAbsenceEvent?
        for event in events where event.studentId == record.studentId && (event.kind == "attendance-notification-opened" || event.kind == "attendance-notification-sent") {
            guard let data = event.notes.data(using: .utf8),
                  let payload = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  payload["attendanceId"] as? String == record.rowID,
                  payload["date"] as? String == record.date else { continue }
            let at = event.createdAt ?? ""
            if latest == nil || at > (latest?.createdAt ?? "") { latest = event }
            if event.kind == "attendance-notification-sent" && (sent == nil || at > (sent?.createdAt ?? "")) { sent = event }
        }
        return NoticeState(status: sent != nil ? "sent" : (latest != nil ? "opened" : "none"))
    }

    /// The parent's message for an absence (the website's text).
    static func absenceMessage(_ record: StaffAttendance, today: String, deputy: String, school: String) -> String {
        let name = record.name ?? ""
        let when = record.date == today ? "اليوم الموافق" : "بتاريخ"
        let who = deputy.trimmed.isEmpty ? blankDeputy : deputy
        let place = school.trimmed.isEmpty ? fallbackSchool : school
        var lines: [String] = []
        lines.append("السلام عليكم،")
        lines.append("ابنكم " + name + " غائب " + when + " " + record.date + ".")
        lines.append("الصف: " + (record.grade ?? "") + " — الفصل: " + (record.classroom ?? ""))
        lines.append("وكيل شؤون الطلاب: " + who)
        lines.append(place)
        return lines.joined(separator: "\n")
    }
}
