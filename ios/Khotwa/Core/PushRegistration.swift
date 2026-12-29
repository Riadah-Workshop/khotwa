import Foundation
import UIKit
import UserNotifications

/// What the app tells the server (POST /api/parent/push). Fields left out are not sent.
struct PushBody: Encodable {
    let op: String
    let token: String
    var environment: String?
    var appVersion: String?
}

struct PushAnswer: Decodable {
    let ok: Bool?
}

enum PushToken {
    /// Apple hands the token over as bytes; the server stores it as lower-case hex text (64 characters today).
    static func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }
}

/// The two things the phone itself does, so the rest can be tested without a permission dialog.
@MainActor
protocol PushSystem: AnyObject {
    /// True when the parent allows notifications (asks once; a "no" is respected and never asked again).
    func askPermission() async -> Bool
    /// Asks Apple for this phone's token; the answer arrives in AppDelegate.
    func registerWithApple()
}

@MainActor
final class LivePushSystem: PushSystem {
    func askPermission() async -> Bool {
        let center = UNUserNotificationCenter.current()
        let current = await center.notificationSettings()
        switch current.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            return true
        case .denied:
            return false
        default:
            return (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        }
    }

    func registerWithApple() {
        UIApplication.shared.registerForRemoteNotifications()
    }
}

/// Push notifications are for parents only. After a parent signs in the app asks for permission, gets the phone's token from Apple and gives it
/// to the server; when the parent signs out the token is taken back, so the next person using the phone gets nothing meant for the last one.
/// Nothing here ever blocks or fails sign-in: with no permission, no network or no token the app simply works as before.
@MainActor
final class PushRegistration {
    static let shared = PushRegistration(system: LivePushSystem())

    private let api: APIClient
    private let system: PushSystem
    private(set) var token: String?
    private var parentIsSignedIn = false
    private var sentToken: String?

    init(api: APIClient = .shared, system: PushSystem) {
        self.api = api
        self.system = system
    }

    /// A phone built from Xcode talks to Apple's test servers; TestFlight and the App Store builds talk to the real ones.
    static var environment: String {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }

    func parentSignedIn() async {
        parentIsSignedIn = true
        guard await system.askPermission() else { return }
        system.registerWithApple()
        await sendToken()
    }

    /// Apple answered (AppDelegate calls this each launch and whenever the token changes).
    func tokenArrived(_ data: Data) async {
        token = PushToken.hex(data)
        await sendToken()
    }

    func parentSignedOut() async {
        parentIsSignedIn = false
        sentToken = nil
        guard let token = token else { return }
        let body = PushBody(op: "unregister", token: token)
        _ = try? await api.post(PushAnswer.self, "/api/parent/push", body: body)
    }

    private func sendToken() async {
        guard parentIsSignedIn, let token = token, token != sentToken else { return }
        let body = PushBody(op: "register", token: token, environment: PushRegistration.environment, appVersion: AppConfig.version)
        do {
            _ = try await api.post(PushAnswer.self, "/api/parent/push", body: body)
            sentToken = token
        } catch {
            // The next sign-in or launch tries again.
        }
    }
}

/// Receives Apple's answers and shows a notice that arrives while the app is open.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil {
            UNUserNotificationCenter.current().delegate = self
            // The system may start the app in the background (a significant location change) while a driver's trip is open: the trip carries on from here.
            Task { @MainActor in BusTracker.shared.resumeAfterLaunch() }
        }
        return true
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil {
            Task { @MainActor in BusTracker.shared.sendPending() }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Task { @MainActor in await PushRegistration.shared.tokenArrived(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // No token, no push: the app works as before.
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound, .list]
    }
}
