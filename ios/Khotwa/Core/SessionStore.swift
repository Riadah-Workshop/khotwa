import Foundation

/// The two sign-in bodies the server reads (POST /api/app/session, /api/app/session/choose).
struct SignInBody: Encodable {
    let identifier: String
    let password: String
}

struct ChooseBody: Encodable {
    let index: Int
}

/// Where the person is in the sign-in gateway. The root view shows a different screen for each.
enum SessionPhase: Equatable {
    /// Asking the server whether the saved session is still good.
    case launching
    /// The server could not be reached at launch: show a retry, never a wrong "signed out".
    case launchFailed(String)
    case signedOut
    /// The same details opened several accounts: the person picks one.
    case choosing([ChoiceAccount])
    case signedIn(Account)
    /// The account is one the app does not open (the system administrator's console is on the website).
    case unsupported(String)
}

@MainActor
final class SessionStore: ObservableObject {
    @Published private(set) var phase: SessionPhase = .launching
    @Published private(set) var busy = false
    @Published var errorText: String?
    /// Face ID (or Touch ID) is set up on this phone, and a sign-in is saved behind it.
    @Published private(set) var hasSavedLogin = false
    @Published private(set) var biometryKind: BiometryKind = .none
    /// True when the sign-in screen must not open Face ID by itself: the person just signed out on purpose, went back from the account
    /// list, or the check was already offered since the app opened. A session that ended while the app was open turns it off again.
    private(set) var skipAutomaticBiometrics = false

    private let api: APIClient
    private let lang: LanguageStore
    /// Nil in the unit tests that do not look at push notifications.
    private var push: PushRegistration?
    /// Nil in the unit tests that do not look at the saved sign-in.
    private var vault: LoginVault?
    /// What was just typed, held in memory until the account is really open (there may still be an account to choose).
    private var pendingLogin: SavedLogin?
    private var rememberPending = false

    nonisolated init(api: APIClient = .shared, lang: LanguageStore, push: PushRegistration? = nil) {
        self.api = api
        self.lang = lang
        self.push = push
    }

    /// The app turns push notifications on for parents (the unit tests leave them off).
    func enablePush() {
        if push == nil { push = PushRegistration.shared }
    }

    /// The app offers Face ID for the next sign-in (the unit tests that do not look at it leave it off).
    func enableSavedLogin(_ vault: LoginVault = KeychainLoginVault()) {
        if self.vault == nil { self.vault = vault }
        refreshVault()
    }

    private func refreshVault() {
        biometryKind = vault?.biometryKind ?? .none
        hasSavedLogin = biometryKind != .none && (vault?.hasSavedLogin ?? false)
    }

    /// The person asked to forget the saved sign-in (or it stopped working).
    func forgetSavedLogin() {
        vault?.forget()
        refreshVault()
    }

    /// At launch: does the saved cookie still open an account? The server decides (it re-checks the account every time).
    func restore() async {
        phase = .launching
        do {
            let answer = try await api.get(SessionAnswer.self, "/api/app/me")
            apply(answer)
        } catch APIError.unauthorized {
            phase = .signedOut
        } catch is CancellationError {
            return
        } catch let error as APIError {
            phase = .launchFailed(error.message(lang))
        } catch {
            phase = .signedOut
        }
    }

    /// `remember` saves the details behind Face ID once the account is open; leaving it off forgets what was saved before.
    func signIn(identifier: String, password: String, remember: Bool = false) async {
        await performSignIn(identifier: identifier, password: password, remember: remember, fromVault: false)
    }

    /// The Face ID button (and the automatic check when the sign-in screen opens): read the saved details and sign in with them.
    func signInWithBiometrics(automatic: Bool = false) async {
        guard let vault = vault, hasSavedLogin, !busy else { return }
        if automatic {
            if skipAutomaticBiometrics { return }
            skipAutomaticBiometrics = true
        }
        errorText = nil
        do {
            let login = try await vault.load(reason: lang.t("افتح خطوة بحسابك المحفوظ", "Open Khotwa with your saved account"))
            await performSignIn(identifier: login.identifier, password: login.password, remember: true, fromVault: true)
        } catch LoginVaultError.cancelled {
            return
        } catch LoginVaultError.missing {
            // The phone's faces changed (or the item was removed): the saved sign-in is gone, so the password is typed again.
            refreshVault()
            errorText = lang.t("تعذر فتح الحساب المحفوظ. اكتب كلمة المرور من جديد.", "The saved account could not be opened. Please type your password again.")
        } catch {
            errorText = lang.t("تعذر استخدام بصمة الوجه الآن. اكتب كلمة المرور.", "Face ID could not be used now. Please type your password.")
        }
    }

