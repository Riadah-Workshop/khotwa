import Foundation

/// The report as plain text for the share sheet: the figures, the notes, the classes and (a detailed report) the students who missed most.
enum ReportShare {
    static let classLines = 10
    static let studentLines = 10

    private static func clean(_ text: String) -> String {
        text.replacingOccurrences(of: "\u{2066}", with: "").replacingOccurrences(of: "\u{2069}", with: "")
    }

    private static func rate(_ value: Double?) -> String {
        guard let found = value else { return "—" }
        return ReportLogic.number(found) + "%"
    }

    static func text(school: String, period: ReportPeriod, scope: String, brief: Bool, summary: ReportSummary, report: ReportData, _ lang: LanguageStore) -> String {
        let arabic = lang.language.isArabic
        let totals = summary.totals
        var lines: [String] = []
        let heading: String = lang.t("تقرير الحضور والغياب", "Attendance and absence report")
        lines.append(school.isEmpty ? heading : heading + " — " + school)
        let range = ReportLogic.formatRange(period.from, period.to)
        let periodText: String = arabic ? period.label.ar + " · " + range.ar : period.label.en + " · " + range.en
        lines.append(periodText)
        lines.append(scope + (brief ? lang.t(" (مختصر)", " (brief)") : ""))
        lines.append("")
        lines.append(lang.t("نسبة الحضور", "Attendance rate") + ": " + rate(totals.attendanceRate) + " (" + String(totals.recorded) + " " + lang.t("يوم طالب مرصود", "student-days recorded") + ")")
        lines.append(lang.t("نسبة الغياب", "Absence rate") + ": " + rate(totals.absenceRate) + " (" + String(totals.absent) + " " + lang.t("يوم غياب", "days of absence") + ")")
        lines.append(lang.t("حضر متأخراً", "Came late") + ": " + String(totals.late) + " (" + rate(totals.lateRate) + ")")
        lines.append(lang.t("طلاب غابوا مرة على الأقل", "Students absent at least once") + ": " + String(summary.studentsWithAbsence) + " / " + String(summary.studentsRecorded))
        lines.append(lang.t("أيام دراسية مرصودة", "School days recorded") + ": " + String(summary.schoolDays))
        if !summary.notes.isEmpty {
            lines.append("")
            lines.append(lang.t("ملاحظات على الأرقام", "Notes on the numbers") + ":")
            for note in summary.notes { lines.append("• " + clean(arabic ? note.text.ar : note.text.en)) }
        }
        let ranked = ReportLogic.rank(summary.classes, by: .absenceRate).prefix(classLines)
        if !ranked.isEmpty {
            lines.append("")
            lines.append(lang.t("الفصول (الأعلى غياباً أولاً)", "Classes (highest absence first)") + ":")
            for item in ranked {
                let name: String = item.row.grade + " / " + item.row.classroom
                lines.append("• " + name + ": " + rate(item.totals.absenceRate) + " — " + lang.t("غائب", "Absent") + " " + String(item.row.absent))
            }
        }
        if !brief, let students = report.students, !students.isEmpty {
            let worst = ReportLogic.sortStudents(students, by: .absent).filter { $0.absent > 0 }.prefix(studentLines)
            if !worst.isEmpty {
                lines.append("")
                lines.append(lang.t("الطلاب الأكثر غياباً", "Students with most absence") + ":")
                for student in worst {
                    let place: String = student.grade + " / " + student.classroom
                    lines.append("• " + student.name + " (" + place + "): " + lang.t("غائب", "Absent") + " " + String(student.absent) + " • " + lang.t("متأخر", "Late") + " " + String(student.late))
                }
            }
        }
        return lines.joined(separator: "\n")
    }
}
