import SwiftUI

/// Arabic and English, chosen by the person (first launch follows the phone's language). Every screen asks `t(arabic, english)`.
enum AppLanguage: String, CaseIterable, Identifiable {
    case ar
    case en

    var id: String { rawValue }
    var isArabic: Bool { self == .ar }
    var layoutDirection: LayoutDirection { self == .ar ? .rightToLeft : .leftToRight }
    /// Latin digits in both languages, as on the website.
    var locale: Locale { Locale(identifier: self == .ar ? "ar-u-nu-latn" : "en") }
    var nativeName: String { self == .ar ? "العربية" : "English" }

    static func fromSystem() -> AppLanguage {
        let first = Locale.preferredLanguages.first ?? "ar"
        return first.hasPrefix("en") ? .en : .ar
    }
}

final class LanguageStore: ObservableObject {
    private static let key = "khotwa.language"

    @Published var language: AppLanguage {
        didSet { UserDefaults.standard.set(language.rawValue, forKey: LanguageStore.key) }
    }

    init() {
        if let saved = UserDefaults.standard.string(forKey: LanguageStore.key), let value = AppLanguage(rawValue: saved) {
            language = value
        } else {
            language = AppLanguage.fromSystem()
        }
    }

    func t(_ arabic: String, _ english: String) -> String {
        language == .ar ? arabic : english
    }
}
