import SwiftUI
import UIKit

/// The student report as an A4 PDF to print or share: the same parts as the website's printed report (docs/STUDENT-REPORT.md), in black on white whatever
/// the phone's appearance is. Each report starts on a new page; a part (a row of the log, a note, a day of absence) is never cut across two pages.
/// The parts are measured first and then filled into pages, so a long report simply runs onto more pages.
@MainActor
enum StudentReportPDF {
    /// A4 at 72 points to the inch.
    static let pageSize = CGSize(width: 595, height: 842)
    static let margin: CGFloat = 34
    static let footerHeight: CGFloat = 20
    static var contentWidth: CGFloat { pageSize.width - margin * 2 }
    static var contentHeight: CGFloat { pageSize.height - margin * 2 - footerHeight }

    /// Writes the reports to one PDF (one student's, or a whole class's, one after the other) and returns where it is; nil if it could not be written.
    /// `progress` is told how many reports are done, so a class print can show how far it is.
    static func make(_ cards: [StudentReportCard], _ lang: LanguageStore, progress: (Int) -> Void = { _ in }) async -> URL? {
        guard !cards.isEmpty else { return nil }
        let name: String = cards.count == 1 ? "khotwa-student-report.pdf" : "khotwa-class-reports.pdf"
        let url: URL = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        var box = CGRect(origin: .zero, size: pageSize)
        guard let consumer = CGDataConsumer(url: url as CFURL), let context = CGContext(consumer: consumer, mediaBox: &box, nil) else { return nil }
        for (index, card) in cards.enumerated() {
            let pages: [[AnyView]] = paginate(StudentReportPrintParts.parts(card, lang))
            for (number, parts) in pages.enumerated() {
                let footer: String = "\(card.school) • \(card.student.name) • \(number + 1) / \(pages.count)"
                let page = StudentReportPrintPage(parts: parts, footer: footer, layout: lang.language.layoutDirection)
                let renderer = ImageRenderer(content: page)
                renderer.proposedSize = ProposedViewSize(width: pageSize.width, height: pageSize.height)
                renderer.render { _, draw in
                    context.beginPDFPage(nil)
                    draw(context)
                    context.endPDFPage()
                }
            }
            progress(index + 1)
            await Task.yield()
        }
        context.closePDF()
        return url
    }

    /// Fills pages with the parts in order. A part marked «keep with next» (a heading) never ends a page.
    static func paginate(_ parts: [StudentReportPrintPart]) -> [[AnyView]] {
        let heights: [CGFloat] = parts.map { measure($0.view) }
        var pages: [[AnyView]] = [[]]
        var used: CGFloat = 0
        for (index, part) in parts.enumerated() {
            var need: CGFloat = heights[index]
            if part.keepWithNext, index + 1 < parts.count { need += heights[index + 1] }
            if used + need > contentHeight, !(pages.last ?? []).isEmpty {
                pages.append([])
                used = 0
            }
            pages[pages.count - 1].append(part.view)
            used += heights[index]
        }
        return pages
    }

    /// The height a part takes at the width of the page's content.
    static func measure(_ view: AnyView) -> CGFloat {
        let renderer = ImageRenderer(content: view.frame(width: contentWidth, alignment: .leading))
        renderer.proposedSize = ProposedViewSize(width: contentWidth, height: nil)
        var found: CGFloat = 0
        renderer.render { size, _ in found = size.height }
        return found
    }
}

/// One part of the printed report with whether it must stay on the page of the part after it.
struct StudentReportPrintPart {
    let view: AnyView
    var keepWithNext = false
}

