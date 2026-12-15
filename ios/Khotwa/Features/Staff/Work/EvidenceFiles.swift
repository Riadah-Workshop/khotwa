import SwiftUI
import UIKit

/// Makes a picture or a PDF the website will accept as evidence: PDF, PNG, JPEG or WebP, 8 MB at most.
enum EvidenceFiles {
    /// A picture as a JPEG whose long side is at most 2400 points, small enough for the 8 MB limit; nil when it cannot be read or stay small enough.
    static func picture(_ data: Data, name: String) -> EvidenceFile? {
        guard let image = UIImage(data: data), image.size.width > 0, image.size.height > 0 else { return nil }
        let longSide = max(image.size.width, image.size.height)
        let scale = longSide > 2400 ? 2400 / longSide : 1
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let flattened = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            UIColor.white.setFill()
            UIRectFill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        for quality in [0.85, 0.7, 0.5, 0.35] as [CGFloat] {
            if let jpeg = flattened.jpegData(compressionQuality: quality), jpeg.count <= WorkRules.maxFileBytes {
                return EvidenceFile(name: jpgName(name), mime: "image/jpeg", data: jpeg, recordId: nil)
            }
        }
        return nil
    }

    /// A PDF as it is; nil when it is empty, too big, or not a PDF.
    static func document(_ data: Data, name: String) -> EvidenceFile? {
        guard !data.isEmpty, data.count <= WorkRules.maxFileBytes, data.starts(with: Data("%PDF-".utf8)) else { return nil }
        let base = name.trimmed.isEmpty ? "document" : name.trimmed
        return EvidenceFile(name: base.lowercased().hasSuffix(".pdf") ? base : base + ".pdf", mime: "application/pdf", data: data, recordId: nil)
    }

    /// The file name of a converted picture: its own name with «.jpg».
    static func jpgName(_ name: String) -> String {
        let trimmed = name.trimmed.isEmpty ? "photo" : name.trimmed
        let stem = (trimmed as NSString).deletingPathExtension
        return (stem.isEmpty ? "photo" : stem) + ".jpg"
    }
}
