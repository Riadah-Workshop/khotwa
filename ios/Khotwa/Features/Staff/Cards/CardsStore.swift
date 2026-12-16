import Foundation

/// Asks the server for the student file stickers (one request per 256 students) and joins the files.
@MainActor
final class CardsStore: RemoteStore {
    @Published private(set) var preparing = false
    /// «1 / 3» while the files come in.
    @Published private(set) var progress: String?

    /// The stickers of these students (in this order) as one PDF file in a temporary place; nil when it failed (`actionError` says why).
    func fileCards(ids: [String]) async -> URL? {
        guard !preparing, !ids.isEmpty, ids.count <= FileCards.maxStudents else { return nil }
        preparing = true
        defer {
            preparing = false
            progress = nil
        }
        var parts: [Data] = []
        let groups = FileCards.chunks(ids)
        for (index, group) in groups.enumerated() {
            progress = "\(index + 1) / \(groups.count)"
            guard let (bytes, type) = await run(asAction: true, { try await api.download("/api/student-file-cards", query: FileCards.query(group)) }) else { return nil }
            guard type.contains("pdf") || bytes.starts(with: Data("%PDF".utf8)) else {
                actionError = lang.t("تعذر تجهيز البطاقات. أعد المحاولة.", "The stickers could not be made. Try again.")
                return nil
            }
            parts.append(bytes)
        }
        guard let joined = FileCards.merge(parts) else {
            actionError = lang.t("تعذر ضم ملفات البطاقات.", "The sticker files could not be joined.")
            return nil
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("khotwa-student-cards.pdf")
        do {
            try joined.write(to: url, options: .atomic)
            return url
        } catch {
            actionError = lang.t("تعذر حفظ الملف على الجهاز.", "The file could not be saved on this device.")
            return nil
        }
    }
}
