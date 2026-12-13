import Foundation
import LocalAuthentication
import Security

/// The details typed on the sign-in screen (the email, mobile number or Iqama, and the password) kept for the next sign-in.
struct SavedLogin: Equatable, Codable {
    var identifier: String
    var password: String
}

/// What the phone uses to check the person: a face, a fingerprint, or nothing set up.
enum BiometryKind: Equatable {
    case face
    case touch
    case none
}

enum LoginVaultError: Error, Equatable {
    /// The phone cannot check a face or a fingerprint (none set up, or not allowed).
    case unavailable
    /// The person closed the Face ID check, or it did not recognise them.
    case cancelled
    /// Nothing is saved (or the phone's faces changed, which empties the vault).
    case missing
    case failed(Int32)
}

/// The saved sign-in. Reading it asks the phone to check the person first; the app never sees the details without that check.
protocol LoginVault: AnyObject {
    var biometryKind: BiometryKind { get }
    var hasSavedLogin: Bool { get }
    func save(_ login: SavedLogin) throws
    func load(reason: String) async throws -> SavedLogin
    func forget()
}

/// The real vault: one Keychain item that only opens after Face ID or Touch ID, only on this phone (never in iCloud, never in a backup),
/// and only while a passcode is set. If the faces on the phone change, the item stops opening and the person signs in with the password again.
final class KeychainLoginVault: LoginVault {
    private let service = "com.riadah.khotwa.saved-login"
    private let account = "sign-in"

    init() {}

    var biometryKind: BiometryKind {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else { return .none }
        switch context.biometryType {
        case .faceID: return .face
        case .touchID: return .touch
        default: return .none
        }
    }

    /// Looks for the item without asking for Face ID (the attributes are readable; only the secret is protected).
    var hasSavedLogin: Bool {
        let context = LAContext()
        context.interactionNotAllowed = true
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecUseAuthenticationContext as String: context,
            kSecReturnAttributes as String: true,
        ]
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    func save(_ login: SavedLogin) throws {
        guard biometryKind != .none else { throw LoginVaultError.unavailable }
        forget()
        guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, nil) else {
            throw LoginVaultError.unavailable
        }
        let data = try JSONEncoder().encode(login)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessControl as String: access,
            kSecValueData as String: data,
        ]
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else { throw LoginVaultError.failed(status) }
    }

    func load(reason: String) async throws -> SavedLogin {
        let service = self.service
        let account = self.account
        return try await withCheckedThrowingContinuation { continuation in
            // Reading a protected item shows the Face ID sheet and waits for it, so it must not run on the main thread.
            DispatchQueue.global(qos: .userInitiated).async {
                let context = LAContext()
                context.localizedReason = reason
                let query: [String: Any] = [
                    kSecClass as String: kSecClassGenericPassword,
                    kSecAttrService as String: service,
                    kSecAttrAccount as String: account,
                    kSecUseAuthenticationContext as String: context,
                    kSecReturnData as String: true,
                    kSecMatchLimit as String: kSecMatchLimitOne,
                ]
                var item: CFTypeRef?
                let status = SecItemCopyMatching(query as CFDictionary, &item)
                switch status {
                case errSecSuccess:
                    if let data = item as? Data, let login = try? JSONDecoder().decode(SavedLogin.self, from: data) {
                        continuation.resume(returning: login)
                    } else {
                        continuation.resume(throwing: LoginVaultError.missing)
                    }
                case errSecUserCanceled, errSecAuthFailed, errSecInteractionNotAllowed:
                    continuation.resume(throwing: LoginVaultError.cancelled)
                case errSecItemNotFound:
                    continuation.resume(throwing: LoginVaultError.missing)
                default:
                    continuation.resume(throwing: LoginVaultError.failed(status))
                }
            }
        }
    }

    func forget() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}
