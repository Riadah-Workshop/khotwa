import UIKit

/// The printable consent forms of a trip: one A4 page per student, with the website's wording (app/trip-consents.tsx `TripPrint`).
/// The file is shared from the phone and printed from the share sheet.
enum TripConsentPDF {
    static let pageSize = CGSize(width: 595.2, height: 841.8)
    private static let margin: CGFloat = 48

    /// A file name that is safe on any system: the day and the start of the trip's id.
    static func fileName(_ trip: StaffTrip) -> String {
        "consents-" + trip.eventDate + "-" + String(trip.id.prefix(8)).lowercased() + ".pdf"
    }

    /// Writes the forms and returns the file, or nil when there is nobody to write one for or the file could not be written.
    static func make(trip: StaffTrip, rows: [StaffTripStudent], school: String, principal: String, _ lang: LanguageStore) -> URL? {
        guard !rows.isEmpty else { return nil }
        let url: URL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName(trip))
        let renderer = UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: pageSize))
        let arabic: Bool = lang.language.isArabic
        do {
            try renderer.writePDF(to: url) { context in
                for row in rows {
                    context.beginPage()
                    page(trip: trip, row: row, school: school, principal: principal, arabic: arabic, lang)
                }
            }
            return url
        } catch {
            return nil
        }
    }

    // MARK: Words

    /// The facts of the form, label then value (a row with no value is left out).
    static func facts(trip: StaffTrip, row: StaffTripStudent, arabic: Bool, _ lang: LanguageStore) -> [(String, String)] {
        var out: [(String, String)] = []
        out.append((lang.t("اسم الطالب", "Student name"), row.name))
        out.append((lang.t("الصف / الفصل", "Grade / Class"), row.grade + " / " + row.classroom))
        if let destination = trip.destination, !destination.isEmpty { out.append((lang.t("الوجهة", "Destination"), destination)) }
        out.append((lang.t("التاريخ", "Date"), trip.eventDate))
        out.append((lang.t("موعد التجمع", "Meeting time"), TripLogic.formatTime(trip.meetingTime, arabic: arabic)))
        if let departure = trip.departureTime, !departure.isEmpty { out.append((lang.t("موعد الانطلاق", "Departure time"), TripLogic.formatTime(departure, arabic: arabic))) }
        out.append((lang.t("موعد العودة", "Return time"), TripLogic.formatTime(trip.returnTime, arabic: arabic)))
        out.append((lang.t("المشرف المسؤول", "Supervising staff member"), trip.supervisor))
        return out
    }

    // MARK: Drawing

    private static func attributed(_ text: String, size: CGFloat, bold: Bool, align: NSTextAlignment, arabic: Bool) -> NSAttributedString {
        let style = NSMutableParagraphStyle()
        style.alignment = align
        style.baseWritingDirection = arabic ? .rightToLeft : .leftToRight
        style.lineBreakMode = .byWordWrapping
        let font: UIFont = bold ? UIFont.boldSystemFont(ofSize: size) : UIFont.systemFont(ofSize: size)
        return NSAttributedString(string: text, attributes: [.font: font, .paragraphStyle: style, .foregroundColor: UIColor.black])
    }

    private static func labelled(_ label: String, _ value: String, arabic: Bool) -> NSAttributedString {
        let result = NSMutableAttributedString(attributedString: attributed(label + ": ", size: 13, bold: true, align: .natural, arabic: arabic))
        result.append(attributed(value, size: 13, bold: false, align: .natural, arabic: arabic))
        return result
    }

    /// Draws the text in the width of the page below `y` and returns the next free `y`.
    @discardableResult
    private static func put(_ text: NSAttributedString, y: CGFloat, gap: CGFloat = 8) -> CGFloat {
        let width: CGFloat = pageSize.width - margin * 2
        let box: CGRect = text.boundingRect(with: CGSize(width: width, height: CGFloat.greatestFiniteMagnitude), options: [.usesLineFragmentOrigin], context: nil)
        let height: CGFloat = ceil(box.height)
        text.draw(with: CGRect(x: margin, y: y, width: width, height: height), options: [.usesLineFragmentOrigin], context: nil)
        return y + height + gap
    }

    private static func rule(at y: CGFloat) -> CGFloat {
        let path = UIBezierPath()
        path.move(to: CGPoint(x: margin, y: y))
        path.addLine(to: CGPoint(x: pageSize.width - margin, y: y))
        UIColor.darkGray.setStroke()
        path.lineWidth = 0.8
        path.stroke()
        return y + 12
    }

    private static func page(trip: StaffTrip, row: StaffTripStudent, school: String, principal: String, arabic: Bool, _ lang: LanguageStore) {
        var y: CGFloat = margin
        y = put(attributed(school, size: 15, bold: true, align: .center, arabic: arabic), y: y, gap: 10)
        y = rule(at: y)
        y = put(attributed(lang.t("موافقة ولي الأمر على المشاركة", "Parent consent to participate"), size: 21, bold: true, align: .center, arabic: arabic), y: y + 6, gap: 6)
        y = put(attributed(trip.title, size: 16, bold: true, align: .center, arabic: arabic), y: y, gap: 16)
        for (label, value) in facts(trip: trip, row: row, arabic: arabic, lang) {
            y = put(labelled(label, value, arabic: arabic), y: y, gap: 7)
        }
        if let details = trip.details, !details.isEmpty {
            y = put(attributed(details, size: 12, bold: false, align: .natural, arabic: arabic), y: y + 4, gap: 10)
        }
        let request: String = lang.t("ولي الأمر الكريم، نرجو الاطلاع على التفاصيل وتحديد اختياركم أدناه، ثم إعادة النموذج إلى المدرسة.", "Dear parent, please review the details, select your choice below and return this form to the school.")
        y = put(attributed(request, size: 13, bold: false, align: .natural, arabic: arabic), y: y + 8, gap: 16)
        let choices: String = "□ " + lang.t("موافق", "Approved") + "          □ " + lang.t("غير موافق", "Declined")
        y = put(attributed(choices, size: 15, bold: true, align: .natural, arabic: arabic), y: y, gap: 22)
        y = put(attributed(lang.t("اسم ولي الأمر", "Parent / Guardian name") + ": ______________________________", size: 13, bold: false, align: .natural, arabic: arabic), y: y, gap: 14)
        let signature: String = lang.t("التوقيع", "Signature") + ": __________________    " + lang.t("التاريخ", "Date") + ": ______________"
        y = put(attributed(signature, size: 13, bold: false, align: .natural, arabic: arabic), y: y, gap: 30)
        let head: String = principal.isEmpty ? "________________" : principal
        let people: String = lang.t("مدير المدرسة", "School Principal") + ": " + head + "      " + lang.t("المشرف المسؤول", "Supervising staff member") + ": " + trip.supervisor
        y = put(attributed(people, size: 12, bold: false, align: .natural, arabic: arabic), y: y, gap: 10)
        let footer: String = lang.t("خطوة", "Khotwa") + " — " + String(trip.id.prefix(8)).uppercased()
        _ = put(attributed(footer, size: 9, bold: false, align: .natural, arabic: arabic), y: pageSize.height - margin - 12, gap: 0)
    }
}