    private func performSignIn(identifier: String, password: String, remember: Bool, fromVault: Bool) async {
        let who = identifier.trimmed
        guard !who.isEmpty, !password.isEmpty else {
            errorText = lang.t("اكتب بريدك أو جوالك أو إقامتك وكلمة المرور.", "Enter your email, mobile number or Iqama, and your password.")
            return
        }
        busy = true
        errorText = nil
        defer { busy = false }
        do {
            let request = api.makeRequest(
                method: "POST",
                path: "/api/app/session",
                body: try JSONEncoder().encode(SignInBody(identifier: who, password: password))
            )
            let (status, data) = try await api.send(request)
            if status == 401 {
                if fromVault {
                    // The password was changed since it was saved: the saved copy is useless now.
                    forgetSavedLogin()
                    errorText = lang.t("تغيّرت بيانات الدخول. اكتب كلمة المرور من جديد.", "Your sign-in details changed. Please type your password again.")
                } else {
                    errorText = lang.t("بيانات الدخول غير صحيحة.", "The sign-in details are not correct.")
                }
                return
            }
            if status == 403 {
                errorText = lang.t("هذا الإصدار من التطبيق لم يعد مدعومًا. حدّث التطبيق.", "This version of the app is no longer supported. Please update the app.")
                return
            }
            let body = try APIClient.check(status, data)
            pendingLogin = SavedLogin(identifier: who, password: password)
            rememberPending = remember
            apply(try APIClient.decode(SessionAnswer.self, from: body))
        } catch let error as APIError {
            errorText = error.message(lang)
        } catch {
            errorText = APIError.offline.message(lang)
        }
    }

    func choose(_ account: ChoiceAccount) async {
        busy = true
        errorText = nil
        defer { busy = false }
        do {
            let answer = try await api.post(SessionAnswer.self, "/api/app/session/choose", body: ChooseBody(index: account.index))
            apply(answer)
        } catch APIError.unauthorized {
            // The list expired (twelve hours) or an account in it was switched off.
            discardPendingLogin()
            phase = .signedOut
            errorText = lang.t("انتهت صلاحية القائمة. سجّل الدخول من جديد.", "The list expired. Please sign in again.")
        } catch let error as APIError {
            errorText = error.message(lang)
        } catch {
            errorText = APIError.offline.message(lang)
        }
    }

    /// Back from the account list to the sign-in form.
    func cancelChoice() async {
        await api.endSession()
        pendingLogin = nil
        skipAutomaticBiometrics = true
        phase = .signedOut
        errorText = nil
    }

    func signOut() async {
        busy = true
        await push?.parentSignedOut()
        await api.endSession()
        busy = false
        errorText = nil
        skipAutomaticBiometrics = true
        phase = .signedOut
    }

    /// Any screen calls this when the server answers 401: the session ended while the app was open.
    func sessionEnded() {
        if case .signedIn = phase {
            api.forgetCookies()
            errorText = lang.t("انتهت الجلسة. سجّل الدخول من جديد.", "Your session ended. Please sign in again.")
            skipAutomaticBiometrics = false
            phase = .signedOut
        }
    }

    /// The account is open: keep the typed details behind Face ID when the person asked, or forget the old copy when they did not.
    private func commitPendingLogin() {
        defer { discardPendingLogin() }
        guard let vault = vault, let login = pendingLogin else { return }
        if rememberPending && biometryKind != .none {
            // A failure here only means the next sign-in is by password; nothing is shown.
            try? vault.save(login)
        } else {
            vault.forget()
        }
        refreshVault()
    }

    private func discardPendingLogin() {
        pendingLogin = nil
        rememberPending = false
    }

    private func apply(_ answer: SessionAnswer) {
        switch answer.status {
        case "ready":
            if let account = answer.account {
                if account.kind == .mainAdmin { discardPendingLogin() } else { commitPendingLogin() }
                phase = account.kind == .mainAdmin ? .unsupported(account.role) : .signedIn(account)
                if account.kind == .parent, let push = push { Task { await push.parentSignedIn() } }
            } else {
                phase = .signedOut
            }
        case "choose":
            phase = .choosing(answer.accounts ?? [])
        case "unsupported":
            discardPendingLogin()
            phase = .unsupported(answer.role ?? "main_admin")
        default:
            phase = .signedOut
        }
    }
}
