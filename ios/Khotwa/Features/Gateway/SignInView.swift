import SwiftUI

/// One box for every account, as on the website: an email (Student Affairs, the school manager, the absence officer, cafeteria management)
/// or a mobile number (parents, cafeteria staff) and the password. The server decides which account opens.
struct SignInView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore

    @State private var identifier = ""
    @State private var password = ""
    @State private var reveal = false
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
                Text(lang.t("منصة المدرسة: شؤون الطلاب والحضور والتواصل مع أولياء الأمور", "The school platform: students, attendance and parents"))
                    .font(.subheadline)
                    .foregroundColor(.white.opacity(0.85))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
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
            Text(lang.t("بالبريد الإلكتروني أو رقم الجوال. يفتح التطبيق الصفحة المناسبة لحسابك.", "With your email or mobile number. The app opens the right home for your account."))
                .font(.subheadline)
                .foregroundColor(.secondary)

            VStack(alignment: .leading, spacing: 6) {
                Text(lang.t("البريد الإلكتروني أو رقم الجوال", "Email or mobile number")).font(.footnote.weight(.semibold))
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

            Link(destination: AppConfig.baseURL.appendingPathComponent("login")) {
                Text(lang.t("نسيت كلمة المرور؟ افتح الموقع", "Forgot your password? Open the website"))
                    .font(.footnote.weight(.semibold))
                    .frame(maxWidth: .infinity)
            }
            .padding(.top, 6)

            Text("v" + AppConfig.version).font(.caption2).foregroundColor(.secondary).frame(maxWidth: .infinity)
        }
        .padding(22)
    }

    private func submit() {
        guard !session.busy else { return }
        focus = nil
        Task { await session.signIn(identifier: identifier, password: password) }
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
