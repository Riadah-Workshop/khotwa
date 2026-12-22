import SwiftUI

/// The gateway. The server tells which kind of account signed in; this view opens the matching home (RoleRouter).
struct RootView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore

    var body: some View {
        Group {
            switch session.phase {
            case .launching:
                LaunchView()
            case .launchFailed(let message):
                LaunchFailedView(message: message)
            case .signedOut:
                SignInView()
            case .choosing(let accounts):
                ChooseAccountView(accounts: accounts)
            case .signedIn(let account):
                // A new language is a new layout direction. The lists inside the tabs are UIKit views that keep the old direction when it
                // changes under them (the text came out mirrored), so the home is built again from scratch when the language changes.
                // The session lives above this view, so nobody is signed out; the home opens on its first tab.
                RoleRouter(account: account)
                    .id(lang.language)
            case .unsupported(let role):
                UnsupportedView(role: role)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: session.phase)
    }
}

/// Which home each kind of account opens. One place, so a new role is one new case.
struct RoleRouter: View {
    let account: Account

    var body: some View {
        switch account.kind {
        case .parent:
            // A parent on the school's temporary password chooses a new one first; the server refuses everything else until then.
            if account.mustChangePassword == true {
                ParentPasswordFirst(account: account)
            } else {
                ParentHome(account: account)
            }
        case .manager:
            ManagerHome(account: account)
        case .absenceOfficer:
            AbsenceHome(account: account)
        case .busStaff:
            // The bus staff's screens (the operator, the driver, the escort) come with the app's own bus screens; until then the website serves them.
            UnsupportedView(role: account.role)
        case .deputy:
            StaffHome(account: account)
        case .fushatiAdmin, .fushatiAgent:
            CafeStaffHome(account: account)
        case .mainAdmin:
            AdminHome(account: account)
        case .unknown:
            UnsupportedView(role: account.role)
        }
    }
}

struct LaunchView: View {
    var body: some View {
        ZStack {
            Brand.deep.ignoresSafeArea()
            VStack(spacing: 18) {
                Image("Logo")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 96, height: 96)
                    .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                ProgressView().tint(.white)
            }
        }
    }
}

struct LaunchFailedView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let message: String

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            EmptyState(icon: "wifi.exclamationmark", title: message)
            Button(lang.t("إعادة المحاولة", "Try again")) { Task { await session.restore() } }
                .buttonStyle(PrimaryButtonStyle())
                .padding(.horizontal, 40)
            Spacer()
        }
        .background(Brand.page.ignoresSafeArea())
    }
}
