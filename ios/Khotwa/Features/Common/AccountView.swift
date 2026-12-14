import SwiftUI

/// «حسابي»: who is signed in, the language, the website, the account's data and its deletion, sign out. The same screen in every role's home.
struct AccountView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    var note: String? = nil
    /// When set, the account can change its password from here (sends old, new; returns the error text or nil).
    var changePassword: ((String, String) async -> String?)? = nil
    /// Shown inside another screen's navigation (the staff app's «More»): no navigation stack of its own.
    var embedded = false

    @State private var confirmSignOut = false

    var body: some View {
        if embedded {
            content
        } else {
            NavigationStack { content }
        }
    }

    private var content: some View {
        List {
            Section {
                HStack(spacing: 14) {
                    Image(systemName: RoleStyle.icon(account.kind))
                        .font(.title2.weight(.semibold))
                        .foregroundColor(RoleStyle.tone(account.kind).ink)
                        .frame(width: 54, height: 54)
                        .background(RoleStyle.tone(account.kind).soft)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    VStack(alignment: .leading, spacing: 3) {
                        Text(displayName).font(.headline)
                        Text(RoleStyle.label(account.kind, lang)).font(.subheadline).foregroundColor(.secondary)
                        if !account.school.isEmpty { Text(account.school).font(.footnote).foregroundColor(.secondary) }
                    }
                }
                .padding(.vertical, 4)
            }

            if let note = note {
                Section {
                    Label(note, systemImage: "info.circle.fill").font(.subheadline).foregroundColor(Tone.blue.ink)
                }
            }

            if let change = changePassword {
                Section {
                    NavigationLink {
                        PasswordChangeView(change: change)
                    } label: {
                        Label(lang.t("تغيير كلمة المرور", "Change password"), systemImage: "key.fill")
                    }
                }
            }

            Section(lang.t("اللغة", "Language")) {
                Picker(lang.t("اللغة", "Language"), selection: $lang.language) {
                    ForEach(AppLanguage.allCases) { option in Text(option.nativeName).tag(option) }
                }
                .pickerStyle(.segmented)
            }

            Section {
                Link(destination: AppConfig.baseURL) {
                    Label(lang.t("فتح موقع خطوة", "Open the Khotwa website"), systemImage: "safari")
                }
                Link(destination: AppConfig.privacyURL(english: !lang.language.isArabic)) {
                    Label(lang.t("سياسة الخصوصية", "Privacy policy"), systemImage: "hand.raised")
                }
                Link(destination: AppConfig.termsURL(english: !lang.language.isArabic)) {
                    Label(lang.t("شروط الاستخدام", "Terms of use"), systemImage: "doc.text")
                }
            }

            // The account's own data and its deletion (App Store guideline 5.1.1(v)): the website's pages, opened in Safari, where the
            // person signs in and is brought back (lib/account-lifecycle.ts). The system administrator's account is not deleted here.
            if account.kind != .mainAdmin {
                Section {
                    if [.deputy, .manager, .absenceOfficer].contains(account.kind) {
                        Link(destination: webPage("account")) {
                            Label(lang.t("الاسم والبريد وكلمة المرور", "Name, e-mail and password"), systemImage: "person.text.rectangle")
                        }
                    }
                    Link(destination: webPage("account/data")) {
                        Label(lang.t("تنزيل بياناتي", "Download my data"), systemImage: "square.and.arrow.down")
                    }
                    Link(destination: webPage("account/delete")) {
                        Label(lang.t("حذف الحساب", "Delete account"), systemImage: "trash").foregroundColor(.red)
                    }
                } footer: {
                    Text(lang.t("حسابك أنشأته المدرسة: يصل طلب الحذف إلى مدير النظام لينفذه خلال 30 يومًا.", "The school created your account: a deletion request reaches the system administrator, who acts on it within 30 days."))
                }
            }

            Section {
                Button(role: .destructive) {
                    confirmSignOut = true
                } label: {
                    Label(lang.t("تسجيل الخروج", "Sign out"), systemImage: "rectangle.portrait.and.arrow.right")
                }
                .disabled(session.busy)
            } footer: {
                Text(lang.t("إصدار التطبيق ", "App version ") + AppConfig.version).frame(maxWidth: .infinity)
            }
        }
        .navigationTitle(lang.t("حسابي", "My account"))
        .confirmationDialog(lang.t("تسجيل الخروج من خطوة؟", "Sign out of Khotwa?"), isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button(lang.t("تسجيل الخروج", "Sign out"), role: .destructive) { Task { await session.signOut() } }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
    }

    /// A page of the website, in the app's language.
    private func webPage(_ path: String) -> URL {
        var parts = URLComponents(url: AppConfig.baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)
        if lang.language == .en { parts?.queryItems = [URLQueryItem(name: "lang", value: "en")] }
        return parts?.url ?? AppConfig.baseURL
    }

    private var displayName: String {
        if !account.name.isEmpty { return account.name }
        if account.kind == .parent {
            return lang.t("ولي الأمر", "Parent") + (account.phoneTail.isEmpty ? "" : "  •••" + account.phoneTail)
        }
        return RoleStyle.label(account.kind, lang)
    }
}

/// The home of the accounts whose tools are not in the app yet (cafeteria management and staff): their account, and where to go.
struct LimitedHome: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account

    var body: some View {
        AccountView(
            account: account,
            note: lang.t(
                "أدوات فسحتي (الكاشير والتقارير والمخزون) متاحة على موقع خطوة حاليًا، وستصل إلى التطبيق في إصدار قادم.",
                "The Fushati tools (till, reports, stock) are on the Khotwa website for now and will arrive in the app in a later version."
            )
        )
    }
}