/// A page: the parts from the top, the footer at the bottom, white paper.
struct StudentReportPrintPage: View {
    let parts: [AnyView]
    let footer: String
    let layout: LayoutDirection

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(parts.enumerated()), id: \.offset) { _, part in part }
            }
            .frame(width: StudentReportPDF.contentWidth, height: StudentReportPDF.contentHeight, alignment: .topLeading)
            Text(footer)
                .font(.system(size: 8))
                .foregroundColor(PrintInk.muted)
                .lineLimit(1)
                .frame(width: StudentReportPDF.contentWidth, height: StudentReportPDF.footerHeight, alignment: .leading)
        }
        .padding(StudentReportPDF.margin)
        .frame(width: StudentReportPDF.pageSize.width, height: StudentReportPDF.pageSize.height, alignment: .topLeading)
        .background(Color.white)
        .environment(\.layoutDirection, layout)
        .environment(\.colorScheme, .light)
    }
}

/// Fixed colours for the paper: they do not follow the phone's light or dark appearance.
enum PrintInk {
    static func hex(_ value: UInt32) -> Color {
        Color(red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255)
    }

    static let text = hex(0x111827)
    static let muted = hex(0x4B5563)
    static let line = hex(0xD1D5DB)

    static func tone(_ tone: StudentReportTone) -> Color {
        switch tone {
        case .good: return hex(0x13775A)
        case .bad: return hex(0xC53030)
        case .warn: return hex(0xA95A05)
        case .info: return hex(0x2563A8)
        }
    }

    static func level(_ level: String) -> Color {
        switch level {
        case "excellent": return hex(0x13775A)
        case "good": return hex(0x0F7A83)
        case "watch": return hex(0xA95A05)
        case "support": return hex(0xC53030)
        default: return hex(0x475569)
        }
    }
}

/// The parts of one printed report.
@MainActor
enum StudentReportPrintParts {
    static func parts(_ card: StudentReportCard, _ lang: LanguageStore) -> [StudentReportPrintPart] {
        var out: [StudentReportPrintPart] = []
        func add<V: View>(_ view: V, keep: Bool = false) { out.append(StudentReportPrintPart(view: AnyView(view), keepWithNext: keep)) }
        func word(_ value: ReportText) -> String { StudentReportWords.text(value, lang) }

        add(head(card, lang))
        add(heading(lang.t("ملخص الأداء", "Performance summary")), keep: true)
        add(summary(card, lang))
        add(heading(lang.t("الإحصاءات العامة", "General statistics")), keep: true)
        add(statistics(card, lang))
        add(heading(lang.t("التحليل البياني", "Charts")), keep: true)
        add(rings(card, lang))
        if let previous = card.previous { add(comparison(card, previous, lang)) }

        add(heading(lang.t("سجل السلوك", "Behaviour log")), keep: true)
        if card.log.isEmpty { add(plain(lang.t("لا توجد سجلات سلوكية في هذه الفترة.", "No behaviour records in this period."))) }
        for row in card.log {
            add(labelled(word(row.label), row.tone, String(row.count) + " " + lang.t("مرة", "time(s)"), row.days, lang))
        }

        add(heading(lang.t("ملاحظات المدرسة", "The school's notes")), keep: true)
        if card.notes.isEmpty { add(plain(lang.t("لا توجد ملاحظات في هذه الفترة.", "No notes in this period."))) }
        for note in card.notes { add(noteRow(note, lang)) }
        if card.isParentCopy {
            add(plain(lang.t("لا تُعرض هنا التفاصيل التي يكتبها الموظفون بأيديهم؛ للاستفسار تواصل مع وكيل شؤون الطلاب.", "What staff wrote by hand is not shown here; ask the Student Affairs agent if you want to know more.")))
        }

        add(heading(lang.t("الحضور والغياب", "Attendance and absence")), keep: true)
        add(attendanceFigures(card, lang))
        for status in StudentReportWords.statusOrder where status != "present" {
            if let group = card.attendance.groups.first(where: { $0.status == status }), !group.days.isEmpty {
                add(labelled(StudentReportWords.status(status, lang), StudentReportWords.statusTone(status), String(group.count), group.days, lang))
            }
        }
        add(heading(lang.t("تفصيل الحالات", "Day by day")), keep: true)
        if card.attendance.detail.isEmpty { add(plain(lang.t("لا توجد أيام غياب أو تأخر أو استئذان في هذه الفترة.", "No absent, late or leave days in this period."))) }
        for row in card.attendance.detail { add(detailRow(row, lang)) }

        add(signatures(card, lang))
        return out
    }

