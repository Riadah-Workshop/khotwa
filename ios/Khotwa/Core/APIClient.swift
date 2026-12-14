import Foundation

/// What can go wrong with a call, in the terms the screens care about.
enum APIError: Error, Equatable {
    /// 401: nobody is signed in (or the session ended: password changed, account switched off).
    case unauthorized
    /// The server refused this person (403): wrong role, or a closed window.
    case refused(String?)
    /// The server said no and told why (400, 404, 409, 429...). The text is the server's own, in Arabic.
    case rejected(String?, problem: String?)
    /// The server is up but could not do it (5xx).
    case unavailable
    /// No connection, timeout, or a certificate problem.
    case offline
    /// The answer was not what the app expects.
    case unreadable
}

/// The answer the server gives for a refusal: {"error": "...", "problem": "..."}.
struct ServerProblem: Decodable {
    let error: String?
    let problem: String?
    let code: String?
}

/// One file of a multipart form.
struct FormFile {
    let field: String
    let filename: String
    let mime: String
    let data: Data
}

/// The one place that talks to the school platform. Cookies are the website's own (HttpOnly session cookie), kept by URLSession's
/// cookie storage; the app never reads, copies or stores a password or a token itself.
final class APIClient {
    static let shared = APIClient()

    private let session: URLSession
    private let baseURL: URL
    private let origin: String

    init(session: URLSession? = nil, baseURL: URL = AppConfig.baseURL, origin: String = AppConfig.origin) {
        if let session = session {
            self.session = session
        } else {
            let configuration = URLSessionConfiguration.default
            configuration.httpCookieStorage = HTTPCookieStorage.shared
            configuration.httpCookieAcceptPolicy = .always
            configuration.httpShouldSetCookies = true
            configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
            configuration.urlCache = nil
            configuration.timeoutIntervalForRequest = 25
            configuration.waitsForConnectivity = false
            configuration.httpAdditionalHeaders = [
                "User-Agent": AppConfig.userAgent,
                "X-Khotwa-App": AppConfig.clientHeader,
                "Accept": "application/json",
            ]
            self.session = URLSession(configuration: configuration)
        }
        self.baseURL = baseURL
        self.origin = origin
    }

    // MARK: Building and sending

    func makeRequest(method: String, path: String, query: [URLQueryItem] = [], body: Data? = nil) -> URLRequest {
        var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)!
        components.path = path
        components.queryItems = query.isEmpty ? nil : query
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        if let body = body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            // The site checks where a write comes from; a browser sends this on its own, the app says it.
            request.setValue(origin, forHTTPHeaderField: "Origin")
        }
        return request
    }

    /// The raw answer: status code and body. Errors that are not about the server's answer (no network) are thrown here.
    func send(_ request: URLRequest) async throws -> (Int, Data) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.unreadable }
            return (http.statusCode, data)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch let error as APIError {
            throw error
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw APIError.offline
        }
    }

    /// Turns a status code into either the body or an error.
    static func check(_ status: Int, _ data: Data) throws -> Data {
        if (200..<300).contains(status) { return data }
        let problem = try? JSONDecoder().decode(ServerProblem.self, from: data)
        switch status {
        case 401: throw APIError.unauthorized
        case 403: throw APIError.refused(problem?.error)
        case 500...599: throw APIError.unavailable
        default: throw APIError.rejected(problem?.error, problem: problem?.problem ?? problem?.code)
        }
    }

    static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.unreadable
        }
    }

    // MARK: Calls

    func get<T: Decodable>(_ type: T.Type, _ path: String, query: [URLQueryItem] = []) async throws -> T {
        let (status, data) = try await send(makeRequest(method: "GET", path: path, query: query))
        return try APIClient.decode(T.self, from: try APIClient.check(status, data))
    }

    func post<T: Decodable, B: Encodable>(_ type: T.Type, _ path: String, body: B) async throws -> T {
        let encoded = try JSONEncoder().encode(body)
        let (status, data) = try await send(makeRequest(method: "POST", path: path, body: encoded))
        return try APIClient.decode(T.self, from: try APIClient.check(status, data))
    }

    /// A form with one file (a transfer receipt): multipart, as a browser would send it.
    func postForm<T: Decodable>(_ type: T.Type, _ path: String, fields: [String: String], file: FormFile) async throws -> T {
        let boundary = "khotwa-" + UUID().uuidString
        var body = Data()
        for (name, value) in fields.sorted(by: { $0.key < $1.key }) {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(file.field)\"; filename=\"\(file.filename)\"\r\nContent-Type: \(file.mime)\r\n\r\n".utf8))
        body.append(file.data)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        var request = makeRequest(method: "POST", path: path, body: body)
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 60
        let (status, data) = try await send(request)
        return try APIClient.decode(T.self, from: try APIClient.check(status, data))
    }

    /// A file the server hands over as it is (a receipt picture or PDF): the bytes and the type the server named.
    func download(_ path: String, query: [URLQueryItem] = []) async throws -> (Data, String) {
        let request = makeRequest(method: "GET", path: path, query: query)
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw APIError.unreadable }
            let body = try APIClient.check(http.statusCode, data)
            let type = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
            return (body, type)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch let error as APIError {
            throw error
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw APIError.offline
        }
    }

    /// The website's own sign-out address: it ends the session on the server. Failure to reach it is not an error for the person.
    func endSession() async {
        _ = try? await send(makeRequest(method: "GET", path: "/logout"))
        forgetCookies()
    }

    func forgetCookies() {
        guard let storage = session.configuration.httpCookieStorage else { return }
        for cookie in storage.cookies(for: baseURL) ?? [] { storage.deleteCookie(cookie) }
    }
}

extension APIError {
    /// A sentence for the person, in the language chosen.
    func message(_ lang: LanguageStore) -> String {
        switch self {
        case .unauthorized:
            return lang.t("انتهت الجلسة. سجّل الدخول من جديد.", "Your session ended. Please sign in again.")
        case .refused(let text), .rejected(let text, _):
            if let text = text, !text.isEmpty {
                // The server writes its refusals in Arabic: in English the app says the ones it knows in English.
                if !lang.language.isArabic, let english = ServerMessages.english(for: text) { return english }
                return text
            }
            return lang.t("لا يمكن إتمام هذا الإجراء.", "This could not be done.")
        case .unavailable:
            return lang.t("الخدمة غير متاحة الآن. حاول بعد قليل.", "The service is not available right now. Try again in a moment.")
        case .offline:
            return lang.t("تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.", "Could not connect. Check your internet and try again.")
        case .unreadable:
            return lang.t("وصلت إجابة غير متوقعة. حدّث التطبيق أو حاول لاحقًا.", "An unexpected answer came back. Update the app or try later.")
        }
    }
}
