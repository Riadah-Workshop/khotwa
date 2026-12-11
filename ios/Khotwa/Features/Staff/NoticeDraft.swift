import Foundation

/// The notice being written: who it goes to, the kind, the title and the text. A plain value so the rules can be tested without a screen.
/// The website's app/inbox/student-composer.tsx is the source.
struct NoticeDraft: Equatable {
    var picked: Set<String> = []
    var query = ""
    var grade = ""
    var classroom = ""
    var category = "general"
    var important = false
    private(set) var title: String
    private(set) var titleSuggested = true
    private(set) var body = ""

    init(arabic: Bool) {
        title = NoticeKinds.suggestedTitle("general", arabic: arabic)
    }

    /// The kind changes; the suggested title follows it until Student Affairs writes his own.
    mutating func choose(category value: String, arabic: Bool) {
        category = value
        if titleSuggested || title.trimmed.isEmpty {
            title = NoticeKinds.suggestedTitle(value, arabic: arabic)
            titleSuggested = true
        }
    }

    mutating func write(title value: String) {
        title = String(value.prefix(NoticeKinds.titleMax))
        titleSuggested = false
    }

    mutating func write(body value: String) {
        body = String(value.prefix(NoticeKinds.bodyMax))
    }

    mutating func toggle(_ id: String) {
        if picked.contains(id) { picked.remove(id) } else { picked.insert(id) }
    }

    mutating func pick(_ students: [StaffStudent]) {
        picked.formUnion(students.map { $0.id })
    }

    mutating func clearPicked() { picked = [] }

    /// A new grade resets the class (the classes belong to a grade).
    mutating func choose(grade value: String) {
        grade = value
        classroom = ""
    }

    var tooMany: Bool { picked.count > NoticeKinds.studentsMax }

    var ready: Bool {
        !picked.isEmpty && !tooMany && NoticeKinds.titleReady(title) && NoticeKinds.bodyReady(body)
    }

    var priority: String { important ? "important" : "normal" }

    /// After a send that reached someone: the people, the text and the flag are cleared; the kind and title stay.
    mutating func sentSomething() {
        picked = []
        body = ""
        important = false
    }

    /// The ids in a fixed order, so the same choice always makes the same request.
    var ids: [String] { picked.sorted() }
}