    // MARK: Parts

    private static func head(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        let from: String = card.period.fromHijri.isEmpty ? card.period.from : card.period.fromHijri
        let to: String = card.period.toHijri.isEmpty ? card.period.to : card.period.toHijri
        let clock: String = StudentReportWords.clock(card.issued.time, lang)
        let suffix: String = lang.t("هـ", "AH")
        let issuedClock: String = clock.isEmpty ? "" : " " + clock
        let issued: String = "\(card.issued.hijri)\(issuedClock) \(suffix)"
        let place: String = "\(card.student.grade) / \(card.student.classroom)"
        let label: String = StudentReportWords.text(card.period.label, lang)
        let period: String = "\(label) (\(from) → \(to) \(suffix))"
        return VStack(alignment: .leading, spacing: 5) {
            Text(card.school).font(.system(size: 10)).foregroundColor(PrintInk.muted)
            Text(lang.t("تقرير الطالب", "Student report")).font(.system(size: 22, weight: .bold)).foregroundColor(PrintInk.text)
            Rectangle().fill(PrintInk.line).frame(height: 1).padding(.vertical, 2)
            info(lang.t("اسم الطالب", "Student"), card.student.name)
            info(lang.t("الصف / الفصل", "Grade / class"), place)
            info(lang.t("الفترة", "Period"), period)
            info(lang.t("تاريخ الإصدار", "Issued"), issued)
        }
        .padding(.bottom, 8)
    }

