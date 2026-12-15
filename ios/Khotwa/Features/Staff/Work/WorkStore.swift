import Foundation

/// A picture or PDF waiting to become evidence. `recordId` is kept once its record is saved, so trying again after a failed upload never
/// makes a second record (the website's `saveEvidenceAttachments`).
struct EvidenceFile: Identifiable, Equatable {
    let id = UUID()
    let name: String
    let mime: String
    let data: Data
    var recordId: String?
}

/// The follow-up appointments and the evidence file, on the website's `/api/school-work` and `/api/evidence-file`.
@MainActor
final class WorkStore: RemoteStore {
    @Published private(set) var data: StaffWorkData?
    @Published private(set) var saving = false
    /// «3 / 5» while files are saved.
    @Published private(set) var progress: String?

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffWorkData.self, "/api/school-work") }) { data = value }
    }

    /// A quiet reload after a change: no spinner, and a failure keeps what is on screen.
    func reload() async {
        if let value = await run(asAction: false, { try await api.get(StaffWorkData.self, "/api/school-work") }) { data = value }
        loadError = nil
    }

    var tasks: [StaffTask] { data?.tasks ?? [] }
    var evidence: [StaffEvidence] { data?.evidence ?? [] }

    func newId() -> String { UUID().uuidString.lowercased() }

    // MARK: Follow-up appointments

    /// Saves a new appointment, or a change of an open one (it carries its revision). Returns true when it was saved.
    func saveTask(_ task: TaskSave) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "task-save", data: task)
        let answer = await run(asAction: true, { try await api.post(WorkSaved.self, "/api/school-work", body: request) })
        await reload()
        return answer != nil
    }

    /// Marks an appointment done with what came of it, or opens it again (the outcome stays, as on the website).
    func setTask(_ task: StaffTask, done: Bool, outcome: String) async -> Bool {
        guard !saving, !done || WorkRules.canComplete(outcome: outcome) else { return false }
        saving = true
        defer { saving = false }
        let body = TaskStatusSave(id: task.id, revision: task.revision, status: done ? "done" : "open", outcome: outcome.trimmed)
        let request = OpBody(op: "task-status", data: body)
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/school-work", body: request) })
        await reload()
        return answer != nil
    }

    // MARK: Evidence

    /// Saves a piece of evidence without a file. Returns its id, or nil when it failed (`actionError` says why).
    func saveEvidence(_ item: EvidenceSave) async -> String? {
        let request = OpBody(op: "evidence-save", data: item)
        guard let answer = await run(asAction: true, { try await api.post(WorkSaved.self, "/api/school-work", body: request) }) else { return nil }
        return answer.id ?? item.id
    }

    func saveWithoutFile(_ item: EvidenceSave) async -> Bool {
        guard !saving, WorkRules.evidenceProblem(title: item.title, day: item.evidenceDate, notes: item.notes, link: item.url, arabic: true) == nil else { return false }
        saving = true
        defer { saving = false }
        let id = await saveEvidence(item)
        await reload()
        return id != nil
    }

    /// One record per file, each titled «title — file name». Returns the files that are not saved yet; the ones with a record keep it.
    func saveWithFiles(_ base: EvidenceSave, files: [EvidenceFile]) async -> [EvidenceFile] {
        guard !saving, !files.isEmpty, WorkRules.evidenceProblem(title: base.title, day: base.evidenceDate, notes: base.notes, link: base.url, arabic: true) == nil else { return files }
        saving = true
        defer {
            saving = false
            progress = nil
        }
        var remaining: [EvidenceFile] = []
        var saved = 0
        for var entry in files {
            if entry.recordId == nil {
                let item = EvidenceSave(id: newId(), studentId: base.studentId, caseId: base.caseId, title: WorkRules.fileTitle(base.title, file: entry.name),
                                        domain: base.domain, evidenceDate: base.evidenceDate, notes: base.notes, url: base.url)
                entry.recordId = await saveEvidence(item)
            }
            if let id = entry.recordId, await upload(entry, to: id) {
                saved += 1
            } else {
                remaining.append(entry)
            }
            progress = "\(saved) / \(files.count)"
        }
        await reload()
        return remaining
    }

    private func upload(_ file: EvidenceFile, to id: String) async -> Bool {
        let form = FormFile(field: "file", filename: file.name, mime: file.mime, data: file.data)
        return await run(asAction: true, { try await api.postForm(Done.self, "/api/evidence-file", fields: ["id": id], file: form) }) != nil
    }

    func archive(_ row: StaffEvidence, archived: Bool) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "evidence-archive", data: EvidenceArchiveSave(id: row.id, revision: row.revision, archived: archived))
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/school-work", body: request) })
        await reload()
        return answer != nil
    }

    /// The attached picture or PDF.
    func file(of row: StaffEvidence) async -> ReceiptDoc? {
        let query = [URLQueryItem(name: "id", value: row.id), URLQueryItem(name: "view", value: "1")]
        guard let (bytes, type) = await run(asAction: true, { try await api.download("/api/evidence-file", query: query) }) else { return nil }
        return ReceiptDoc(id: row.id, data: bytes, type: type)
    }

    func studentName(_ id: String?, staff: StaffStore) -> String {
        guard let id = id else { return "" }
        return staff.student(id)?.name ?? ""
    }
}
