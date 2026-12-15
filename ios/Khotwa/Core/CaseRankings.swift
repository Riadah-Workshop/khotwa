import Foundation

/// «ترتيب الطلاب حسب نوع الحالة»: one list per kind of case, the students with the most cases of that kind first. The rules are the website's
/// (`lib/repeated-cases.ts` and `lib/honor-candidates.ts`) and are compared with them by the contract test.
struct RankedStudent: Equatable, Identifiable {
    let student: StaffStudent
    let count: Int
    /// The time of the newest case of the kind, as the server wrote it.
    let lastCase: String
    var id: String { student.id }
}

struct CaseRanking: Equatable, Identifiable {
    let type: String
    let arabic: String
    let english: String
    /// Whether the website offers a notice to the parent from this list.
    let notify: Bool
    var id: String { type }
}

enum CaseRankings {
    /// The nine lists, in the website's order. «استدعاء ولي الأمر» is not a kind of its own: it gathers the old summons records and the parent
    /// visits that were a documented summons.
    static let all: [CaseRanking] = [
        CaseRanking(type: "الاستئذان", arabic: "الأكثر استئذانًا", english: "Most early leaves", notify: true),
        CaseRanking(type: "التأخر الصباحي", arabic: "الأكثر تأخرًا صباحيًا", english: "Most morning lateness", notify: true),
        CaseRanking(type: "التأخر عن دخول الحصة", arabic: "الأكثر تأخرًا عن الحصة", english: "Most lateness to lessons", notify: true),
        CaseRanking(type: "المخالفات السلوكية", arabic: "الأكثر مخالفات سلوكية", english: "Most behaviour violations", notify: true),
        CaseRanking(type: "التواصل مع ولي الأمر", arabic: "الأكثر تواصلًا مع ولي الأمر", english: "Most parent contacts", notify: true),
        CaseRanking(type: "استدعاء ولي الأمر", arabic: "الأكثر استدعاءً لولي الأمر", english: "Most parent summons", notify: true),
        CaseRanking(type: "زيارة ولي الأمر", arabic: "الأكثر زيارات لولي الأمر", english: "Most parent visits", notify: false),
        CaseRanking(type: "السلوك الإيجابي", arabic: "الأكثر سلوكًا إيجابيًا", english: "Most positive behaviour", notify: false),
        CaseRanking(type: "الملاحظات", arabic: "الأكثر ملاحظات", english: "Most notes", notify: false),
    ]

    static let summons = "استدعاء ولي الأمر"
    static let visit = "زيارة ولي الأمر"

    /// The kinds that stand in the way of an honour (`blockingTypes` of the website).
    static let blocking: Set<String> = ["التأخر عن دخول الحصة", "التأخر الصباحي", "الاستئذان", "المخالفات السلوكية", "التواصل مع ولي الأمر", "استدعاء ولي الأمر", "استدعاء ولي أمر"]

    static func name(_ ranking: CaseRanking, _ lang: LanguageStore) -> String { lang.t(ranking.arabic, ranking.english) }

    /// The website's `blocksHonor`: a routine parent visit is not a summons; only a documented one counts.
    static func blocksHonor(_ record: StaffCase) -> Bool {
        if record.isDeleted { return false }
        if blocking.contains(record.type) { return true }
        if record.type != visit { return false }
        var reason = ""
        if let text = record.extra, let data = text.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let value = object["visitReason"] as? String {
            reason = value
        }
        return [reason, record.details ?? "", record.action ?? ""].joined(separator: " ").contains("استدعاء")
    }

    /// The list a case belongs to, if any (the website's `rankingCaseType`).
    static func rankingType(_ record: StaffCase) -> String? {
        if record.isDeleted { return nil }
        if record.type == summons || record.type == "استدعاء ولي أمر" || (record.type == visit && blocksHonor(record)) { return summons }
        return all.contains { $0.type == record.type } ? record.type : nil
    }

    /// Arabic letters folded for comparing: أ إ آ become ا, ى becomes ي, the diacritics go, and the case is dropped (the website's `searchKey`).
    static func key(_ text: String) -> String {
        var out = String.UnicodeScalarView()
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x0623, 0x0625, 0x0622: out.append(Unicode.Scalar(0x0627)!)
            case 0x0649: out.append(Unicode.Scalar(0x064A)!)
            case 0x064B...0x065F: continue
            default: out.append(scalar)
            }
        }
        return String(out).lowercased()
    }

    /// The students of one list (the website's `studentsByCaseType`): active students in the chosen grade and class whose name holds what was typed,
    /// with at least `threshold` cases of the kind in the period; most cases first, then by name.
    static func students(_ students: [StaffStudent], cases: [StaffCase], type: String, grade: String = "", classroom: String = "", query: String = "", from: String = "", to: String = "", threshold: Int = 1) -> [RankedStudent] {
        var byStudent: [String: [StaffCase]] = [:]
        var seen = Set<String>()
        for record in cases where !seen.contains(record.id) && rankingType(record) == type {
            seen.insert(record.id)
            guard let at = record.occurredAt, !at.isEmpty else { continue }
            let day = DateText.riyadhDay(fromISO: at)
            if (!from.isEmpty && day < from) || (!to.isEmpty && day > to) { continue }
            byStudent[record.studentId, default: []].append(record)
        }
        let least = max(1, threshold)
        let needle = key(query)
        let rows: [RankedStudent] = students.compactMap { student in
            guard (student.active ?? 0) != 0, grade.isEmpty || student.grade == grade, classroom.isEmpty || student.classroom == classroom, needle.isEmpty || key(student.name).contains(needle) else { return nil }
            let records = (byStudent[student.id] ?? []).sorted { ($0.occurredAt ?? "") > ($1.occurredAt ?? "") }
            guard records.count >= least else { return nil }
            return RankedStudent(student: student, count: records.count, lastCase: records.first?.occurredAt ?? "")
        }
        return rows.sorted { a, b in
            if a.count != b.count { return a.count > b.count }
            let byName = BatchCases.arabicOrder(a.student.name, b.student.name)
            if byName != .orderedSame { return byName == .orderedAscending }
            return a.student.id < b.student.id
        }
    }

    /// The website's file of one list: the same columns, with a mark in front of anything a spreadsheet would run.
    static func csv(_ rows: [RankedStudent], type: String, from: String = "", to: String = "") -> String {
        let header = ["الترتيب", "اسم الطالب", "الصف", "الفصل", "نوع الحالة", "عدد الحالات من هذا النوع", "آخر حالة من هذا النوع", "من تاريخ", "إلى تاريخ"]
        var lines = [header.map(quote).joined(separator: ",")]
        for (index, row) in rows.enumerated() {
            let cells = [String(index + 1), row.student.name, row.student.grade, row.student.classroom, type, String(row.count), row.lastCase, from, to]
            lines.append(cells.map(quote).joined(separator: ","))
        }
        return "\u{FEFF}" + lines.joined(separator: "\r\n")
    }

    private static func quote(_ text: String) -> String { VisitRules.csvQuote(text) }
}
