import SwiftUI

/// «الحسابات»: the accounts of every school (Student Affairs Agents, school managers, absence officers), grouped by school and searchable.
struct AdminAccountsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminStore
    @State private var query = ""
    @State private var adding = false

    private struct SchoolGroup: Identifiable {
        let school: AdminSchool
        let accounts: [AdminAccount]
        var id: String { school.id }
    }

    /// Every school with the accounts that match the typed words (a school with none is left out while searching).
    private func groups(_ overview: AdminOverview) -> [SchoolGroup] {
        let words = query.trimmed.lowercased().split(separator: " ").map(String.init)
        return overview.schools.compactMap { school in
            let all = overview.accounts.filter { $0.schoolId == school.id }
            let shown = words.isEmpty ? all : all.filter { account in
                let haystack = (account.fullName + " " + account.email + " " + school.name).lowercased()
                return words.allSatisfy { haystack.contains($0) }
            }
            if shown.isEmpty && !words.isEmpty { return nil }
            return SchoolGroup(school: school, accounts: shown)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let line = store.notice {
                        Label(line, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundColor(Tone.green.ink)
                    }
                    if let message = store.loadError, store.overview == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let overview = store.overview {
                        ForEach(groups(overview)) { group in
                            VStack(alignment: .leading, spacing: 12) {
                                HStack {
                                    Text(group.school.name).font(.headline)
                                    if !group.school.isActive { Pill(text: lang.t("موقوفة", "Switched off"), tone: .slate) }
                                }
                                if group.accounts.isEmpty {
                                    Text(lang.t("لا توجد حسابات بعد.", "No accounts yet.")).font(.footnote).foregroundColor(.secondary)
                                }
                                ForEach(group.accounts) { account in
                                    AdminAccountCard(store: store, account: account)
                                    if account.id != group.accounts.last?.id { Divider() }
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .card()
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .refreshable { await store.load() }
            .background(Brand.page.ignoresSafeArea())
            .searchable(text: $query, prompt: lang.t("ابحث بالاسم أو البريد أو المدرسة", "Search by name, e-mail or school"))
            .navigationTitle(lang.t("الحسابات", "Accounts"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { adding = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel(lang.t("إضافة حساب", "Add an account"))
                }
            }
            .sheet(isPresented: $adding) { AccountFormSheet(store: store, schoolId: nil) }
        }
    }
}

/// One account: who, where it stands, and what the administrator can do with it.
struct AdminAccountCard: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminStore
    let account: AdminAccount
    @State private var asking = false

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        let state = AdminLabels.state(account, lang)
        let busy = store.busy != nil
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(account.fullName).font(.subheadline.weight(.bold))
                    Text(account.email).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                }
                Spacer()
                Pill(text: state.text, tone: state.tone)
            }
            HStack(spacing: 6) {
                Pill(text: AdminLabels.role(account.role, lang), tone: .blue)
                if account.signInLocked == true { Pill(text: lang.t("الدخول مقفل مؤقتًا", "Sign-in locked for now"), tone: .red, icon: "lock.fill") }
            }
            HStack(spacing: 8) {
                Button(account.isActive ? lang.t("إيقاف", "Switch off") : lang.t("تشغيل", "Switch on")) {
                    if account.isActive { asking = true } else { Task { _ = await store.setActive(account, active: true) } }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busy)
                if account.isActive {
                    Button(account.activated ? lang.t("رابط كلمة مرور جديد", "New password link") : lang.t("إعادة إرسال الدعوة", "Send the invitation again")) {
                        Task { _ = await store.resend(account) }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(busy)
                }
                if account.signInLocked == true {
                    Button(lang.t("رفع القفل", "Lift the lock")) { Task { _ = await store.unlock(account) } }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .confirmationDialog(lang.t("إيقاف هذا الحساب؟", "Switch this account off?"), isPresented: $asking, titleVisibility: .visible) {
            Button(lang.t("إيقاف الحساب", "Switch the account off"), role: .destructive) { Task { _ = await store.setActive(account, active: false) } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        } message: {
            Text(lang.t("يخرج صاحبه فورًا من كل أجهزته. لا يُحذف شيء.", "He is signed out of every device at once. Nothing is deleted."))
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }
}

/// A new account: the role, the school (fixed when opened from a school), the name and the e-mail. An invitation is e-mailed to set a password.
struct AccountFormSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: AdminStore
    let schoolId: String?
    @State private var role = "deputy"
    @State private var chosenSchool = ""
    @State private var fullName = ""
    @State private var email = ""

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var activeSchools: [AdminSchool] { (store.overview?.schools ?? []).filter { $0.isActive } }
    private var target: String { schoolId ?? chosenSchool }

    private var valid: Bool {
        !target.isEmpty && OfficerRules.validName(fullName) && OfficerRules.validEmail(email) && store.busy == nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker(lang.t("نوع الحساب", "Account type"), selection: $role) {
                        ForEach(["deputy", "manager", "absence_officer"], id: \.self) { Text(AdminLabels.role($0, lang)).tag($0) }
                    }
                    if schoolId == nil {
                        Picker(lang.t("المدرسة", "School"), selection: $chosenSchool) {
                            ForEach(activeSchools) { Text($0.name).tag($0.id) }
                        }
                    }
                }
                Section {
                    TextField(lang.t("الاسم الكامل", "Full name"), text: $fullName)
                    TextField(lang.t("البريد الإلكتروني", "E-mail"), text: $email)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .environment(\.layoutDirection, .leftToRight)
                } footer: {
                    Text(lang.t("تصل صاحب الحساب دعوة على بريده ليضع كلمة المرور ويفعّل الحساب.", "An invitation is e-mailed to the owner to set a password and activate the account."))
                }
            }
            .navigationTitle(lang.t("حساب جديد", "New account"))
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { if chosenSchool.isEmpty { chosenSchool = activeSchools.first?.id ?? "" } }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("إرسال دعوة", "Send an invitation")) {
                        Task {
                            if await store.createAccount(role: role, schoolId: target, fullName: fullName, email: email) { dismiss() }
                        }
                    }
                    .disabled(!valid)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.busy != nil)
    }
}
