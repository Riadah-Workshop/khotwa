import SwiftUI

@main
struct KhotwaApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var language: LanguageStore
    @StateObject private var session: SessionStore

    init() {
        let language = LanguageStore()
        _language = StateObject(wrappedValue: language)
        _session = StateObject(wrappedValue: SessionStore(lang: language))
    }

    var body: some Scene {
        WindowGroup {
            if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil {
                // Unit tests run inside the app process: the app itself stays quiet and makes no network calls.
                Color.clear
            } else {
                RootView()
                    .environmentObject(language)
                    .environmentObject(session)
                    .environment(\.layoutDirection, language.language.layoutDirection)
                    .environment(\.locale, language.language.locale)
                    .task {
                        await session.enablePush()
                        await session.enableSavedLogin()
                        await session.restore()
                    }
            }
        }
    }
}
