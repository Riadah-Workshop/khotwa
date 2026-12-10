import Foundation

/// Student Affairs in the app: today's attendance and a student finder, read-only. Writing (cases, contacts, attendance rounds) stays on the website.
@MainActor
final class StaffStore: RemoteStore {
    @Published var data: StaffData?
    private(set) var attendanceByStudent: [String: [StaffAttendance]] = [:]
    private(set) var casesByStudent: [String: [StaffCase]] = [:]

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffData.self, "/api/data") }) {
            index(value)
            data = value
        }
    }

    private func index(_ value: StaffData) {
        var attendance: [String: [StaffAttendance]] = [:]
        for row in value.attendance { attendance[row.studentId, default: []].append(row) }
        var cases: [String: [StaffCase]] = [:]
        for row in value.cases where (row.deletedAt ?? "").isEmpty { cases[row.studentId, default: []].append(row) }
        attendanceByStudent = attendance.mapValues { $0.sorted { $0.date > $1.date } }
        casesByStudent = cases.mapValues { $0.sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") } }
    }

    var activeStudents: [StaffStudent] {
        (data?.students ?? []).filter { ($0.active ?? 1) != 0 }
    }

    /// Students for the finder: every word typed must be in the name, the grade or the class.
    func search(_ text: String) -> [StaffStudent] {
        let words = text.trimmed.split(separator: " ").map(String.init)
        let all = activeStudents
        guard !words.isEmpty else { return all }
        return all.filter { student in
            let haystack = student.name + " " + student.grade + " " + student.classroom
            return words.allSatisfy { haystack.localizedStandardContains($0) }
        }
    }

    /// Today's marks, one per student at most (a student is in one class round per day).
    func todayMarks(_ day: String = DateText.today()) -> [StaffAttendance] {
        (data?.attendance ?? []).filter { $0.date.hasPrefix(day) }
    }

    func student(_ id: String) -> StaffStudent? {
        data?.students.first(where: { $0.id == id })
    }
}

enum StaffFigures {
    static func count(_ marks: [StaffAttendance], _ status: String) -> Int {
        marks.filter { $0.status == status }.count
    }

    /// Digits of a mobile number for a tel: link; empty when there is nothing dialable.
    static func dialable(_ phone: String?) -> String {
        let digits = (phone ?? "").filter { $0.isNumber || $0 == "+" }
        return digits.count >= 7 ? digits : ""
    }
}
