import SwiftUI

/// The student report on the phone, in the order of Madrasati's: the school and the child, the summary of how he is doing, the general figures, the
/// shares of positive and negative records and of attendance, the log with its dates, the school's notes, attendance and absence, the signatures.
/// The figures come from the server (lib/student-report-card.ts); nothing is worked out here.
struct StudentReportView: View {
    @EnvironmentObject private var lang: LanguageStore
    let card: StudentReportCard

    private func t(_ word: ReportText) -> String { StudentReportWords.text(word, lang) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            head
            summary
            statistics
            shares
            if let previous = card.previous { comparison(previous) }
            behaviourLog
            schoolNotes
            attendance
            signatures
            if card.isParentCopy {
                Text(lang.t("لا تُعرض هنا التفاصيل التي يكتبها الموظفون بأيديهم؛ للاستفسار تواصل مع وكيل شؤون الطلاب.", "What staff wrote by hand is not shown here; ask the Student Affairs agent if you want to know more."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
        }
    }

    // MARK: Head

    private var head: some View {
        let place: String = card.student.grade + " • " + card.student.classroom
        let from: String = card.period.fromHijri.isEmpty ? card.period.from : card.period.fromHijri
        let to: String = card.period.toHijri.isEmpty ? card.period.to : card.period.toHijri
        let clock: String = StudentReportWords.clock(card.issued.time, lang)
        let issuedClock: String = clock.isEmpty ? "" : " " + clock
        let issued: String = card.issued.hijri + issuedClock
        return VStack(alignment: .leading, spacing: 10) {
            Text(card.school).font(.footnote.weight(.semibold)).foregroundColor(.secondary)
            Text(lang.t("تقرير الطالب", "Student report")).font(.title3.weight(.bold))
            HStack(spacing: 12) {
                Avatar(name: card.student.name, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(card.student.name).font(.headline)
                    Text(place).font(.footnote).foregroundColor(.secondary)
                }
            }
            Divider()
            fact(lang.t("الفترة", "Period"), t(card.period.label))
            Text("\(from) → \(to) \(lang.t("هـ", "AH"))")
                .font(.caption)
                .foregroundColor(.secondary)
                .environment(\.layoutDirection, .leftToRight)
            fact(lang.t("تاريخ الإصدار", "Issued"), issued + " " + lang.t("هـ", "AH"))
        }
        .card()
    }

    private func fact(_ title: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.subheadline).foregroundColor(.secondary)
            Spacer()
            Text(value).font(.subheadline.weight(.semibold)).multilineTextAlignment(.trailing)
        }
    }

    // MARK: Summary and figures

