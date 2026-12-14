package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.LanguageStore
import com.riadah.khotwa.core.ReportData

/** The report as plain text for the share sheet: the figures, the notes, the classes and (a detailed report) the students who missed most. */
object ReportShare {
    const val classLines = 10
    const val studentLines = 10

    private fun clean(text: String): String = text.replace("\u2066", "").replace("\u2069", "")

    private fun rate(value: Double?): String {
        val found = value ?: return "—"
        return ReportLogic.number(found) + "%"
    }

    fun text(
        school: String,
        period: ReportPeriod,
        scope: String,
        brief: Boolean,
        summary: ReportSummary,
        report: ReportData,
        lang: LanguageStore,
    ): String {
        val arabic = lang.language.isArabic
        val totals = summary.totals
        val lines = mutableListOf<String>()
        val heading = lang.t("تقرير الحضور والغياب", "Attendance and absence report")
        lines.add(if (school.isEmpty()) heading else "$heading — $school")
        val range = ReportLogic.formatRange(period.from, period.to)
        lines.add(if (arabic) period.label.ar + " · " + range.ar else period.label.en + " · " + range.en)
        lines.add(scope + (if (brief) lang.t(" (مختصر)", " (brief)") else ""))
        lines.add("")
        lines.add(lang.t("نسبة الحضور", "Attendance rate") + ": " + rate(totals.attendanceRate) + " (" + totals.recorded + " " + lang.t("يوم طالب مرصود", "student-days recorded") + ")")
        lines.add(lang.t("نسبة الغياب", "Absence rate") + ": " + rate(totals.absenceRate) + " (" + totals.absent + " " + lang.t("يوم غياب", "days of absence") + ")")
        lines.add(lang.t("حضر متأخراً", "Came late") + ": " + totals.late + " (" + rate(totals.lateRate) + ")")
        lines.add(lang.t("طلاب غابوا مرة على الأقل", "Students absent at least once") + ": " + summary.studentsWithAbsence + " / " + summary.studentsRecorded)
        lines.add(lang.t("أيام دراسية مرصودة", "School days recorded") + ": " + summary.schoolDays)
        if (summary.notes.isNotEmpty()) {
            lines.add("")
            lines.add(lang.t("ملاحظات على الأرقام", "Notes on the numbers") + ":")
            for (note in summary.notes) lines.add("• " + clean(if (arabic) note.text.ar else note.text.en))
        }
        val ranked = ReportLogic.rank(summary.classes, RankBy.ABSENCE_RATE).take(classLines)
        if (ranked.isNotEmpty()) {
            lines.add("")
            lines.add(lang.t("الفصول (الأعلى غياباً أولاً)", "Classes (highest absence first)") + ":")
            for (item in ranked) {
                val name = item.row.grade + " / " + item.row.classroom
                lines.add("• " + name + ": " + rate(item.totals.absenceRate) + " — " + lang.t("غائب", "Absent") + " " + item.row.absent)
            }
        }
        val students = report.students
        if (!brief && !students.isNullOrEmpty()) {
            val worst = ReportLogic.sortStudents(students, StudentSort.ABSENT).filter { it.absent > 0 }.take(studentLines)
            if (worst.isNotEmpty()) {
                lines.add("")
                lines.add(lang.t("الطلاب الأكثر غياباً", "Students with most absence") + ":")
                for (student in worst) {
                    val place = student.grade + " / " + student.classroom
                    lines.add("• " + student.name + " (" + place + "): " + lang.t("غائب", "Absent") + " " + student.absent + " • " + lang.t("متأخر", "Late") + " " + student.late)
                }
            }
        }
        return lines.joinToString("\n")
    }
}
