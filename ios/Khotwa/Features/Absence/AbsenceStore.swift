import Foundation

@MainActor
final class AbsenceStore: RemoteStore {
    @Published var day: RollDay?
    /// The student whose mark is being saved (the row shows a spinner and its buttons wait).
    @Published var savingID: String?
    @Published var settling = false

    var classes: [RollClass] { day?.classes ?? [] }
    var isOpen: Bool { day?.window.open ?? false }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(RollDay.self, "/api/absence-officer") }) { day = value }
    }

    func rollClass(id: String) -> RollClass? {
        classes.first(where: { $0.id == id })
    }

    /// Marks one student. The server answers with the whole class as it is saved, and that answer replaces ours.
    func mark(_ student: RollStudent, as status: String, in rollClass: RollClass) async {
        guard savingID == nil, student.status != status else { return }
        savingID = student.id
        defer { savingID = nil }
        let body = RollSet(studentId: student.id, status: status)
        if let answer = await run(asAction: true, { try await api.post(RollWrite.self, "/api/absence-officer", body: body) }) {
            apply(answer, to: rollClass)
        }
    }

    /// Closes the class: every student not marked yet becomes present.
    func settle(_ rollClass: RollClass) async {
        guard !settling else { return }
        settling = true
        defer { settling = false }
        let body = RollSettle(grade: rollClass.grade, classroom: rollClass.classroom)
        if let answer = await run(asAction: true, { try await api.post(RollWrite.self, "/api/absence-officer", body: body) }) {
            apply(answer, to: rollClass)
        }
    }

    func apply(_ answer: RollWrite, to rollClass: RollClass) {
        guard let current = day else { return }
        let classes = current.classes.map { entry -> RollClass in
            guard entry.id == rollClass.id else { return entry }
            return RollClass(grade: entry.grade, classroom: entry.classroom, revision: answer.revision ?? entry.revision, students: answer.students)
        }
        day = RollDay(day: current.day, window: current.window, officer: current.officer, school: current.school, classes: classes, counts: AbsenceStore.counts(of: classes))
    }

    static func counts(of classes: [RollClass]) -> RollCounts {
        var absent = 0, present = 0, late = 0, unmarked = 0
        for entry in classes {
            for student in entry.students {
                switch student.status {
                case "absent": absent += 1
                case "present": present += 1
                case "late": late += 1
                default: unmarked += 1
                }
            }
        }
        return RollCounts(absent: absent, present: present, late: late, unmarked: unmarked)
    }
}
