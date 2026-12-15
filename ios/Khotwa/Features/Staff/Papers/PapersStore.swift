import Foundation

/// «أوراق عدم التفاعل»: the list of papers and the saves, on the website's `/api/platform-papers`.
@MainActor
final class PapersStore: RemoteStore {
    @Published private(set) var rows: [PlatformPaper]?
    @Published private(set) var saving = false

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(PaperList.self, "/api/platform-papers") }) { rows = value.rows.sorted { $0.deliveredAt > $1.deliveredAt } }
    }

    /// What is saved for a student on a day (the website allows one paper per student and day).
    func saved(studentId: String, day: String) -> PlatformPaper? {
        rows?.first { $0.studentId == studentId && $0.deliveredAt == day }
    }

    private func put(_ row: PlatformPaper) {
        var list = (rows ?? []).filter { $0.id != row.id }
        list.append(row)
        rows = list.sorted { $0.deliveredAt > $1.deliveredAt }
    }

    /// Saves one paper (new, or a change of the one with the id and revision). Returns true when it was saved.
    func save(_ paper: PaperSave) async -> Bool {
        guard !saving, !paper.studentId.isEmpty, PaperRules.validDay(paper.deliveredAt), paper.notes.count <= PaperRules.notesMax,
              PaperRules.consistent(status: paper.status, signed: paper.signed, returned: paper.returned) else { return false }
        saving = true
        defer { saving = false }
        guard let done = await run(asAction: true, { try await api.post(PaperSaved.self, "/api/platform-papers", body: paper) }) else { return false }
        put(done.row)
        return true
    }

    /// The class round's marks, one request each, in the order given. Returns how many were saved; the first failure stops the rest and is shown.
    func saveRound(_ marks: [PaperSave]) async -> Int {
        guard !saving else { return 0 }
        saving = true
        defer { saving = false }
        var done = 0
        for mark in marks {
            guard let answer = await run(asAction: true, { try await api.post(PaperSaved.self, "/api/platform-papers", body: mark) }) else { break }
            put(answer.row)
            done += 1
        }
        return done
    }
}
