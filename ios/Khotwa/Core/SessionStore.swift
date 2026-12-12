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

    private let api: APIClient
    private let lang: LanguageStore
    /// Nil in the unit tests that do not look at push notifications.
    private var push: PushRegistration?

    nonisolated init(api: APIClient = .shared, lang: LanguageStore, push: PushRegistration? = nil) {
        self.api = api
        self.lang = lang
        self.push = push
    }

    /// The app turns push notifications on for parents (the unit tests leave them off).
    func enablePush() {
        if push == nil { push = PushRegistration.shared }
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

    func signIn(identifier: String, password: String) async {
        let who = identifier.trimmed
        guard !who.isEmpty, !password.isEmpty else {
            errorText = lang.t("اكتب البريد الإلكتروني أو رقم الجوال وكلمة المرور.", "Enter your email or mobile number and your password.")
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
                errorText = lang.t("بيانات الدخول غير صحيحة.", "The sign-in details are not correct.")
                return
            }
            if status == 403 {
                errorText = lang.t("هذا الإصدار من التطبيق لم يعد مدعومًا. حدّث التطبيق.", "This version of the app is no longer supported. Please update the app.")
                return
            }
            let body = try APIClient.check(status, data)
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
        phase = .signedOut
        errorText = nil
    }

    func signOut() async {
        busy = true
        await push?.parentSignedOut()
        await api.endSession()
        busy = false
        errorText = nil
        phase = .signedOut
    }

    /// Any screen calls this when the server answers 401: the session ended while the app was open.
    func sessionEnded() {
        if case .signedIn = phase {
            api.forgetCookies()
            errorText = lang.t("انتهت الجلسة. سجّل الدخول من جديد.", "Your session ended. Please sign in again.")
            phase = .signedOut
        }
    }

    private func apply(_ answer: SessionAnswer) {
        switch answer.status {
        case "ready":
            if let account = answer.account {
                phase = account.kind == .mainAdmin ? .unsupported(account.role) : .signedIn(account)
                if account.kind == .parent, let push = push { Task { await push.parentSignedIn() } }
            } else {
                phase = .signedOut
            }
        case "choose":
            phase = .choosing(answer.accounts ?? [])
        case "unsupported":
            phase = .unsupported(answer.role ?? "main_admin")
        default:
            phase = .signedOut
        }
    }
}
