import SwiftUI

/// «تغيير كلمة المرور»: the current password and a new one. The server ends every session of the account when it changes, so the
/// app signs out afterwards and the person signs in again with the new one.
struct PasswordChangeView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    /// Sends the change; returns the error text, or nil when it worked.
    let change: (String, String) async -> String?

    @State private var current = ""
    @State private var fresh = ""
    @State private var again = ""
    @State private var working = false
    @State private var error: String?
    @State private var finished = false

    var body: some View {
        Form {
            Section(footer: Text(lang.t("12 حرفًا على الأقل: حروف إنجليزية وأرقام ورموز فقط.", "At least 12 characters: English letters, digits and symbols only."))) {
                SecureField(lang.t("كلمة المرور الحالية", "Current password"), text: $current)
                    .textContentType(.password)
                SecureField(lang.t("كلمة المرور الجديدة", "New password"), text: $fresh)
                    .textContentType(.newPassword)
                SecureField(lang.t("أعد كتابة الجديدة", "New password again"), text: $again)
                    .textContentType(.newPassword)
            }
            if let problem = problem {
                Section { Label(problem, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
            }
            if let error = error {
                Section { Text(error).foregroundColor(Tone.red.ink) }
            }
            Section {
                Button {
                    Task { await send() }
                } label: {
                    HStack {
                        Spacer()
                        if working { ProgressView() } else { Text(lang.t("حفظ كلمة المرور", "Save password")).font(.headline) }
                        Spacer()
                    }
                }
                .disabled(!canSend)
            }
        }
        .navigationTitle(lang.t("تغيير كلمة المرور", "Change password"))
        .navigationBarTitleDisplayMode(.inline)
        .alert(lang.t("تم تغيير كلمة المرور", "Password changed"), isPresented: $finished) {
            Button(lang.t("تسجيل الدخول", "Sign in"), role: .cancel) { Task { await session.signOut() } }
        } message: {
            Text(lang.t("سجّل الدخول من جديد بكلمة المرور الجديدة.", "Sign in again with your new password."))
        }
    }

    /// What is wrong with the new password, before the server is asked.
    private var problem: String? {
        guard !fresh.isEmpty else { return nil }
        if fresh.unicodeScalars.contains(where: { $0.value < 0x20 || $0.value > 0x7E }) {
            return lang.t("استخدم حروفًا إنجليزية وأرقامًا ورموزًا فقط.", "Use English letters, digits and symbols only.")
        }
        if fresh.count < 12 { return lang.t("كلمة المرور الجديدة أقصر من 12 حرفًا.", "The new password is shorter than 12 characters.") }
        if !again.isEmpty, again != fresh { return lang.t("كلمتا المرور غير متطابقتين.", "The two passwords do not match.") }
        return nil
    }

    private var canSend: Bool {
        !working && !current.isEmpty && fresh.count >= 12 && again == fresh && problem == nil
    }

    private func send() async {
        working = true
        error = nil
        defer { working = false }
        if let text = await change(current, fresh) {
            error = text
        } else {
            current = ""; fresh = ""; again = ""
            finished = true
        }
    }
}
