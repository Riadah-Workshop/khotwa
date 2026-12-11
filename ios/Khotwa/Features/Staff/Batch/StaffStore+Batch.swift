import Foundation

extension StaffStore {
    /// Saves one case for many students. The request id inside the draft is the same on every retry of this group, so a retry after a lost answer
    /// never records anyone twice (the server writes each record under an id made from the request id and the student).
    /// Returns what was written and who was left out, or nil when it failed (`actionError` says why; the group stays as it is).
    func saveBatch(_ draft: BatchCaseDraft) async -> BatchOutcome? {
        guard !saving else { return nil }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "case-batch", data: draft.payload)
        guard let answer = await run(asAction: true, { try await api.post(StaffBatchSaved.self, "/api/data", body: request) }) else { return nil }
        await reload()
        let records: [StaffCase] = answer.records ?? []
        return BatchOutcome(saved: records, skipped: answer.skipped ?? 0, skippedNames: answer.skippedNames ?? [])
    }
}
