import Foundation

/// The manager's report as a CSV file (the same rows as the website's «تصدير CSV», app/manager/manager-logic.ts buildReportCsv, plus the months and
/// the Student Affairs tasks) and as a short text for the share sheet.
enum ManagerReportCSV {
    enum Value: Equatable {
        case text(String)
        case number(Int)
        case blank
    }

    /// One cell. A text that starts with = + - @ (or a tab or carriage return) would be run as a formula by Excel, so it gets an apostrophe in front.
    static func render(_ value: Value) -> String {
        switch value {
        case .number(let number):
            return "\"\(number)\""
        case .blank:
            return "\"\""
        case .text(let text):
            var safe = text
            if let first = safe.unicodeScalars.first, "=+-@\t\r".unicodeScalars.contains(first) { safe = "'" + safe }
            return "\"" + safe.replacingOccurrences(of: "\"", with: "\"\"") + "\""
        }
    }

    private static func optional(_ number: Int?) -> Value {
        number.map { Value.number($0) } ?? .blank
    }

    static func rows(_ overview: ManagerOverview, _ lang: LanguageStore) -> [[Value]] {
        func t(_ ar: String, _ en: String) -> Value { .text(lang.t(ar, en)) }
        var rows: [[Value]] = [
            [t("المدرسة", "School"), .text(overview.schoolName)],
            [t("من تاريخ", "From"), .text(overview.from)],
            [t("إلى تاريخ", "To"), .text(overview.to)],
            [t("الطلاب النشطون", "Active students"), .number(overview.students)],
            [t("حالات قيد المتابعة", "Open follow-ups"), .number(overview.openFollowups)],
            [],
            [t("القسم", "Section"), t("البند", "Label"), t("العدد", "Count")],
        ]
        for item in overview.grades { rows.append([t("الطلاب حسب الصف", "Grades"), .text(item.name), .number(item.value)]) }
        for item in overview.attendance { rows.append([t("الحضور والغياب", "Attendance"), .text(AttendanceStyle.label(item.name, lang)), .number(item.value)]) }
        for item in overview.categories { rows.append([t("الحالات حسب النوع", "Case type"), .text(item.name), .number(item.value)]) }
        for item in overview.trend { rows.append([t("الحالات شهريًا", "Monthly cases"), .text(item.month), .number(item.value)]) }
        if let months = overview.monthly, !months.isEmpty {
            rows.append([])
            rows.append([
                t("الشهر", "Month"), t("الحالات", "Cases"), t("تغير الحالات %", "Cases change %"), t("نسبة الحضور %", "Attendance rate %"),
                t("تغير الحضور (نقاط)", "Attendance change (points)"), t("نسبة الغياب %", "Absence rate %"), t("تغير الغياب (نقاط)", "Absence change (points)"),
            ])
            for month in months {
                rows.append([.text(month.month), .number(month.cases), optional(month.casesChange), optional(month.attendanceRate), optional(month.attendancePoints), optional(month.absenceRate), optional(month.absencePoints)])
            }
        }
        if let tasks = overview.studentAffairs?.tasks, !tasks.isEmpty {
            rows.append([])
            rows.append([t("مهمة وكيل الشؤون", "Student Affairs task"), t("الإجمالي", "Total"), t("المنجز", "Done"), t("النسبة %", "Rate %"), t("الإجمالي قبلها", "Total before"), t("تغير العدد %", "Volume change %")])
            for task in tasks {
                rows.append([.text(ManagerInsights.taskLabel(task.key, lang)), .number(task.total), optional(task.done), optional(task.rate), .number(task.previousTotal), optional(task.change)])
            }
        }
        return rows
    }

    /// The file's text: a byte-order mark so Excel reads Arabic, then the rows joined by CRLF.
    static func make(_ overview: ManagerOverview, _ lang: LanguageStore) -> String {
        "\u{FEFF}" + rows(overview, lang).map { $0.map(render).joined(separator: ",") }.joined(separator: "\r\n")
    }

    static func fileName(_ overview: ManagerOverview) -> String {
        "khotwa-manager-report-\(overview.from)-\(overview.to).csv"
    }

    /// Writes the file to the temporary folder for the share sheet; nil when it could not be written.
    static func write(_ overview: ManagerOverview, _ lang: LanguageStore) -> URL? {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(fileName(overview))
        do {
            try Data(make(overview, lang).utf8).write(to: url, options: .atomic)
            return url
        } catch {
            return nil
        }
    }
}

enum ManagerReportText {
    /// A few lines for the share sheet: the school, the period, the main figures, the latest month against the one before it, and the Student Affairs work.
    static func make(_ overview: ManagerOverview, _ lang: LanguageStore) -> String {
        var lines: [String] = []
        lines.append(overview.schoolName + " — " + lang.t("تقرير مدير المدرسة", "School manager report"))
        lines.append(DateText.medium(overview.from, lang.language) + " – " + DateText.medium(overview.to, lang.language))
        lines.append("")
        lines.append(lang.t("الطلاب النشطون", "Active students") + ": " + String(overview.students))
        if let percent = ManagerFigures.attendancePercent(overview.attendance) {
            lines.append(lang.t("نسبة الحضور", "Attendance rate") + ": " + String(percent) + "%")
        }
        lines.append(lang.t("حالات الغياب", "Absences") + ": " + String(ManagerFigures.count(overview.attendance, "absent")))
        lines.append(lang.t("متابعات مفتوحة", "Open follow-ups") + ": " + String(overview.openFollowups))
        if let month = overview.monthly?.last {
            lines.append("")
            lines.append(DateText.month(month.month, lang.language) + ": " + lang.t("الحالات", "Cases") + " " + String(month.cases) + " (" + ManagerInsights.changeText(month.casesChange) + ")")
            if let rate = month.attendanceRate {
                lines.append(lang.t("نسبة الحضور", "Attendance rate") + ": " + String(rate) + "% (" + ManagerInsights.changeText(month.attendancePoints, unit: " " + lang.t("نقطة", "pts")) + ")")
            }
        }
        if let tasks = overview.studentAffairs?.tasks, !tasks.isEmpty {
            lines.append("")
            lines.append(lang.t("عمل وكيل شؤون الطلاب", "Student Affairs work") + ":")
            for task in tasks {
                var line = "• " + ManagerInsights.taskLabel(task.key, lang) + ": "
                if let done = task.done, let rate = task.rate {
                    line += String(done) + " / " + String(task.total) + " (" + String(rate) + "%)"
                } else {
                    line += String(task.total)
                }
                lines.append(line)
            }
        }
        return lines.joined(separator: "\n")
    }
}
