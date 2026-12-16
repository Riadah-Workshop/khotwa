import Foundation

/// Student Affairs' account management: the parents' accounts (who may see which children) and the absence officers. The routes are the
/// website's own (app/api/parents, app/api/absence-officers).
@MainActor
final class AccountsStore: RemoteStore {
    /// What is known about the number typed in the parents' screen.
    struct Lookup: Equatable {
        let phone: String
        /// The number already has a parent account (here or in another school).
        let existing: Bool
        /// Its sign-in is locked for now (five wrong passwords).
        let locked: Bool
    }

    /// A temporary password, shown once. It is never kept anywhere but here, and `hideCredential()` forgets it.
    struct Credential: Equatable {
        let phone: String
        let password: String
    }

    // Parents
    @Published private(set) var grants: ParentGrantList?
    @Published private(set) var lookup: Lookup?
    @Published private(set) var credential: Credential?
    @Published private(set) var working = false
    /// The line above the screen after something worked.
    @Published var notice: String?

    // Absence officers
    @Published private(set) var officers: AbsenceOfficerList?
    @Published private(set) var busyOfficer: String?

    // MARK: Parents

    func loadParents() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentGrantList.self, "/api/parents") }) { grants = value }
    }

    /// Asks the server about one number (is there an account, is it locked). A failure only clears the answer: the number can still be acted on.
    func lookUp(_ phone: String) async {
        guard !phone.isEmpty else {
            lookup = nil
            return
        }
        let answer = try? await api.get(ParentGrantList.self, "/api/parents", query: [URLQueryItem(name: "phone", value: phone)])
        guard !Task.isCancelled else { return }
        if let value = answer {
            lookup = Lookup(phone: phone, existing: value.existingParent, locked: value.lockedUntil > Date().timeIntervalSince1970 * 1000)
        } else {
            lookup = nil
        }
    }

    func hideCredential() { credential = nil }

    /// `activate` with the children to link, or `reset`, `disable`, `unlock`. Returns true when it was done.
    @discardableResult
    func actOnParent(_ op: String, phone: String, studentIds: [String]? = nil) async -> Bool {
        guard !working, !phone.isEmpty, ["activate", "reset", "disable", "unlock"].contains(op) else { return false }
        working = true
        notice = nil
        credential = nil
        defer { working = false }
        let body = ParentAccountAct(op: op, phone: phone, studentIds: op == "activate" ? studentIds : nil)
        guard let done = await run(asAction: true, { try await api.post(ParentAccountDone.self, "/api/parents", body: body) }) else { return false }
        if let password = done.temporaryPassword, !password.isEmpty { credential = Credential(phone: phone, password: password) }
        if op == "unlock" || op == "reset" || done.temporaryPassword != nil, lookup?.phone == phone {
            lookup = Lookup(phone: phone, existing: true, locked: false)
        }
        notice = parentNotice(op, done)
        await loadParents()
        await lookUp(phone)
        return true
    }

    private func parentNotice(_ op: String, _ done: ParentAccountDone) -> String {
        switch op {
        case "unlock":
            return done.lifted == true
                ? lang.t("رُفع قفل الدخول. يستطيع ولي الأمر الدخول الآن بكلمة مروره.", "The sign-in lock was lifted. The parent can sign in now with his password.")
                : lang.t("لم يكن الدخول مقفلًا لهذا الرقم.", "The sign-in of this number was not locked.")
        case "reset":
            return lang.t("أُنشئت كلمة مرور مؤقتة جديدة، وسيُطلب من ولي الأمر تغييرها عند الدخول.", "A new temporary password was made. The parent must change it when he signs in.")
        case "disable":
            return lang.t("تم إيقاف وصول هذا الرقم إلى مدرستك فقط.", "This number's access to your school only was switched off.")
        default:
            return done.linkedExisting == true
                ? lang.t("تم ربط الأبناء بهذا الحساب الموجود مسبقًا دون تغيير كلمة المرور.", "The children were linked to the account that already exists. The password is unchanged.")
                : lang.t("تم إنشاء حساب جديد وكلمة مرور مؤقتة.", "A new account and a temporary password were made.")
        }
    }

    // MARK: Absence officers

    func loadOfficers() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(AbsenceOfficerList.self, "/api/absence-officers") }) { officers = value }
    }

    private func officerAct<B: Encodable>(_ id: String?, _ body: B, _ message: (OfficerDone) -> String) async -> Bool {
        guard busyOfficer == nil else { return false }
        busyOfficer = id ?? "add"
        notice = nil
        defer { busyOfficer = nil }
        guard let done = await run(asAction: true, { try await api.post(OfficerDone.self, "/api/absence-officers", body: body) }) else { return false }
        notice = message(done)
        await loadOfficers()
        return true
    }

    private func invitationNotice(_ done: OfficerDone) -> String {
        done.invitationStatus == "failed"
            ? lang.t("حُفظ الحساب لكن تعذر إرسال البريد. استخدم «إعادة إرسال الدعوة» لاحقًا.", "The account was saved but the e-mail could not be sent. Use «Send the invitation again» later.")
            : lang.t("أُرسلت دعوة إلى بريده لتعيين كلمة المرور وتفعيل الحساب.", "An invitation was sent to his e-mail to set a password and activate the account.")
    }

    func addOfficer(name: String, email: String) async -> Bool {
        guard OfficerRules.validName(name), OfficerRules.validEmail(email) else { return false }
        let body = OfficerAdd(fullName: name.trimmed, email: OfficerRules.normalizedEmail(email))
        return await officerAct(nil, body) { [unowned self] done in self.invitationNotice(done) }
    }

    func setOfficerActive(_ id: String, active: Bool) async -> Bool {
        await officerAct(id, OfficerSetActive(id: id, active: active)) { [unowned self] _ in
            active
                ? self.lang.t("أُعيد تفعيل الحساب.", "The account is switched on again.")
                : self.lang.t("أُوقف الحساب وخرج صاحبه فورًا.", "The account is switched off and its owner is signed out at once.")
        }
    }

    func resendInvitation(_ id: String) async -> Bool {
        await officerAct(id, OfficerAct(op: "resend", id: id)) { [unowned self] done in self.invitationNotice(done) }
    }

    func unlockOfficer(_ id: String) async -> Bool {
        await officerAct(id, OfficerAct(op: "unlock", id: id)) { [unowned self] done in
            done.lifted == true
                ? self.lang.t("رُفع قفل الدخول. يستطيع الدخول الآن بكلمة مروره.", "The sign-in lock was lifted. The officer can sign in now with his password.")
                : self.lang.t("لم يكن الدخول مقفلًا.", "The sign-in was not locked.")
        }
    }

    /// Takes the permission away and deletes the account. The e-mail typed is the confirmation the route checks.
    func removeOfficer(_ officer: AbsenceOfficer, typedEmail: String) async -> Bool {
        let typed = OfficerRules.normalizedEmail(typedEmail)
        guard typed == officer.email.lowercased() else { return false }
        return await officerAct(officer.id, OfficerRemove(id: officer.id, confirmEmail: typed)) { [unowned self] _ in
            self.lang.t("سُحبت الصلاحية وحُذف الحساب.", "The permission was removed and the account deleted.")
        }
    }
}
