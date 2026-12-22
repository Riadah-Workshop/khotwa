import SwiftUI

/// The same details opened more than one account (for example a school manager who is also a parent): pick which to open.
struct ChooseAccountView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let accounts: [ChoiceAccount]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(lang.t("هذه البيانات تفتح أكثر من حساب. اختر الحساب الذي تريد فتحه.", "These details open more than one account. Choose the one to open."))
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                    ForEach(accounts) { account in
                        Button {
                            Task { await session.choose(account) }
                        } label: {
                            row(account)
                        }
                        .buttonStyle(.plain)
                        .disabled(session.busy)
                    }
                    if let text = session.errorText {
                        Text(text).font(.subheadline).foregroundColor(Tone.red.ink)
                    }
                }
                .padding(20)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("اختر الحساب", "Choose an account"))
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("رجوع", "Back")) { Task { await session.cancelChoice() } }
                }
            }
        }
    }

    private func row(_ account: ChoiceAccount) -> some View {
        HStack(spacing: 14) {
            Image(systemName: RoleStyle.icon(account.kind))
                .font(.title3.weight(.semibold))
                .foregroundColor(RoleStyle.tone(account.kind).ink)
                .frame(width: 46, height: 46)
                .background(RoleStyle.tone(account.kind).soft)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                Text(lang.t(account.label, account.labelEn)).font(.headline)
                if !account.school.isEmpty { Text(account.school).font(.subheadline).foregroundColor(.secondary) }
                if !account.name.isEmpty { Text(account.name).font(.footnote).foregroundColor(.secondary) }
                if !account.phoneTail.isEmpty { Text("•••" + account.phoneTail).font(.footnote).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight) }
            }
            Spacer()
            Image(systemName: lang.language.isArabic ? "chevron.left" : "chevron.right").foregroundColor(.secondary)
        }
        .card()
    }
}

/// The account is one the app does not open.
struct UnsupportedView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let role: String

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            if role == AppRole.busStaff.rawValue {
                EmptyState(
                    icon: "bus.fill",
                    title: lang.t("حساب النقل المدرسي على الموقع", "School transport accounts use the website"),
                    message: lang.t("شاشات المشغّل والسائق والمرافق متاحة على موقع خطوة. افتحه من متصفح الجوال.", "The operator's, driver's and escort's screens are on the Khotwa website. Open it in your phone's browser.")
                )
            } else {
                EmptyState(
                    icon: "desktopcomputer",
                    title: lang.t("لوحة مدير النظام على الموقع", "The administrator console is on the website"),
                    message: lang.t("لأمان النظام، لا يفتح التطبيق حساب مدير النظام. استخدم موقع خطوة من الحاسب.", "For safety the app does not open the system administrator's account. Use the Khotwa website on a computer.")
                )
            }
            Link(destination: AppConfig.baseURL) {
                Label(lang.t("فتح الموقع", "Open the website"), systemImage: "safari")
            }
            .buttonStyle(SoftButtonStyle())
            Button(lang.t("رجوع", "Back")) { Task { await session.signOut() } }
                .buttonStyle(PrimaryButtonStyle())
                .padding(.horizontal, 40)
            Spacer()
        }
        .background(Brand.page.ignoresSafeArea())
    }
}

/// The colour and icon of each kind of account.
enum RoleStyle {
    static func icon(_ role: AppRole) -> String {
        switch role {
        case .parent: return "figure.2.and.child.holdinghands"
        case .manager: return "chart.bar.xaxis"
        case .deputy: return "person.text.rectangle"
        case .absenceOfficer: return "checklist"
        case .busStaff: return "bus.fill"
        case .fushatiAdmin, .fushatiAgent: return "cup.and.saucer.fill"
        case .mainAdmin: return "gearshape.fill"
        case .unknown: return "person.fill"
        }
    }

    static func tone(_ role: AppRole) -> Tone {
        switch role {
        case .parent: return .teal
        case .manager: return .blue
        case .deputy: return .green
        case .absenceOfficer: return .red
        case .busStaff: return .amber
        case .fushatiAdmin, .fushatiAgent: return .amber
        case .mainAdmin: return .violet
        case .unknown: return .slate
        }
    }

    static func label(_ role: AppRole, _ lang: LanguageStore) -> String {
        switch role {
        case .parent: return lang.t("ولي أمر", "Parent")
        case .manager: return lang.t("مدير المدرسة", "School manager")
        case .deputy: return lang.t("وكيل شؤون الطلاب", "Student Affairs Agent")
        case .absenceOfficer: return lang.t("مسؤول الغياب", "Absence officer")
        case .busStaff: return lang.t("النقل المدرسي", "School transport")
        case .fushatiAdmin: return lang.t("مدير فسحتي", "Fushati manager")
        case .fushatiAgent: return lang.t("موظف فسحتي", "Fushati staff")
        case .mainAdmin: return lang.t("مدير النظام", "System administrator")
        case .unknown: return lang.t("حساب", "Account")
        }
    }
}
