import Foundation
import CoreImage
import CoreImage.CIFilterBuiltins
import PDFKit
import UIKit

/// «ملصقات ملفات الطلاب»: the website's lib/student-file-cards.ts is the source. The server makes the sticker PDF (16 to an A4 sheet, name and
/// school only); the app chooses the students and hands the file on.
enum FileCards {
    /// The most students one file can have (the server refuses more).
    static let maxStudents = 600
    static let perPage = 16
    /// Students asked of the server in one request: a multiple of 16, so the files join into whole sheets and each request's address stays short.
    static let chunkSize = 256
    static let gradeOrder: [String: Int] = ["الأول": 1, "الثاني": 2, "الثالث": 3, "الرابع": 4, "الخامس": 5, "السادس": 6]

    /// The active students that match, in the website's order: grade (first to sixth), class, name.
    static func roster(_ students: [StaffStudent], grade: String = "", classroom: String = "", query: String = "") -> [StaffStudent] {
        let words = query.trimmed
        let found = students.filter { student in
            if (student.active ?? 1) == 0 { return false }
            if !grade.isEmpty && student.grade != grade { return false }
            if !classroom.isEmpty && student.classroom != classroom { return false }
            return words.isEmpty || [student.name, student.phone ?? "", student.guardian ?? ""].joined(separator: " ").contains(words)
        }
        return found.enumerated().sorted { first, second in
            let a = first.element, b = second.element
            let gradeA = gradeOrder[a.grade] ?? 99, gradeB = gradeOrder[b.grade] ?? 99
            if gradeA != gradeB { return gradeA < gradeB }
            let byClass = BatchCases.arabicOrder(a.classroom, b.classroom)
            if byClass != .orderedSame { return byClass == .orderedAscending }
            let byName = BatchCases.arabicOrder(a.name, b.name)
            if byName != .orderedSame { return byName == .orderedAscending }
            return first.offset < second.offset
        }
        .map { $0.element }
    }

    /// The A4 sheets a number of students fill.
    static func sheets(_ count: Int) -> Int { (max(count, 0) + perPage - 1) / perPage }

    static func chunks(_ ids: [String]) -> [[String]] {
        stride(from: 0, to: ids.count, by: chunkSize).map { Array(ids[$0..<min($0 + chunkSize, ids.count)]) }
    }

    /// `?id=…&id=…`, as the website's link builds it.
    static func query(_ ids: [String]) -> [URLQueryItem] {
        ids.map { URLQueryItem(name: "id", value: $0) }
    }

    /// The files the server made, one after the other, as one file; nil when there is nothing or a file cannot be read.
    static func merge(_ parts: [Data]) -> Data? {
        guard let first = parts.first else { return nil }
        if parts.count == 1 { return first }
        let joined = PDFDocument()
        for part in parts {
            guard let document = PDFDocument(data: part) else { return nil }
            for index in 0..<document.pageCount {
                guard let page = document.page(at: index) else { continue }
                joined.insert(page, at: joined.pageCount)
            }
        }
        return joined.pageCount == 0 ? nil : joined.dataRepresentation()
    }
}

/// «بطاقات باركود الطلاب»: the attendance code of each student (the website's `barcodeForStudent`), drawn as a Code 128 barcode on cards.
enum BarcodeCards {
    static let perPage = 8
    static let maxStudents = 600
    static let pageSize = CGSize(width: 595.2, height: 841.8)

    /// A student's code: the first twelve hex digits of his id as a 16-digit number, or the id itself when it is not hex.
    static func code(for id: String) -> String {
        let head = String(id.replacingOccurrences(of: "-", with: "").prefix(12))
        guard head.count == 12, head.allSatisfy({ $0.isASCII && $0.isHexDigit }), let value = UInt64(head, radix: 16) else { return id }
        let digits = String(value)
        return String(repeating: "0", count: max(0, 16 - digits.count)) + digits
    }

