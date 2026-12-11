import Foundation

/// «رسالة جماعية»: pick students, get their parents' numbers without repeats (siblings share one), and a text to copy.
/// The website's lib/group-message.ts is the source; nothing is sent from here.
enum GroupMessage {
    struct Recipient: Equatable {
        let phone: String
        let students: [StaffStudent]
    }

    struct Result: Equatable {
        let selected: [StaffStudent]
        let recipients: [Recipient]
        let missing: [StaffStudent]
        let invalid: [StaffStudent]
        /// Students whose number was already in the list because a brother or sister shares it.
        let duplicates: Int
    }

    static let formats = ["local", "international"]
    static let separators = ["\n", ", ", "; "]
    static let messageMax = 5000

    private static let arabicDigits = Array("٠١٢٣٤٥٦٧٨٩")
    private static let persianDigits = Array("۰۱۲۳۴۵۶۷۸۹")

    private static func westernDigits(_ text: String) -> String {
        var out = ""
        for character in text {
            if let index = arabicDigits.firstIndex(of: character) {
                out.append(Character(String(index)))
            } else if let index = persianDigits.firstIndex(of: character) {
                out.append(Character(String(index)))
            } else {
                out.append(character)
            }
        }
        return out
    }

    private static func isMobile(_ text: String) -> Bool {
        text.count == 10 && text.hasPrefix("05") && text.allSatisfy { $0.isASCII && $0.isNumber }
    }

    private static func isInternationalMobile(_ text: String) -> Bool {
        text.count == 12 && text.hasPrefix("9665") && text.allSatisfy { $0.isASCII && $0.isNumber }
    }

    /// The number in the form WhatsApp and messaging apps need (country code, digits only), or empty when it needs a look.
    static func phone(_ value: String) -> String {
        let raw: String = westernDigits(value.trimmed)
        let phone: String = RepeatedAbsence.phone(raw)
        // An incomplete local Saudi number is not read as a foreign number.
        let cleaned: String = raw.filter { !($0.isWhitespace || "()+.-".contains($0)) }
        let digitsOnly: String = raw.filter { $0.isASCII && $0.isNumber }
        if cleaned.hasPrefix("0") && !cleaned.hasPrefix("00") && !isMobile(digitsOnly) { return "" }
        if phone.hasPrefix("966") && !isInternationalMobile(phone) { return "" }
        return phone
    }

    /// The chosen active students: who can be reached (each number once), who has no number, who has a number that needs a look.
    static func recipients(_ students: [StaffStudent], picked: Set<String>) -> Result {
        let selected: [StaffStudent] = students.filter { ($0.active ?? 1) != 0 && picked.contains($0.id) }
        var order: [String] = []
        var byPhone: [String: [StaffStudent]] = [:]
        var missing: [StaffStudent] = []
        var invalid: [StaffStudent] = []
        for student in selected {
            let number: String = student.phone ?? ""
            if number.trimmed.isEmpty {
                missing.append(student)
                continue
            }
            let phone: String = GroupMessage.phone(number)
            if phone.isEmpty {
                invalid.append(student)
                continue
            }
            if byPhone[phone] == nil { order.append(phone) }
            byPhone[phone, default: []].append(student)
        }
        let list: [Recipient] = order.map { Recipient(phone: $0, students: byPhone[$0] ?? []) }
        let repeated: Int = list.reduce(0) { $0 + $1.students.count - 1 }
        return Result(selected: selected, recipients: list, missing: missing, invalid: invalid, duplicates: repeated)
    }

    /// The numbers as one block of text: `local` writes Saudi mobiles as 05…, everything else (and `international`) as +country code.
    static func numbers(_ recipients: [Recipient], format: String, separator: String) -> String {
        let parts: [String] = recipients.map { entry in
            if format == "local" && isInternationalMobile(entry.phone) { return "0" + String(entry.phone.dropFirst(3)) }
            return "+" + entry.phone
        }
        return parts.joined(separator: separator)
    }

    /// The list on screen: the active students narrowed by grade, class, words, and «only the chosen».
    static func visible(_ students: [StaffStudent], grade: String, classroom: String, query: String, onlyPicked: Bool, picked: Set<String>) -> [StaffStudent] {
        let found: [StaffStudent] = NoticeKinds.shown(students, grade: grade, classroom: classroom, query: query)
        return onlyPicked ? found.filter { picked.contains($0.id) } : found
    }
}
