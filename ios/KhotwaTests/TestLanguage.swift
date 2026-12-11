import XCTest
@testable import Khotwa

/// A language for one test. The app keeps the chosen language in UserDefaults, so the saved choice is put back when the test ends.
@MainActor
enum TestLanguage {
    static func make(_ language: AppLanguage, for test: XCTestCase) -> LanguageStore {
        let key = "khotwa.language"
        let saved = UserDefaults.standard.string(forKey: key)
        let store = LanguageStore()
        store.language = language
        test.addTeardownBlock {
            if let value = saved {
                UserDefaults.standard.set(value, forKey: key)
            } else {
                UserDefaults.standard.removeObject(forKey: key)
            }
        }
        return store
    }
}
