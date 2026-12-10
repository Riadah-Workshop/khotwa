import Foundation

/// Where the app talks to and which version it is. The host comes from Info.plist (KhotwaHost, set in project.yml), never from the user.
enum AppConfig {
    static var host: String {
        let value = Bundle.main.object(forInfoDictionaryKey: "KhotwaHost") as? String
        if let value = value, !value.isEmpty, !value.hasPrefix("$(") { return value }
        return "khotwa-ksa.com"
    }

    static var origin: String { "https://" + host }
    static var baseURL: URL { URL(string: origin)! }

    /// «1.0.0»: the server reads it from the X-Khotwa-App header and the user agent (digits and dots only).
    static var version: String {
        let value = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        if let value = value, !value.isEmpty { return value }
        return "1.0.0"
    }

    static var userAgent: String { "KhotwaApp/" + version + " (ios)" }
    static var clientHeader: String { "ios/" + version }
}
