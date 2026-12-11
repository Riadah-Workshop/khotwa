import Foundation

/// «دليل الطلاب»: adding a student, changing his details, archiving and restoring him.
/// The website's `studentSchema` in app/api/data/route.ts and the student form in app/dashboard.tsx are the source.
enum StudentDirectory {
    static let nameMin = 2
    static let nameMax = 150
    static let gradeMax = 50
    static let classMax = 50
    static let guardianMax = 150
    static let phoneMax = 30
    static let notesMax = 3000

    /// The website's rule for the number: digits, `+`, spaces, brackets and hyphens only (`/^[+\d\s()-]*$/`).
    static func phoneAllowed(_ text: String) -> Bool {
        text.allSatisfy { character in
            if character.isWhitespace || "+()-".contains(character) { return true }
            return character.isASCII && character.isNumber
        }
    }

    /// What is wrong with the student before anything is sent, in the language of the app; nil when it can be saved.
    static func problem(_ draft: StudentDraft, arabic: Bool) -> String? {
        let name = draft.name.trimmed
        if name.count < nameMin || name.count > nameMax {
            return arabic ? "اكتب اسم الطالب (حرفان على الأقل)" : "Enter the student's name (at least 2 letters)"
        }
        if draft.grade.trimmed.isEmpty || draft.classroom.trimmed.isEmpty || draft.grade.trimmed.count > gradeMax || draft.classroom.trimmed.count > classMax {
            return arabic ? "الصف والفصل مطلوبان" : "Grade and class are required"
        }
        let phone = GroupMessage.westernDigits(draft.phone).trimmed
        if phone.count > phoneMax || !phoneAllowed(phone) {
            return arabic ? "رقم ولي الأمر يقبل الأرقام والعلامات + ( ) - فقط" : "The parent's number accepts digits and + ( ) - only"
        }
        if draft.guardian.trimmed.count > guardianMax || draft.notes.trimmed.count > notesMax {
            return arabic ? "النص أطول من المسموح" : "A text is longer than allowed"
        }
        return nil
    }
}

struct StudentPayload: Encodable, Equatable {
    let id: String?
    let name: String
    let grade: String
    let classroom: String
    let guardian: String
    let phone: String
    let notes: String
}

struct ArchivePayload: Encodable, Equatable {
    let id: String
    let active: Bool
}

/// A student being added (no id) or changed.
struct StudentDraft: Equatable, Identifiable {
    var id: String?
    var name = ""
    var grade = ""
    var classroom = ""
    var guardian = ""
    var phone = ""
    var notes = ""

    static let blank = StudentDraft()

    init() {}

    init(student: StaffStudent) {
        id = student.id
        name = student.name
        grade = student.grade
        classroom = student.classroom
        guardian = student.guardian ?? ""
        phone = student.phone ?? ""
        notes = student.notes ?? ""
    }

    /// What is sent: text trimmed, the number with Latin digits (the route reads only those).
    var payload: StudentPayload {
        StudentPayload(id: id, name: name.trimmed, grade: grade.trimmed, classroom: classroom.trimmed, guardian: guardian.trimmed, phone: GroupMessage.westernDigits(phone).trimmed, notes: notes.trimmed)
    }
}