    /// Two students with the same code would be marked present for each other: no card is printed until that is settled.
    static func hasClash(_ students: [StaffStudent]) -> Bool {
        var seen = Set<String>()
        for student in students where (student.active ?? 1) != 0 {
            if !seen.insert(code(for: student.id)).inserted { return true }
        }
        return false
    }

    /// The Code 128 picture of a code, sharp at any size; nil when it cannot be made.
    static func image(_ code: String, height: CGFloat = 60) -> UIImage? {
        guard let data = code.data(using: .ascii), !code.isEmpty else { return nil }
        let filter = CIFilter.code128BarcodeGenerator()
        filter.message = data
        filter.quietSpace = 7
        guard let output = filter.outputImage else { return nil }
        let scale = max(1, Int(ceil(height / max(output.extent.height, 1))))
        let scaled = output.samplingNearest().transformed(by: CGAffineTransform(scaleX: CGFloat(scale * 2), y: CGFloat(scale)))
        guard let cg = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    static func pdf(_ students: [StaffStudent], school: String, _ lang: LanguageStore) -> URL? {
        guard !students.isEmpty else { return nil }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("khotwa-barcode-cards.pdf")
        let renderer = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: pageSize))
        let arabic = lang.language.isArabic
        let margin: CGFloat = 36, gap: CGFloat = 14
        let width = (pageSize.width - margin * 2 - gap) / 2
        let height = (pageSize.height - margin * 2 - gap * 3) / 4
        do {
            try renderer.writePDF(to: url) { context in
                for (index, student) in students.enumerated() {
                    if index % perPage == 0 { context.beginPage() }
                    let slot = index % perPage
                    let column = slot % 2, row = slot / 2
                    let frame = CGRect(x: margin + CGFloat(column) * (width + gap), y: margin + CGFloat(row) * (height + gap), width: width, height: height)
                    card(student, in: frame, school: school, arabic: arabic, lang)
                }
            }
            return url
        } catch {
            return nil
        }
    }

    private static func text(_ string: String, size: CGFloat, bold: Bool, arabic: Bool, mono: Bool = false) -> NSAttributedString {
        let style = NSMutableParagraphStyle()
        style.alignment = .center
        style.baseWritingDirection = arabic ? .rightToLeft : .leftToRight
        style.lineBreakMode = .byTruncatingTail
        let font: UIFont = mono ? UIFont.monospacedDigitSystemFont(ofSize: size, weight: .regular) : (bold ? UIFont.boldSystemFont(ofSize: size) : UIFont.systemFont(ofSize: size))
        return NSAttributedString(string: string, attributes: [.font: font, .paragraphStyle: style, .foregroundColor: UIColor.black])
    }

    private static func card(_ student: StaffStudent, in frame: CGRect, school: String, arabic: Bool, _ lang: LanguageStore) {
        let border = UIBezierPath(rect: frame)
        UIColor.gray.setStroke()
        border.lineWidth = 0.8
        border.stroke()
        let inner = frame.insetBy(dx: 10, dy: 8)
        var y = inner.minY
        func put(_ value: NSAttributedString, height: CGFloat) {
            value.draw(with: CGRect(x: inner.minX, y: y, width: inner.width, height: height), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
            y += height + 3
        }
        put(text(school.isEmpty ? AttendanceLogic.fallbackSchool : school, size: 9, bold: true, arabic: arabic), height: 13)
        put(text(student.name, size: student.name.count > 45 ? 11 : 14, bold: true, arabic: arabic), height: 34)
        put(text(classLabel(student.grade, student.classroom), size: 10, bold: false, arabic: arabic), height: 14)
        let number = code(for: student.id)
        if let picture = image(number) {
            let target = CGRect(x: inner.minX + 6, y: y, width: inner.width - 12, height: 56)
            UIGraphicsGetCurrentContext()?.interpolationQuality = .none
            picture.draw(in: target)
            y += 58
        }
        put(text(number, size: 11, bold: false, arabic: false, mono: true), height: 14)
        put(text(lang.t("خطوة • بطاقة الحضور", "Khotwa • attendance card"), size: 8, bold: false, arabic: arabic), height: 11)
    }
}