    private var summary: some View {
        let tone: Tone = StudentReportWords.levelTone(card.summary.level)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: StudentReportWords.levelIcon(card.summary.level)).foregroundColor(tone.ink).font(.title3)
                Text(t(card.summary.text)).font(.subheadline.weight(.semibold)).foregroundColor(tone.ink)
            }
            ForEach(Array(card.summary.reasons.enumerated()), id: \.offset) { _, reason in
                Text("• " + t(reason)).font(.footnote).foregroundColor(.secondary)
            }
            if let last = card.indicators.lastRecord {
                let hijri: String = last.hijri.isEmpty ? "" : " • " + last.hijri
                fact(lang.t("آخر سجل", "Last record"), DateText.medium(last.day, lang.language) + hijri)
            }
            if let top = card.indicators.mostFrequent {
                fact(lang.t("أكثر سجل تكرارًا", "Most repeated record"), "\(t(top.label)) (\(top.count))")
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone.soft)
        .clipShape(RoundedRectangle(cornerRadius: Brand.radius, style: .continuous))
    }

    private var statistics: some View {
        let columns: [GridItem] = Array(repeating: GridItem(.flexible(), spacing: 8), count: 3)
        let stats: StudentReportStats = card.stats
        return VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("الإحصاءات العامة", "General statistics"))
            LazyVGrid(columns: columns, spacing: 8) {
                StatTile(value: String(stats.records), label: lang.t("عدد السجلات", "Records"), tone: .blue)
                StatTile(value: String(stats.positive), label: lang.t("سلوك إيجابي", "Positive behaviour"), tone: .green)
                StatTile(value: String(stats.negative), label: lang.t("مخالفات سلوكية", "Behaviour violations"), tone: .red)
                StatTile(value: String(stats.warnings), label: lang.t("حالات تأخر", "Lateness cases"), tone: .amber)
                StatTile(value: String(stats.daysWithRecords), label: lang.t("أيام فيها سجلات", "Days with records"), tone: .teal)
                StatTile(value: String(stats.leaves), label: lang.t("أيام الاستئذان", "Leave days"), tone: .violet)
            }
        }
    }

    private var shares: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("التحليل البياني", "Charts"))
            HStack(alignment: .top, spacing: 8) {
                StudentReportRing(value: card.indicators.positivePct, label: lang.t("السلوك الإيجابي", "Positive behaviour"), tone: .green)
                StudentReportRing(value: card.indicators.negativePct, label: lang.t("المخالفات السلوكية", "Violations"), tone: .red)
                StudentReportRing(value: card.indicators.attendancePct, label: lang.t("الحضور", "Attendance"), tone: .blue)
            }
            Text(lang.t("نسبتا السلوك الإيجابي والمخالفات من سجلات السلوك فقط؛ والحضور من الأيام المسجلة.", "The behaviour shares come from the behaviour records only; attendance from the recorded school days."))
                .font(.caption)
                .foregroundColor(.secondary)
        }
        .card()
    }

    private func comparison(_ previous: StudentReportPrevious) -> some View {
        var parts: [String] = []
        if let before = previous.attendancePct, let now = card.indicators.attendancePct {
            let word: String = lang.t("الحضور ", "Attendance ")
            var line: String = "\(word)\(StudentReportWords.percent(before)) ← \(StudentReportWords.percent(now))"
            if let change = previous.attendanceChange, change != 0 {
                let sign: String = change > 0 ? "+" : ""
                let amount: String = change.rounded() == change ? String(Int(change)) : String(format: "%.1f", change)
                let unit: String = lang.t("نقطة", "points")
                line += " (\(sign)\(amount) \(unit))"
            }
            parts.append(line)
        }
        let positive: String = lang.t("إيجابي ", "Positive ")
        let violations: String = lang.t("مخالفات ", "Violations ")
        parts.append("\(positive)\(previous.positive) → \(card.stats.positive)")
        parts.append("\(violations)\(previous.negative) → \(card.stats.negative)")
        return VStack(alignment: .leading, spacing: 6) {
            Text(lang.t("مقارنة بـ ", "Compared with ") + t(previous.label)).font(.subheadline.weight(.semibold))
            ForEach(Array(parts.enumerated()), id: \.offset) { _, line in
                Text(line).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }

    // MARK: The log and the notes

    private var behaviourLog: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("سجل السلوك", "Behaviour log"), detail: String(card.log.count))
            if card.log.isEmpty {
                Text(lang.t("لا توجد سجلات سلوكية في هذه الفترة.", "No behaviour records in this period.")).font(.subheadline).foregroundColor(.secondary)
            } else {
                ForEach(card.log) { row in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Pill(text: t(row.label), tone: row.tone.tone)
                            Spacer()
                            Text(String(row.count) + " " + lang.t("مرة", "time(s)")).font(.footnote).foregroundColor(.secondary)
                        }
                        StudentReportDayChips(days: row.days)
                    }
                    if row.id != card.log.last?.id { Divider() }
                }
            }
        }
        .card()
    }

    private var schoolNotes: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("ملاحظات المدرسة", "The school's notes"), detail: String(card.notes.count))
            if card.notes.isEmpty {
                Text(lang.t("لا توجد ملاحظات في هذه الفترة.", "No notes in this period.")).font(.subheadline).foregroundColor(.secondary)
            } else {
                ForEach(Array(card.notes.enumerated()), id: \.offset) { index, note in
                    noteRow(note)
                    if index < card.notes.count - 1 { Divider() }
                }
            }
        }
        .card()
    }

    private func noteRow(_ note: StudentReportNote) -> some View {
        let clock: String = StudentReportWords.clock(note.time, lang)
        let when: String = DateText.medium(note.day, lang.language) + (clock.isEmpty ? "" : " • " + clock)
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Pill(text: t(note.label), tone: note.tone.tone)
                Spacer()
                Text(when).font(.caption).foregroundColor(.secondary)
            }
            if !note.hijri.isEmpty {
                Text(note.hijri + " " + lang.t("هـ", "AH")).font(.caption2).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
            }
            if let text = note.text {
                Text(t(text)).font(.subheadline)
            }
        }
    }

    // MARK: Attendance

    private var attendance: some View {
        let data: StudentReportAttendance = card.attendance
        let columns: [GridItem] = Array(repeating: GridItem(.flexible(), spacing: 8), count: 3)
        let groups: [StudentReportGroup] = StudentReportWords.statusOrder.compactMap { status in data.groups.first(where: { $0.status == status }) }
        return VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("الحضور والغياب", "Attendance and absence"), detail: lang.t("الأيام المسجلة ", "Recorded days ") + String(data.recorded))
            LazyVGrid(columns: columns, spacing: 8) {
                StatTile(value: String(data.present), label: StudentReportWords.status("present", lang), tone: .green)
                StatTile(value: String(data.late), label: StudentReportWords.status("late", lang), tone: .amber)
                StatTile(value: String(data.absent), label: StudentReportWords.status("absent", lang), tone: .red)
                StatTile(value: String(data.excused), label: StudentReportWords.status("excused", lang), tone: .blue)
                StatTile(value: String(data.leaves), label: StudentReportWords.status("leave", lang), tone: .violet)
            }
            ForEach(groups) { group in
                if group.status != "present", !group.days.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Pill(text: StudentReportWords.status(group.status, lang) + " (" + String(group.count) + ")", tone: StudentReportWords.statusTone(group.status).tone)
                        StudentReportDayChips(days: group.days)
                    }
                }
            }
            Text(lang.t("تفصيل الحالات", "Day by day")).font(.subheadline.weight(.semibold)).padding(.top, 4)
            if data.detail.isEmpty {
                Text(lang.t("لا توجد أيام غياب أو تأخر أو استئذان في هذه الفترة.", "No absent, late or leave days in this period.")).font(.footnote).foregroundColor(.secondary)
            } else {
                ForEach(Array(data.detail.enumerated()), id: \.offset) { index, row in
                    detailRow(row)
                    if index < data.detail.count - 1 { Divider() }
                }
            }
        }
        .card()
    }

    private func detailRow(_ row: StudentReportDetail) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(DateText.long(row.day, lang.language)).font(.subheadline)
                Spacer()
                Pill(text: StudentReportWords.status(row.status, lang), tone: StudentReportWords.statusTone(row.status).tone)
            }
            if !row.hijri.isEmpty {
                Text(row.hijri + " " + lang.t("هـ", "AH")).font(.caption2).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
            }
            if let note = row.note {
                Text(t(note)).font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    // MARK: Signatures

    private var signatures: some View {
        HStack(alignment: .top, spacing: 12) {
            signature(lang.t("وكيل شؤون الطلاب", "Student Affairs agent"), card.signatures.deputy)
            signature(lang.t("مدير المدرسة", "School principal"), card.signatures.principal)
        }
        .card()
    }

    private func signature(_ title: String, _ name: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.footnote).foregroundColor(.secondary)
            Text(name.isEmpty ? "—" : name).font(.subheadline.weight(.semibold))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A ring with the share in its middle and what it is under it.
struct StudentReportRing: View {
    let value: Double?
    let label: String
    let tone: Tone

    var body: some View {
        let fraction: CGFloat = CGFloat(max(0, min(100, value ?? 0)) / 100)
        return VStack(spacing: 6) {
            ZStack {
                Circle().stroke(tone.soft, lineWidth: 10)
                Circle()
                    .trim(from: 0, to: fraction)
                    .stroke(tone.ink, style: StrokeStyle(lineWidth: 10, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text(StudentReportWords.percent(value)).font(.subheadline.weight(.bold)).foregroundColor(tone.ink)
            }
            .frame(width: 78, height: 78)
            .environment(\.layoutDirection, .leftToRight)
            Text(label).font(.caption).foregroundColor(.secondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label + " " + StudentReportWords.percent(value))
    }
}

/// The days a record or a state was seen on, each with its Hijri date under it (as Madrasati writes them).
struct StudentReportDayChips: View {
    @EnvironmentObject private var lang: LanguageStore
    let days: [StudentReportDay]

    var body: some View {
        let columns: [GridItem] = [GridItem(.adaptive(minimum: 84), spacing: 6, alignment: .leading)]
        return LazyVGrid(columns: columns, alignment: .leading, spacing: 6) {
            ForEach(Array(days.enumerated()), id: \.offset) { _, day in
                VStack(spacing: 1) {
                    Text(DateText.short(day.day, lang.language)).font(.caption.weight(.semibold))
                    if !day.hijri.isEmpty {
                        Text(day.hijri).font(.caption2).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .frame(maxWidth: .infinity)
                .background(Color(.tertiarySystemFill))
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
        }
    }
}
