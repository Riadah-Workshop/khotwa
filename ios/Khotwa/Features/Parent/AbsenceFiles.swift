import UIKit

/// The report of an absence excuse (the picture's step 5): one PDF or JPG of at most 2 MB, the same limit as the website (lib/absence-notices.ts).
/// A photo from the camera roll is usually bigger than that (and often HEIC), so it becomes a JPEG small enough; a PDF is kept as it is.
enum AbsenceFiles {
    static let maxBytes = 2 * 1024 * 1024

    /// A picture as a JPEG whose long side is at most 1800 points and whose size is within 2 MB; a JPEG already that small is sent untouched.
    /// nil when the data is not a picture or cannot be made small enough.
    static func picture(_ data: Data, name: String) -> FormFile? {
        if isJPEG(data) && data.count <= maxBytes {
            return FormFile(field: "file", filename: jpgName(name), mime: "image/jpeg", data: data)
        }
        guard let image = UIImage(data: data), image.size.width > 0, image.size.height > 0 else { return nil }
        let longSide = max(image.size.width, image.size.height)
        for limit in [1800, 1200] as [CGFloat] {
            let scale = longSide > limit ? limit / longSide : 1
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let flattened = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                UIColor.white.setFill()
                UIRectFill(CGRect(origin: .zero, size: size))
                image.draw(in: CGRect(origin: .zero, size: size))
            }
            for quality in [0.85, 0.7, 0.55, 0.4] as [CGFloat] {
                if let jpeg = flattened.jpegData(compressionQuality: quality), jpeg.count <= maxBytes {
                    return FormFile(field: "file", filename: jpgName(name), mime: "image/jpeg", data: jpeg)
                }
            }
        }
        return nil
    }

    /// A PDF as it is; nil when it is empty, over 2 MB, or not a PDF.
    static func document(_ data: Data, name: String) -> FormFile? {
        guard !data.isEmpty, data.count <= maxBytes, data.starts(with: Data("%PDF-".utf8)) else { return nil }
        let base = name.trimmed.isEmpty ? "report" : name.trimmed
        return FormFile(field: "file", filename: base.lowercased().hasSuffix(".pdf") ? base : base + ".pdf", mime: "application/pdf", data: data)
    }

    /// A file picked in the Files app: a PDF is kept, anything else must be a picture.
    static func file(_ data: Data, name: String) -> FormFile? {
        data.starts(with: Data("%PDF-".utf8)) ? document(data, name: name) : picture(data, name: name)
    }

    static func isJPEG(_ data: Data) -> Bool {
        data.count >= 3 && data[data.startIndex] == 0xFF && data[data.startIndex + 1] == 0xD8 && data[data.startIndex + 2] == 0xFF
    }

    /// The file name of a picture: its own name with «.jpg».
    static func jpgName(_ name: String) -> String {
        let trimmed = name.trimmed.isEmpty ? "photo" : name.trimmed
        let stem = (trimmed as NSString).deletingPathExtension
        return (stem.isEmpty ? "photo" : stem) + ".jpg"
    }
}
