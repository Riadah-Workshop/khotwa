import Foundation

/// The system administrator's data: the schools and the accounts of every school, and the changes the app may make (the website's `/api/admin`).
@MainActor
final class AdminStore: RemoteStore {
    @Published private(set) var overview: AdminOverview?
    /// The id of the thing being changed (a school, an account, or «new»): one change at a time.
    @Published private(set) var busy: String?
    @Published var notice: String?

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(AdminOverview.self, "/api/admin") }) { overview = value }
    }

    func school(_ id: String) -> AdminSchool? { overview?.schools.first { $0.id == id } }

    func accounts(of schoolId: String) -> [AdminAccount] { (overview?.accounts ?? []).filter { $0.schoolId == schoolId } }

    private func send<D: Encodable>(_ op: String, _ data: D, key: String, _ message: (AdminDone) -> String) async -> Bool {
        guard busy == nil else { return false }
        busy = key
        notice = nil
        defer { busy = nil }
        let body = AdminCommand(op: op, data: data)
        guard let done = await run(asAction: true, { try await api.post(AdminDone.self, "/api/admin", body: body) }) else { return false }
        notice = message(done)
        await load()
        return true
    }

    // MARK: Schools

    func createSchool(name: String, region: String, city: String, stage: String) async -> Bool {
        guard name.trimmed.count >= 3, name.trimmed.count <= 180, SaudiLocations.valid(region: region, city: city), AdminLabels.stages.contains(stage) else { return false }
        let data = AdminCreateSchool(name: name.trimmed, region: region, city: city, stage: stage)
        return await send("create-school", data, key: "new-school") { [unowned self] done in
            let code = done.code ?? ""
            return self.lang.t("أُنشئت المدرسة. رمزها: ", "The school was created. Its code: ") + code
        }
    }

    /// The name, code, stage and whether it works. The place is sent as it is: the website's own form changes it, not this one.
    func editSchool(_ school: AdminSchool, name: String, code: String, stage: String, active: Bool) async -> Bool {
        let cleanCode = code.trimmed.uppercased()
        guard name.trimmed.count >= 3, name.trimmed.count <= 180, AdminLabels.stages.contains(stage), AdminRules.validCode(cleanCode) else { return false }
        let data = AdminEditSchool(id: school.id, name: name.trimmed, code: cleanCode, active: active, region: school.region ?? "", city: school.city ?? "", stage: stage)
        return await send("edit-school", data, key: school.id) { [unowned self] _ in self.lang.t("حُفظت بيانات المدرسة.", "The school was saved.") }
    }

    // MARK: Accounts

    func createAccount(role: String, schoolId: String, fullName: String, email: String) async -> Bool {
        guard OfficerRules.validName(fullName), OfficerRules.validEmail(email), ["deputy", "manager", "absence_officer"].contains(role) else { return false }
        let data = AdminCreateAccount(schoolId: schoolId, fullName: fullName.trimmed, email: OfficerRules.normalizedEmail(email))
        return await send(AdminLabels.createOp(role), data, key: "new-account") { [unowned self] done in self.invitationNotice(done) }
    }

    /// Switches an account off or on, keeping its school and name.
    func setActive(_ account: AdminAccount, active: Bool) async -> Bool {
        let data = AdminEditAccount(id: account.id, schoolId: account.schoolId, fullName: account.fullName, active: active)
        return await send("edit-account", data, key: account.id) { [unowned self] _ in
            active ? self.lang.t("أُعيد تفعيل الحساب.", "The account is switched on again.") : self.lang.t("أُوقف الحساب وخرج صاحبه فورًا.", "The account is switched off and its owner is signed out at once.")
        }
    }

    /// A new invitation link (an account that never activated) or a password reset link (one that did).
    func resend(_ account: AdminAccount) async -> Bool {
        let op = account.activated ? "reset-deputy" : "resend-account"
        return await send(op, AdminAccountId(id: account.id), key: account.id) { [unowned self] done in self.invitationNotice(done) }
    }

    func unlock(_ account: AdminAccount) async -> Bool {
        await send("unlock-signin", AdminAccountId(id: account.id), key: account.id) { [unowned self] done in
            done.lifted == true
                ? self.lang.t("رُفع قفل الدخول. يستطيع الدخول الآن بكلمة مروره.", "The sign-in lock was lifted. He can sign in now with his password.")
                : self.lang.t("لم يكن الدخول مقفلًا.", "The sign-in was not locked.")
        }
    }

    /// Lifts the lock on whatever its owner signs in with. Nothing else changes: the password stays and nobody is signed out.
    func unlock(identifier: String) async -> Bool {
        let text = identifier.trimmed
        guard text.count >= 3, text.count <= 100 else { return false }
        return await send("unlock-signin", AdminUnlockIdentifier(identifier: text), key: "lock-by-identifier") { [unowned self] done in
            done.lifted == true
                ? self.lang.t("رُفع قفل الدخول.", "The sign-in lock was lifted.")
                : self.lang.t("لم يكن الدخول مقفلًا لهذا الحساب.", "The sign-in of this account was not locked.")
        }
    }

    private func invitationNotice(_ done: AdminDone) -> String {
        done.invitationStatus == "failed"
            ? lang.t("حُفظ الحساب لكن تعذر إرسال البريد. استخدم «إعادة إرسال الدعوة» لاحقًا.", "The account was saved but the e-mail could not be sent. Use «Send the invitation again» later.")
            : lang.t("أُرسلت دعوة إلى بريده لتعيين كلمة المرور وتفعيل الحساب.", "An invitation was sent to his e-mail to set a password and activate the account.")
    }
}

enum AdminRules {
    /// The school code the website accepts: 2 to 25 capital letters, digits or dashes.
    static func validCode(_ code: String) -> Bool {
        guard (2 ... 25).contains(code.count) else { return false }
        return code.allSatisfy { ($0.isASCII && $0.isUppercase) || ($0.isASCII && $0.isNumber) || $0 == "-" }
    }
}
