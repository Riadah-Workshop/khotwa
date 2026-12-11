import SwiftUI

/// «المزيد»: the Student Affairs agent's other work (leave requests, and the rest as it arrives) and the account.
struct StaffMoreScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    let note: String
    @ObservedObject var leave: LeaveReviewStore

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        LeaveReviewScreen(store: leave)
                    } label: {
                        row(lang.t("طلبات الاستئذان", "Leave requests"), icon: "door.left.hand.open", tone: .amber, badge: leave.pending)
                    }
                } header: {
                    Text(lang.t("الخدمات", "Services"))
                }
                Section {
                    NavigationLink {
                        AccountView(account: account, note: note, embedded: true)
                    } label: {
                        row(lang.t("حسابي", "My account"), icon: "person.crop.circle", tone: .slate, badge: 0)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(lang.t("المزيد", "More"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func row(_ title: String, icon: String, tone: Tone, badge: Int) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.body.weight(.semibold))
                .foregroundColor(tone.ink)
                .frame(width: 34, height: 34)
                .background(tone.soft)
                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
            Text(title)
            Spacer()
            if badge > 0 {
                Text(String(badge))
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2)
                    .background(Tone.red.ink)
                    .clipShape(Capsule())
            }
        }
    }
}