    private static func info(_ title: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title).font(.system(size: 10)).foregroundColor(PrintInk.muted)
            Text(value).font(.system(size: 11, weight: .semibold)).foregroundColor(PrintInk.text)
        }
    }

    private static func heading(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 13, weight: .bold))
            .foregroundColor(PrintInk.text)
            .padding(.top, 12)
            .padding(.bottom, 5)
    }

    private static func plain(_ text: String) -> some View {
        Text(text).font(.system(size: 10)).foregroundColor(PrintInk.muted).padding(.vertical, 3)
    }

    private static func summary(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        let color: Color = PrintInk.level(card.summary.level)
        var lines: [String] = card.summary.reasons.map { "• " + StudentReportWords.text($0, lang) }
        if let last = card.indicators.lastRecord {
            let title: String = lang.t("آخر سجل: ", "Last record: ")
            let day: String = DateText.medium(last.day, lang.language)
            let hijri: String = last.hijri.isEmpty ? "" : " (" + last.hijri + ")"
            lines.append(title + day + hijri)
        }
        if let top = card.indicators.mostFrequent {
            let title: String = lang.t("أكثر سجل تكرارًا: ", "Most repeated record: ")
            let name: String = StudentReportWords.text(top.label, lang)
            lines.append("\(title)\(name) (\(top.count))")
        }
        let shown: [String] = lines
        return VStack(alignment: .leading, spacing: 4) {
            Text(StudentReportWords.text(card.summary.text, lang)).font(.system(size: 11, weight: .bold)).foregroundColor(color)
            ForEach(Array(shown.enumerated()), id: \.offset) { _, line in
                Text(line).font(.system(size: 10)).foregroundColor(PrintInk.text)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.1))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(color.opacity(0.5), lineWidth: 1))
    }

    private static func cell(_ value: String, _ label: String, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 17, weight: .bold)).foregroundColor(color)
            Text(label).font(.system(size: 9)).foregroundColor(PrintInk.muted).multilineTextAlignment(.center)
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(PrintInk.line, lineWidth: 1))
    }

    private static func statistics(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        let stats: StudentReportStats = card.stats
        return VStack(spacing: 6) {
            HStack(spacing: 6) {
                cell(String(stats.records), lang.t("عدد السجلات", "Records"), PrintInk.tone(.info))
                cell(String(stats.positive), lang.t("سلوك إيجابي", "Positive behaviour"), PrintInk.tone(.good))
                cell(String(stats.negative), lang.t("مخالفات سلوكية", "Behaviour violations"), PrintInk.tone(.bad))
            }
            HStack(spacing: 6) {
                cell(String(stats.warnings), lang.t("حالات تأخر", "Lateness cases"), PrintInk.tone(.warn))
                cell(String(stats.daysWithRecords), lang.t("أيام فيها سجلات", "Days with records"), PrintInk.tone(.info))
                cell(String(stats.leaves), lang.t("أيام الاستئذان", "Leave days"), PrintInk.tone(.info))
            }
        }
    }

    private static func ring(_ value: Double?, _ label: String, _ color: Color) -> some View {
        let fraction: CGFloat = CGFloat(max(0, min(100, value ?? 0)) / 100)
        return VStack(spacing: 4) {
            ZStack {
                Circle().stroke(color.opacity(0.18), lineWidth: 8)
                Circle().trim(from: 0, to: fraction).stroke(color, style: StrokeStyle(lineWidth: 8, lineCap: .round)).rotationEffect(.degrees(-90))
                Text(StudentReportWords.percent(value)).font(.system(size: 12, weight: .bold)).foregroundColor(color)
            }
            .frame(width: 64, height: 64)
            Text(label).font(.system(size: 9)).foregroundColor(PrintInk.muted).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
    }

    private static func rings(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 6) {
                ring(card.indicators.positivePct, lang.t("السلوك الإيجابي", "Positive behaviour"), PrintInk.tone(.good))
                ring(card.indicators.negativePct, lang.t("المخالفات السلوكية", "Violations"), PrintInk.tone(.bad))
                ring(card.indicators.attendancePct, lang.t("الحضور", "Attendance"), PrintInk.tone(.info))
            }
            Text(lang.t("نسبتا السلوك الإيجابي والمخالفات من سجلات السلوك فقط؛ والحضور من الأيام المسجلة.", "The behaviour shares come from the behaviour records only; attendance from the recorded school days."))
                .font(.system(size: 8))
                .foregroundColor(PrintInk.muted)
        }
    }

    private static func comparison(_ card: StudentReportCard, _ previous: StudentReportPrevious, _ lang: LanguageStore) -> some View {
        let heading: String = lang.t("مقارنة بـ ", "Compared with ") + StudentReportWords.text(previous.label, lang) + ": "
        var line: String = heading
        if let before = previous.attendancePct, let now = card.indicators.attendancePct {
            let word: String = lang.t("الحضور ", "Attendance ")
            line += "\(word)\(StudentReportWords.percent(before)) ← \(StudentReportWords.percent(now)) • "
        }
        let positive: String = lang.t("إيجابي ", "Positive ")
        let violations: String = lang.t("مخالفات ", "Violations ")
        line += "\(positive)\(previous.positive) → \(card.stats.positive) • \(violations)\(previous.negative) → \(card.stats.negative)"
        return Text(line).font(.system(size: 9)).foregroundColor(PrintInk.text).padding(.top, 6)
    }

    /// A record or a state with how many times, and the days it was seen on (seven to a row, each with its Hijri date under it).
    private static func labelled(_ title: String, _ tone: StudentReportTone, _ count: String, _ days: [StudentReportDay], _ lang: LanguageStore) -> some View {
        let color: Color = PrintInk.tone(tone)
        let rows: [[StudentReportDay]] = stride(from: 0, to: days.count, by: 7).map { start in Array(days[start..<min(start + 7, days.count)]) }
        let width: CGFloat = (StudentReportPDF.contentWidth - 6 * 4) / 7
        return VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).font(.system(size: 11, weight: .bold)).foregroundColor(color)
                Spacer()
                Text(count).font(.system(size: 10)).foregroundColor(PrintInk.muted)
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                HStack(spacing: 4) {
                    ForEach(Array(row.enumerated()), id: \.offset) { _, day in
                        VStack(spacing: 0) {
                            Text(DateText.short(day.day, lang.language)).font(.system(size: 8, weight: .semibold)).foregroundColor(PrintInk.text)
                            Text(day.hijri).font(.system(size: 7)).foregroundColor(PrintInk.muted).environment(\.layoutDirection, .leftToRight)
                        }
                        .frame(width: width, height: 22)
                        .overlay(RoundedRectangle(cornerRadius: 4).stroke(PrintInk.line, lineWidth: 0.6))
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .padding(.vertical, 5)
        .overlay(alignment: .bottom) { Rectangle().fill(PrintInk.line).frame(height: 0.6) }
    }

    private static func noteRow(_ note: StudentReportNote, _ lang: LanguageStore) -> some View {
        let clock: String = StudentReportWords.clock(note.time, lang)
        let suffix: String = lang.t("هـ", "AH")
        let hijri: String = note.hijri.isEmpty ? "" : " (\(note.hijri) \(suffix))"
        let time: String = clock.isEmpty ? "" : " • " + clock
        let when: String = DateText.medium(note.day, lang.language) + hijri + time
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(StudentReportWords.text(note.label, lang)).font(.system(size: 10, weight: .bold)).foregroundColor(PrintInk.tone(note.tone))
                Spacer()
                Text(when).font(.system(size: 9)).foregroundColor(PrintInk.muted)
            }
            if let text = note.text {
                Text(StudentReportWords.text(text, lang)).font(.system(size: 10)).foregroundColor(PrintInk.text)
            }
        }
        .padding(.vertical, 5)
        .overlay(alignment: .bottom) { Rectangle().fill(PrintInk.line).frame(height: 0.6) }
    }

    private static func attendanceFigures(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        let data: StudentReportAttendance = card.attendance
        return VStack(alignment: .leading, spacing: 4) {
            Text(lang.t("الأيام المسجلة: ", "Recorded days: ") + String(data.recorded)).font(.system(size: 9)).foregroundColor(PrintInk.muted)
            HStack(spacing: 6) {
                cell(String(data.present), StudentReportWords.status("present", lang), PrintInk.tone(.good))
                cell(String(data.late), StudentReportWords.status("late", lang), PrintInk.tone(.warn))
                cell(String(data.absent), StudentReportWords.status("absent", lang), PrintInk.tone(.bad))
                cell(String(data.excused), StudentReportWords.status("excused", lang), PrintInk.tone(.info))
                cell(String(data.leaves), StudentReportWords.status("leave", lang), PrintInk.tone(.info))
            }
        }
        .padding(.bottom, 4)
    }

    private static func detailRow(_ row: StudentReportDetail, _ lang: LanguageStore) -> some View {
        let suffix: String = lang.t("هـ", "AH")
        let hijri: String = row.hijri.isEmpty ? "" : " (\(row.hijri) \(suffix))"
        let day: String = DateText.long(row.day, lang.language) + hijri
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(day).font(.system(size: 10)).foregroundColor(PrintInk.text)
                Spacer()
                Text(StudentReportWords.status(row.status, lang)).font(.system(size: 10, weight: .bold)).foregroundColor(PrintInk.tone(StudentReportWords.statusTone(row.status)))
            }
            if let note = row.note {
                Text(StudentReportWords.text(note, lang)).font(.system(size: 9)).foregroundColor(PrintInk.muted)
            }
        }
        .padding(.vertical, 4)
        .overlay(alignment: .bottom) { Rectangle().fill(PrintInk.line).frame(height: 0.6) }
    }

    private static func signatures(_ card: StudentReportCard, _ lang: LanguageStore) -> some View {
        HStack(alignment: .top, spacing: 16) {
            sign(lang.t("وكيل شؤون الطلاب", "Student Affairs agent"), card.signatures.deputy)
            sign(lang.t("مدير المدرسة", "School principal"), card.signatures.principal)
        }
        .padding(.top, 22)
    }

    private static func sign(_ title: String, _ name: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 9)).foregroundColor(PrintInk.muted)
            Text(name.isEmpty ? " " : name).font(.system(size: 11, weight: .semibold)).foregroundColor(PrintInk.text)
            Rectangle().fill(PrintInk.text).frame(height: 0.8).padding(.top, 18)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
