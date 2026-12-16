import Foundation

/// What a cafeteria administrator does with his staff and his cafeteria's short name (POST /api/fushati: create-user, edit-user, reset-user, delete-user, set-alias).
/// The server decides who may do what; the app only shows these screens to someone who holds «presence_view» (given to administrators, never to an agent).
extension CafeStaffStore {
    /// An administrator of the chosen cafeteria (the server never gives «presence_view» to an agent).
    var administers: Bool { can("presence_view") }

    /// The cafeterias this person administers: the ones an agent can be assigned to.
    var administeredCafes: [StaffCafe] {
        cafes.filter { (data?.permissions[$0.id] ?? []).contains("presence_view") && $0.isActive }
    }

    private func assigned(to cafeteriaId: String) -> Set<String> {
        Set((data?.assignments ?? []).filter { $0.cafeteriaId == cafeteriaId }.map { $0.userId })
    }

    /// The agents of the chosen cafeteria: working ones first, then by name.
    var staff: [CafeUser] {
        guard let id = cafe?.id else { return [] }
        let here = assigned(to: id)
        let list = (data?.users ?? []).filter { here.contains($0.id) && $0.isAgent }
        return list.sorted { left, right in
            if left.isActive != right.isActive { return left.isActive }
            return left.fullName.localizedCompare(right.fullName) == .orderedAscending
        }
    }

    /// The administrators of the chosen cafeteria (read only here: they are made and invited from the website).
    var colleagues: [CafeUser] {
        guard let id = cafe?.id else { return [] }
        let here = assigned(to: id)
        return (data?.users ?? []).filter { here.contains($0.id) && !$0.isAgent }
    }

    /// What an agent may do in the chosen cafeteria.
    func permissions(of user: CafeUser) -> [String] {
        guard let id = cafe?.id else { return [] }
        return (data?.assignments ?? []).first(where: { $0.userId == user.id && $0.cafeteriaId == id })?.permissions ?? []
    }

    /// The cafeterias of this administrator where the agent works.
    func cafeteriaIds(of user: CafeUser) -> [String] {
        let mine = Set(administeredCafes.map { $0.id })
        let found = (data?.assignments ?? []).filter { $0.userId == user.id && mine.contains($0.cafeteriaId) }.map { $0.cafeteriaId }
        return administeredCafes.map { $0.id }.filter { found.contains($0) }
    }

    /// A new agent. Returns the temporary password the server made (shown once, never kept), or nil when it failed.
    func createAgent(name: String, login: String, phone: String, cafeteriaIds: [String], permissions: [String]) async -> IssuedPassword? {
        guard administers else { return nil }
        busy = true
        defer { busy = false }
        let contact = phone.trimmed.isEmpty ? nil : StaffIdentity.contactPhone(phone)
        let body = OpBody(op: "create-user", data: AgentCreate(fullName: name.trimmed, identifier: StaffIdentity.tidy(login), phone: contact, cafeteriaIds: cafeteriaIds, permissions: CafePermissions.clean(permissions)))
        guard let made = await run(asAction: true, { try await api.post(AgentCreated.self, "/api/fushati", body: body) }) else { return nil }
        notice = lang.t("أُنشئ حساب الموظف.", "The staff account was created.")
        await load()
        return IssuedPassword(name: name.trimmed, login: made.loginIdentifier ?? login.trimmed, password: made.temporaryPassword ?? "")
    }

    /// What changed for an agent: only the changed fields are sent (an agent who also works elsewhere can have his permissions changed here, not his name or status).
    func edit(for user: CafeUser, name: String, phone: String, active: Bool, cafeteriaIds: [String], permissions: [String]) -> AgentEdit? {
        // A number that is not a Saudi mobile is never sent (and never taken for «clear the number»).
        if !phone.trimmed.isEmpty && StaffIdentity.contactPhone(phone).isEmpty { return nil }
        let newName: String? = name.trimmed != user.fullName ? name.trimmed : nil
        let typed = phone.trimmed.isEmpty ? "" : StaffIdentity.contactPhone(phone)
        let newPhone: String? = typed != (user.phone ?? "") ? typed : nil
        let newActive: Bool? = active != user.isActive ? active : nil
        let newCafes: [String]? = Set(cafeteriaIds) != Set(self.cafeteriaIds(of: user)) ? cafeteriaIds : nil
        let cleaned = CafePermissions.clean(permissions)
        let newPermissions: [String]? = Set(cleaned) != Set(self.permissions(of: user)) ? cleaned : nil
        if newName == nil && newPhone == nil && newActive == nil && newCafes == nil && newPermissions == nil { return nil }
        return AgentEdit(id: user.id, fullName: newName, phone: newPhone, active: newActive, cafeteriaIds: newCafes, permissions: newPermissions)
    }

    func saveAgent(_ user: CafeUser, change: AgentEdit?) async -> Bool {
        guard administers else { return false }
        guard let change = change else { return true }
        busy = true
        defer { busy = false }
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "edit-user", data: change)) }) != nil else { return false }
        notice = lang.t("حُفظ حساب الموظف.", "The staff account was saved.")
        await load()
        return true
    }

    /// A new temporary password for an agent who forgot his. The old one stops working and he is signed out everywhere.
    func resetAgentPassword(_ user: CafeUser) async -> IssuedPassword? {
        guard administers else { return nil }
        busy = true
        defer { busy = false }
        guard let made = await run(asAction: true, { try await api.post(AgentCreated.self, "/api/fushati", body: OpBody(op: "reset-user", data: UserIdBody(id: user.id))) }) else { return nil }
        await load()
        return IssuedPassword(name: user.fullName, login: made.loginIdentifier ?? StaffIdentity.loginNumber(user.loginIdentifier), password: made.temporaryPassword ?? "")
    }

    /// Removes an account that has no sales, products or transfers behind it; the server refuses otherwise and says to switch it off instead.
    func removeAgent(_ user: CafeUser) async -> Bool {
        guard administers else { return false }
        busy = true
        defer { busy = false }
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "delete-user", data: UserIdBody(id: user.id))) }) != nil else { return false }
        notice = lang.t("حُذف حساب الموظف.", "The staff account was removed.")
        await load()
        return true
    }

    /// The short name of the cafeteria («مقصف البنين»); the official name and the bank account are the system administrator's.
    func saveAlias(_ cafe: StaffCafe, alias: String) async -> Bool {
        guard administers else { return false }
        busy = true
        defer { busy = false }
        guard await run(asAction: true, { try await api.post(Done.self, "/api/fushati", body: OpBody(op: "set-alias", data: CafeAliasBody(id: cafe.id, alias: alias.trimmed))) }) != nil else { return false }
        notice = lang.t("حُفظ الاسم المختصر.", "The short name was saved.")
        await load()
        return true
    }
}
