import Foundation

/// The base of every screen's data holder: runs one call and turns a failure into text. A 401 ends the session (the gateway shows sign-in).
@MainActor
class RemoteStore: ObservableObject {
    /// The first load, or a refresh: drives the spinner.
    @Published var loading = false
    /// A load that failed: the screen shows it with a retry.
    @Published var loadError: String?
    /// A change that failed (a leave request, a mark): the screen shows it in an alert.
    @Published var actionError: String?

    let api: APIClient
    private(set) var lang = LanguageStore()
    private weak var session: SessionStore?

    nonisolated init(api: APIClient = .shared) {
        self.api = api
    }

    func attach(session: SessionStore, lang: LanguageStore) {
        self.session = session
        self.lang = lang
    }

    /// Runs `work`; on failure returns nil and sets the error text the caller chose (`asAction`: an alert, otherwise the retry box).
    func run<T>(asAction: Bool = false, _ work: () async throws -> T) async -> T? {
        do {
            return try await work()
        } catch APIError.unauthorized {
            session?.sessionEnded()
            return nil
        } catch is CancellationError {
            return nil
        } catch let error as APIError {
            if asAction { actionError = error.message(lang) } else { loadError = error.message(lang) }
            return nil
        } catch {
            let text = APIError.offline.message(lang)
            if asAction { actionError = text } else { loadError = text }
            return nil
        }
    }
}
