import Foundation

/// The parent's data: the children (across every school the mobile number is linked to) and the leave requests.
@MainActor
final class ParentStore: RemoteStore {
    @Published var status: ParentStatus?
    @Published var leaves: LeaveList?
    @Published var sending = false
    /// The child the tabs are showing (the key the server gives; two schools can share a student number).
    @Published var selectedKey: String?

    var children: [Child] { status?.students ?? [] }

    /// The chosen child, or the first one.
    var selected: Child? {
        if let key = selectedKey, let match = children.first(where: { $0.listID == key }) { return match }
        return children.first
    }

    func select(_ child: Child) { selectedKey = child.listID }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentStatus.self, "/api/parent/status") }) {
            status = value
            if let key = selectedKey, !value.students.contains(where: { $0.listID == key }) { selectedKey = nil }
        }
        if loadError == nil, let value = await run({ try await api.get(LeaveList.self, "/api/parent/leave") }) { leaves = value }
    }

    func reloadLeaves() async {
        if let value = await run(asAction: true, { try await api.get(LeaveList.self, "/api/parent/leave") }) { leaves = value }
    }

    /// The first day a leave can be asked for moves with the clock (today stops being possible once the school day is nearly over): the form asks
    /// again when it opens. A failed ask changes nothing and says nothing; the next real action reports a lost connection.
    func refreshLeaveWindow() async {
        if let value = try? await api.get(LeaveList.self, "/api/parent/leave") { leaves = value }
    }

    /// Sends a new leave request. Returns true when the school received it.
    func requestLeave(child: Child, day: String, time: String, reason: String) async -> Bool {
        guard let schoolId = child.schoolId, !schoolId.isEmpty else {
            actionError = lang.t("تعذر تحديد مدرسة الابن.", "The child's school could not be identified.")
            return false
        }
        sending = true
        defer { sending = false }
        let body = LeaveCreate(schoolId: schoolId, studentId: child.id, date: day, time: time, reason: reason)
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

    /// Changes the password. The server ends every session of the account on success, so the caller signs out afterwards.
    func changePassword(old: String, new: String) async -> Bool {
        sending = true
        defer { sending = false }
        return await run(asAction: true, { try await api.post(PasswordChanged.self, "/api/parent/password", body: PasswordChange(oldPassword: old, newPassword: new)) }) != nil
    }
}
