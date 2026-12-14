import SwiftUI

/// One box for every account, as on the website: an email, a mobile number or an Iqama, and the password. Nothing else is said about the
/// accounts here; the server decides which one opens. With Face ID set up, the next sign-in is one look at the phone.
struct SignInView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore

    @State private var identifier = ""
    @State private var password = ""
    @State private var reveal = false
    /// Keep the details behind Face ID for the next time (on by default; only offered when the phone has Face ID or Touch ID).
    @State private var remember = true
    @FocusState private var focus: Field?

    private enum Field { case identifier, password }

    var body: some View {
        ZStack {
            Brand.page.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 0) {
                    header
                    form
                }
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .task {
            // The saved sign-in opens by itself once (a session that ended, or the app opened again), never right after a sign-out.
            await session.signInWithBiometrics(automatic: true)
        }
    }

    private var header: some View {
        ZStack(alignment: .top) {
            Brand.deep
            VStack(spacing: 14) {
                HStack {
                    Spacer()
                    Menu {
                        ForEach(AppLanguage.allCases) { option in
                            Button(option.nativeName) { lang.language = option }
                        }
                    } label: {
                        Label(lang.language.nativeName, systemImage: "globe")
                            .font(.footnote.weight(.semibold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(Color.white.opacity(0.16))
                            .clipShape(Capsule())
                    }
                }
                Image("Logo")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 84, height: 84)
                    .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                Text(lang.t("خطوة", "Khotwa")).font(.largeTitle.weight(.bold)).foregroundColor(.white)
            }
            .padding(.horizontal, 20)
            .padding(.top, 14)
            .padding(.bottom, 36)
        }
        .clipShape(RoundedCorner(radius: 32, corners: [.bottomLeft, .bottomRight]))
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(lang.t("تسجيل الدخول", "Sign in")).font(.title2.weight(.bold))

            if session.hasSavedLogin {
                savedLoginButton
            }

            VStack(alignment: .leading, spacing: 6) {
                Text(lang.t("البريد الإلكتروني أو رقم الجوال أو الإقامة", "Email, mobile number or Iqama")).font(.footnote.weight(.semibold))
                TextField("", text: $identifier)
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .submitLabel(.next)
                    .focused($focus, equals: .identifier)
                    .onSubmit { focus = .password }
                    .padding(14)
                    .background(Brand.card)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .environment(\.layoutDirection, .leftToRight)
                    .multilineTextAlignment(lang.language.isArabic ? .trailing : .leading)
            }

            VStack(alignment: .leading, spacing: 6) {
                Text(lang.t("كلمة المرور", "Password")).font(.footnote.weight(.semibold))
                HStack {
                    Group {
                        if reveal {
                            TextField("", text: $password)
                        } else {
                            SecureField("", text: $password)
                        }
                    }
                    .textContentType(.password)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .submitLabel(.go)
                    .focused($focus, equals: .password)
                    .onSubmit { submit() }
                    .environment(\.layoutDirection, .leftToRight)
                    .multilineTextAlignment(lang.language.isArabic ? .trailing : .leading)
                    Button {
                        reveal.toggle()
                    } label: {
                        Image(systemName: reveal ? "eye.slash" : "eye").foregroundColor(.secondary)
                    }
                    .accessibilityLabel(lang.t("إظهار كلمة المرور", "Show password"))
                }
                .padding(14)
                .background(Brand.card)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            }

            if session.biometryKind != .none {
                Toggle(isOn: $remember) {
                    Label(biometricToggleText, systemImage: biometricIcon)
                        .font(.subheadline)
                }
                .tint(Brand.solid)
            }

            if let text = session.errorText {
                Label(text, systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundColor(Tone.red.ink)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Tone.red.soft)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            Button(action: submit) {
                if session.busy {
                    ProgressView().tint(.white)
                } else {
                    Text(lang.t("دخول", "Sign in"))
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(session.busy || identifier.trimmed.isEmpty || password.isEmpty)
            .padding(.top, 4)

            Link(destination: AppConfig.baseURL.appendingPathComponent("forgot-password")) {
                Text(lang.t("نسيت كلمة المرور؟ افتح الموقع", "Forgot your password? Open the website"))
                    .font(.footnote.weight(.semibold))
                    .frame(maxWidth: .infinity)
            }
            .padding(.top, 6)

            HStack(spacing: 16) {
                Link(lang.t("سياسة الخصوصية", "Privacy policy"), destination: AppConfig.privacyURL(english: !lang.language.isArabic))
                Link(lang.t("شروط الاستخدام", "Terms of use"), destination: AppConfig.termsURL(english: !lang.language.isArabic))
            }
            .font(.caption.weight(.semibold))
            .frame(maxWidth: .infinity)

            Text("v" + AppConfig.version).font(.caption2).foregroundColor(.secondary).frame(maxWidth: .infinity)
        }
        .padding(22)
    }

    /// One press: Face ID, then the saved account opens. «Use another account» forgets the saved details.
    private var savedLoginButton: some View {
        VStack(spacing: 8) {
            Button {
                focus = nil
                Task { await session.signInWithBiometrics() }
            } label: {
                Label(biometricButtonText, systemImage: biometricIcon)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(session.busy)
            Button(lang.t("استخدام حساب آخر", "Use another account")) { session.forgetSavedLogin() }
                .font(.footnote.weight(.semibold))
                .disabled(session.busy)
        }
    }

    private var biometricIcon: String { session.biometryKind == .touch ? "touchid" : "faceid" }

    private var biometricButtonText: String {
        session.biometryKind == .touch
            ? lang.t("الدخول ببصمة الإصبع", "Sign in with Touch ID")
            : lang.t("الدخول ببصمة الوجه", "Sign in with Face ID")
    }

    private var biometricToggleText: String {
        session.biometryKind == .touch
            ? lang.t("حفظ الدخول ببصمة الإصبع", "Save sign-in with Touch ID")
            : lang.t("حفظ الدخول ببصمة الوجه", "Save sign-in with Face ID")
    }

    private func submit() {
        guard !session.busy else { return }
        focus = nil
        Task { await session.signIn(identifier: identifier, password: password, remember: remember && session.biometryKind != .none) }
    }
}

/// A rectangle with only some corners rounded (the header's lower edge).
struct RoundedCorner: Shape {
    var radius: CGFloat
    var corners: UIRectCorner

    func path(in rect: CGRect) -> Path {
        Path(UIBezierPath(roundedRect: rect, byRoundingCorners: corners, cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}
