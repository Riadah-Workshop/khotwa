import SwiftUI

/// «الإدارة»: for the cafeteria's administrator. The staff and what each may do, the short name of the cafeteria, who is at the cafeteria now,
/// the subscription (to read) and the stock desk. Creating cafeterias, their bank account, the administrators and the payments stay on the website.
struct CafeAdminScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    @State private var renaming = false

    private var canSeeStock: Bool { store.can("inventory_view") || store.can("inventory_manage") }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let notice = store.notice {
                    AlertStrip(text: notice, icon: "checkmark.circle.fill", tone: .green)
                }
                if let cafe = store.cafe { cafeteriaCard(cafe) }
                NavigationLink {
                    CafeStaffListScreen(store: store)
                } label: {
                    AdminRow(icon: "person.2.fill", tone: .blue, title: lang.t("الموظفون وصلاحياتهم", "Staff and what they may do"), detail: lang.t("إنشاء حساب، كلمة مرور مؤقتة، إيقاف", "Create an account, a temporary password, switch off"), badge: store.staff.filter { $0.waitingForFirstSignIn }.count)
                }
                .buttonStyle(.plain)
                NavigationLink {
                    CafePresenceScreen(store: store, admin: admin)
                } label: {
                    AdminRow(icon: "mappin.and.ellipse", tone: .green, title: lang.t("الحضور في المقصف", "Presence at the cafeteria"), detail: lang.t("من وصل ومتى غادر", "Who arrived and when they left"))
                }
                .buttonStyle(.plain)
                if canSeeStock {
                    NavigationLink {
                        StockDeskScreen(store: store, admin: admin)
                    } label: {
                        AdminRow(icon: "shippingbox.fill", tone: .amber, title: lang.t("مكتب المخزون", "Stock desk"), detail: lang.t("استلام وإرجاع وهدر وجرد بالباركود", "Receive, return, waste and count with the barcode"))
                    }
                    .buttonStyle(.plain)
                }
                NavigationLink {
                    CafeSubscriptionScreen(admin: admin)
                } label: {
                    AdminRow(icon: "creditcard.fill", tone: .violet, title: lang.t("الاشتراك", "Subscription"), detail: lang.t("حالة اشتراكك ومدفوعاتك (للعرض)", "Your subscription and payments (to read)"))
                }
                .buttonStyle(.plain)
                Text(lang.t("اسم المقصف الرسمي وحسابه البنكي وإنشاء المقاصف ومديريها وإرسال دفعة الاشتراك تبقى في موقع خطوة.", "The official name, the bank account, creating cafeterias and their administrators, and sending a subscription payment stay on the website."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .refreshable { await store.load() }
        .onAppear { store.notice = nil }
        .sheet(isPresented: $renaming) { CafeAliasSheet(store: store).environmentObject(lang) }
    }

    private func cafeteriaCard(_ cafe: StaffCafe) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(cafe.title, systemImage: "cup.and.saucer.fill").font(.headline)
            if let school = cafe.schoolName, !school.isEmpty {
                Text(school).font(.subheadline).foregroundColor(.secondary)
            }
            if !cafe.isActive {
                Pill(text: lang.t("المقصف موقوف", "Cafeteria switched off"), tone: .amber, icon: "pause.fill")
            }
            Button { renaming = true } label: { Label(lang.t("الاسم المختصر", "Short name"), systemImage: "pencil") }
                .buttonStyle(SoftButtonStyle(tone: .slate))
        }
        .card()
    }
}

/// One row of the administration list.
struct AdminRow: View {
    let icon: String
    let tone: Tone
    let title: String
    var detail: String? = nil
    var badge: Int = 0

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon).font(.title3).foregroundColor(tone.ink).frame(width: 42, height: 42).background(tone.soft).clipShape(Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold)).foregroundColor(.primary)
                if let detail = detail { Text(detail).font(.footnote).foregroundColor(.secondary).multilineTextAlignment(.leading) }
            }
            Spacer(minLength: 6)
            if badge > 0 { Pill(text: String(badge), tone: .amber) }
            Image(systemName: "chevron.forward").font(.footnote.weight(.semibold)).foregroundColor(.secondary)
        }
        .card()
    }
}

private struct CafeAliasSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    @State private var alias = ""
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("الاسم المختصر", "Short name"), text: $alias)
                } footer: {
                    Text(lang.t("يظهر بجانب الاسم الرسمي في قوائمك. اتركه فارغًا لإزالته.", "Shown next to the official name in your lists. Leave it empty to remove it."))
                }
            }
            .navigationTitle(lang.t("الاسم المختصر", "Short name"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task {
                            guard let cafe = store.cafe else { return }
                            if await store.saveAlias(cafe, alias: alias) { dismiss() }
                        }
                    }
                    .disabled(store.busy || alias.trimmed.count > 60)
                }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                alias = store.cafe?.alias ?? ""
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }
}
