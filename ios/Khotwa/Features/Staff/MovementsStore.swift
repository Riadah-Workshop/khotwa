import Foundation

/// «القبول والنقل»: the school's requests, and saving one (new or changed). The server checks the revision.
@MainActor
final class MovementsStore: RemoteStore {
    @Published private(set) var rows: [StaffMovement]?
    @Published private(set) var saving = false
    @Published var notice: String?

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffMovementList.self, "/api/student-movements") }) { rows = value.rows }
    }

    /// Saves one request. True when the server took it. A conflicting update (someone else saved it first) reloads the list,
    /// as the message says, and nothing is lost: the draft stays on screen.
    func save(_ draft: MovementDraft) async -> Bool {
        guard !saving else { return false }
        saving = true
        notice = nil
        defer { saving = false }
        let saved = await run(asAction: true, { try await api.post(StaffMovementSaved.self, "/api/student-movements", body: draft.row) })
        guard let value = saved else {
            if (actionError ?? "").hasPrefix("تغير") { await load() }
            return false
        }
        rows = [value.row] + (rows ?? []).filter { $0.id != value.row.id }
        notice = lang.t("تم حفظ الطلب.", "Request saved.")
        return true
    }
}
