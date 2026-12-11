import Foundation

/// What is being written in the «attendance round» screen: which class and day, every student's mark, and whether it was saved.
/// The data itself stays in StaffStore; this keeps the unsaved draft, as the website's panel does.
@MainActor
final class RoundModel: ObservableObject {
    @Published var date = DateText.today()
    @Published var grade = ""
    @Published var classroom = ""
    @Published private(set) var draft: [String: RoundMark] = [:]
    @Published private(set) var dirty = false
    @Published var search = ""
    @Published var absentsOnly = false
    /// The revision of the round when the draft was loaded: a save quotes it, and a different one later means a colleague saved first.
    @Published private(set) var baseRevision = 0
    private var loadedKey = ""

    var key: String { AttendanceLogic.roundID(date, grade, classroom) }

    /// First visit: the first grade and its first class. Later: keeps a choice that still exists, otherwise falls back.
    func ensureSelection(_ data: StaffData) {
        let grades = AttendanceLogic.grades(data)
        if !grades.contains(grade) { grade = grades.first ?? "" }
        let classes = AttendanceLogic.classrooms(data, grade: grade, date: date)
        if !classes.contains(classroom) { classroom = classes.first ?? "" }
    }

    func roster(_ data: StaffData) -> [RosterEntry] {
        AttendanceLogic.roster(data, date: date, grade: grade, classroom: classroom)
    }

    func round(_ data: StaffData) -> StaffRound? {
        AttendanceLogic.round(data, date: date, grade: grade, classroom: classroom)
    }

    /// The website's rule: the draft follows the saved data unless there are unsaved changes in the class being shown.
    func sync(_ data: StaffData) {
        ensureSelection(data)
        if key != loadedKey || !dirty { reload(data) }
    }

    /// Throws away the draft and shows what is saved.
    func reload(_ data: StaffData) {
        let list = roster(data)
        let rows = AttendanceLogic.saved(data, roundID: key)
        draft = AttendanceLogic.startingDraft(roster: list, saved: rows)
        loadedKey = key
        baseRevision = round(data)?.revision ?? 0
        dirty = false
    }

    /// Someone else saved this class after the draft was loaded.
    func changedElsewhere(_ data: StaffData) -> Bool {
        loadedKey == key && (round(data)?.revision ?? 0) != baseRevision
    }

    func isOutdated(_ data: StaffData, today: String = DateText.today()) -> Bool {
        AttendanceLogic.isOutdated(data, date: date, grade: grade, classroom: classroom, today: today)
    }

    func counts(_ roster: [RosterEntry]) -> AttendanceLogic.Counts {
        AttendanceLogic.counts(roster: roster, draft: draft)
    }

    func status(of id: String) -> String { draft[id]?.status ?? "present" }
    func notes(of id: String) -> String { draft[id]?.notes ?? "" }

    func mark(_ id: String, _ status: String) {
        guard draft[id]?.status != status else { return }
        draft[id] = RoundMark(status: status, notes: notes(of: id))
        dirty = true
    }

    func setNotes(_ id: String, _ text: String) {
        draft[id] = RoundMark(status: status(of: id), notes: String(text.prefix(1000)))
        dirty = true
    }

    /// «Everybody present»: clears the absences in the draft; those marked late stay late.
    func allPresent(_ data: StaffData) {
        for student in roster(data) {
            draft[student.id] = RoundMark(status: status(of: student.id) == "late" ? "late" : "present", notes: notes(of: student.id))
        }
        dirty = true
    }

    func payload(_ data: StaffData) -> RoundPayload {
        AttendanceLogic.payload(date: date, grade: grade, classroom: classroom, revision: baseRevision, roster: roster(data), draft: draft)
    }

    /// The students to list: by the search words and the «absent only» switch.
    func visible(_ roster: [RosterEntry]) -> [RosterEntry] {
        let words = search.trimmed.split(separator: " ").map(String.init)
        return roster.filter { student in
            if absentsOnly && status(of: student.id) != "absent" { return false }
            return words.allSatisfy { student.name.localizedStandardContains($0) }
        }
    }

    /// Moves to another day, grade or class, dropping the draft (the screen asks first when it has unsaved changes).
    func move(date newDate: String? = nil, grade newGrade: String? = nil, classroom newClass: String? = nil, _ data: StaffData) {
        if let newDate = newDate { date = newDate }
        if let newGrade = newGrade, newGrade != grade {
            grade = newGrade
            classroom = ""
        }
        if let newClass = newClass { classroom = newClass }
        search = ""
        absentsOnly = false
        dirty = false
        ensureSelection(data)
        reload(data)
    }
}
