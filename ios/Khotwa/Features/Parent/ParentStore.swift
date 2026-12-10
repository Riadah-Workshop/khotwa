import Foundation

/// The parent's data: the children (across every school the mobile number is linked to) and the leave requests.
@MainActor
final class ParentStore: RemoteStore {
    @Published var status: ParentStatus?
    @Published var leaves: LeaveList?
    @Published var sending = false

    var children: [Child] { status?.students ?? [] }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentStatus.self, "/api/parent/status") }) { status = value }
        if loadError == nil, let value = await run({ try await api.get(LeaveList.self, "/api/parent/leave") }) { leaves = value }
    }

    func reloadLeaves() async {
        if let value = await run(asAction: true, { try await api.get(LeaveList.self, "/api/parent/leave") }) { leaves = value }
    }

    /// Sends a new leave request. Returns true when the school received it.
    func requestLeave(child: Child, day: String, reason: String) async -> Bool {
        guard let schoolId = child.schoolId, !schoolId.isEmpty else {
            actionError = lang.t("تعذر تحديد مدرسة الابن.", "The child's school could not be identified.")
            return false
        }
        sending = true
        defer { sending = false }
        let body = LeaveCreate(schoolId: schoolId, studentId: child.id, date: day, reason: reason)
        guard await run(asAction: true, { try await api.post(Done.self, "/api/parent/leave", body: body) }) != nil else { return false }
        await reloadLeaves()
        return true
    }

    func cancel(_ request: LeaveRequest) async {
        sending = true
        defer { sending = false }
        _ = await run(asAction: true, { try await api.post(Done.self, "/api/parent/leave", body: LeaveCancel(id: request.id)) })
        await reloadLeaves()
    }
}
