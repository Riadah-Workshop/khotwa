import Foundation

/// An Excel file made from the report, ready for the share sheet.
struct ReportExportFile: Identifiable, Equatable {
    /// «classes» or «students».
    let id: String
    let url: URL
}

/// The Excel files of an attendance report, the same as the website's «تصدير الفصول» and «تصدير الطلاب» (lib/attendance-stats.ts reportSheets):
/// one file for the classes and, in a detailed report, one for the students. Every cell is text, so nothing is ever run as a formula.
enum ReportExport {
    struct Sheet: Equatable {
        let name: String
        let rows: [[String]]
    }

    private static func cell(_ value: Double?) -> String {
        value.map { ReportLogic.number($0) } ?? ""
    }

    /// The classes sheet, then (a detailed report with students) the students sheet.
    static func sheets(_ report: ReportData, arabic: Bool) -> [Sheet] {
        func t(_ ar: String, _ en: String) -> String { arabic ? ar : en }
        let measures: [String] = [t("حاضر", "Present"), t("متأخر", "Late"), t("غائب", "Absent"), t("نسبة الحضور %", "Attendance %"), t("نسبة الغياب %", "Absence %")]
        let ranked = ReportLogic.rank(ReportLogic.sortedClasses(report.classes), by: .absenceRate)
        var classRows: [[String]] = [[t("الصف", "Grade"), t("الفصل", "Class"), t("الطلاب", "Students")] + measures]
        for item in ranked {
            let row = item.row
            let counts: [String] = [String(row.present), String(row.late), String(row.absent), cell(item.totals.attendanceRate), cell(item.totals.absenceRate)]
            classRows.append([row.grade, row.classroom, String(row.students)] + counts)
        }
        var out: [Sheet] = [Sheet(name: t("الفصول", "Classes"), rows: classRows)]
        if report.mode == "detail", let students = report.students {
            var rows: [[String]] = [[t("الاسم", "Name"), t("الصف", "Grade"), t("الفصل", "Class")] + measures]
            for student in ReportLogic.sortStudents(students, by: .absent) {
                let found = ReportLogic.totals(student)
                let counts: [String] = [String(student.present), String(student.late), String(student.absent), cell(found.attendanceRate), cell(found.absenceRate)]
                rows.append([student.name, student.grade, student.classroom] + counts)
            }
            out.append(Sheet(name: t("الطلاب", "Students"), rows: rows))
        }
        return out
    }

    /// «attendance-detail-2026-12-01_2026-12-11-classes.xlsx» (or «-students», or «summary» for a brief report).
    static func fileName(_ range: ReportRange, mode: String, students: Bool) -> String {
        "attendance-" + (mode == "brief" ? "summary" : "detail") + "-" + range.from + "_" + range.to + (students ? "-students" : "-classes") + ".xlsx"
    }

    /// Writes the files to the temporary folder; a file that could not be written is left out.
    static func write(_ report: ReportData, arabic: Bool) -> [ReportExportFile] {
        var files: [ReportExportFile] = []
        for (index, sheet) in sheets(report, arabic: arabic).enumerated() {
            let data = Xlsx.make(sheet: Xlsx.sheetName(sheet.name), rows: sheet.rows, widths: [], rightToLeft: arabic)
            let name = fileName(report.range, mode: report.mode, students: index == 1)
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            do {
                try data.write(to: url, options: .atomic)
                files.append(ReportExportFile(id: index == 1 ? "students" : "classes", url: url))
            } catch {
                continue
            }
        }
        return files
    }
}
