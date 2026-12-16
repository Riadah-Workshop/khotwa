import SwiftUI
import UIKit

/// «الموظفون»: the agents of the chosen cafeteria. A new account gets a temporary password made by the server; it is shown once, on this screen, and is never saved.
struct CafeStaffListScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @State private var adding = false
    @State private var editing: CafeUser?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let notice = store.notice {
                    AlertStrip(text: notice, icon: "checkmark.circle.fill", tone: .green)
                }
                if store.staff.isEmpty {
                    EmptyState(icon: "person.2", title: lang.t("لا يوجد موظفون في هذا المقصف", "No staff in this cafeteria"), message: lang.t("أضف أول موظف بزر +.", "Add the first one with +."))
                }
                ForEach(store.staff) { user in
                    Button { store.notice = nil; editing = user } label: { StaffLine(user: user, grants: store.permissions(of: user)) }
                        .buttonStyle(.plain)
                }
                if !store.colleagues.isEmpty {
                    SectionHeader(title: lang.t("مديرو المقصف", "Cafeteria administrators"))
                    ForEach(store.colleagues) { user in
                        HStack {
                            Text(user.fullName).font(.body.weight(.semibold))
                            Spacer()
                            Text(user.email ?? "").font(.footnote).foregroundColor(.secondary).lineLimit(1)
                        }
                        .card()
                    }
                    Text(lang.t("المديرون يُنشأون ويُدعَون من موقع خطوة.", "Administrators are created and invited on the website.")).font(.footnote).foregroundColor(.secondary)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الموظفون", "Staff"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.load() }
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button { store.notice = nil; adding = true } label: { Image(systemName: "plus.circle.fill") }
                    .accessibilityLabel(lang.t("إضافة موظف", "Add a staff member"))
            }
        }
        .sheet(isPresented: $adding) { NewAgentSheet(store: store).environmentObject(lang) }
        .sheet(item: $editing) { user in AgentEditorSheet(store: store, user: user).environmentObject(lang) }
    }
}

private struct StaffLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let user: CafeUser
    let grants: [String]

    private var contact: String {
        let call = user.callNumber
        return call.isEmpty ? StaffIdentity.loginNumber(user.loginIdentifier) : call
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(user.fullName).font(.body.weight(.semibold))
                Text(contact).font(.subheadline).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                Text(lang.t("\(grants.count) صلاحية", "\(grants.count) permission(s)")).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                if !user.isActive {
                    Pill(text: lang.t("موقوف", "Off"), tone: .slate)
                } else if user.waitingForFirstSignIn {
                    Pill(text: lang.t("لم يغيّر كلمته المؤقتة", "Temporary password"), tone: .amber, icon: "key.fill")
                } else {
                    Pill(text: lang.t("يعمل", "Working"), tone: .green)
                }
            }
        }
        .card()
    }
}

/// The permissions as switches, in the website's order.
private struct PermissionSwitches: View {
    @EnvironmentObject private var lang: LanguageStore
    @Binding var chosen: Set<String>

    var body: some View {
        ForEach(CafePermissions.assignable) { entry in
            Toggle(lang.language.isArabic ? entry.ar : entry.en, isOn: Binding(get: { chosen.contains(entry.id) }, set: { on in
                if on { chosen.insert(entry.id) } else { chosen.remove(entry.id) }
            }))
        }
    }
}

/// The cafeterias this administrator may put the agent in, as switches.
private struct CafeteriaSwitches: View {
    let cafes: [StaffCafe]
    @Binding var chosen: Set<String>

    var body: some View {
        ForEach(cafes) { cafe in
            Toggle(cafe.title, isOn: Binding(get: { chosen.contains(cafe.id) }, set: { on in
                if on { chosen.insert(cafe.id) } else { chosen.remove(cafe.id) }
            }))
        }
    }
}

/// The temporary password: shown once, never kept. It is copied only when the person asks, and the copy leaves the phone's clipboard after two minutes.
struct IssuedPasswordCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let issued: IssuedPassword
    let done: () -> Void
    @State private var copied = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Image(systemName: "key.fill").font(.system(size: 38)).foregroundColor(Tone.amber.ink)
                if issued.password.isEmpty {
                    Text(lang.t("تم إنشاء الحساب. اختر «كلمة مرور مؤقتة جديدة» من بطاقة الموظف لتحصل على كلمة المرور.", "The account was created. Choose «New temporary password» on the staff member to get a password.")).multilineTextAlignment(.center)
                } else {
                    Text(lang.t("كلمة المرور المؤقتة لـ ", "Temporary password for ") + issued.name).font(.headline).multilineTextAlignment(.center)
                    if !issued.login.isEmpty {
                        Text(lang.t("الدخول برقم: ", "Signs in with: ") + StaffIdentity.loginNumber(issued.login)).font(.subheadline).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                    }
                    Text(issued.password)
                        .font(.system(.title2, design: .monospaced).weight(.bold))
                        .textSelection(.enabled)
                        .padding(14)
                        .frame(maxWidth: .infinity)
                        .background(Tone.amber.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .environment(\.layoutDirection, .leftToRight)
                    Button { copy() } label: { Label(copied ? lang.t("نُسخت", "Copied") : lang.t("نسخ", "Copy"), systemImage: copied ? "checkmark" : "doc.on.doc") }
                        .buttonStyle(SoftButtonStyle(tone: .amber))
                    Text(lang.t("سلّمها للموظف مباشرة. تظهر هذه المرة فقط ولا يحفظها التطبيق، وسيُطلب منه استبدالها عند أول دخول.", "Give it to the staff member directly. It is shown only now and the app does not keep it; he must replace it when he first signs in.")).font(.footnote).foregroundColor(.secondary).multilineTextAlignment(.center)
                }
                Button(lang.t("تم", "Done"), action: done).buttonStyle(PrimaryButtonStyle(tone: .green))
            }
            .padding(24)
        }
    }

    private func copy() {
        let items: [[String: Any]] = [["public.utf8-plain-text": issued.password]]
        let options: [UIPasteboard.OptionsKey: Any] = [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)]
        UIPasteboard.general.setItems(items, options: options)
        copied = true
    }
}

private struct NewAgentSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    @State private var name = ""
    @State private var login = ""
    @State private var phone = ""
    @State private var cafes: Set<String> = []
    @State private var grants: Set<String> = Set(CafePermissions.agentDefault)
    @State private var issued: IssuedPassword?
    @State private var started = false

    private var loginOk: Bool { StaffIdentity.isLogin(login) }
    private var phoneOk: Bool { phone.trimmed.isEmpty || !StaffIdentity.contactPhone(phone).isEmpty }
    private var canSave: Bool { name.trimmed.count >= 2 && loginOk && phoneOk && !cafes.isEmpty && !grants.isEmpty && !store.busy }

    var body: some View {
        NavigationStack {
            Group {
                if let issued = issued {
                    IssuedPasswordCard(issued: issued) { dismiss() }
                } else {
                    form
                }
            }
            .navigationTitle(lang.t("موظف جديد", "New staff member"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if issued == nil {
                    ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button(lang.t("إنشاء", "Create")) { Task { await create() } }.disabled(!canSave) }
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
        .interactiveDismissDisabled(issued != nil)
        .onAppear {
            guard !started else { return }
            started = true
            if let id = store.cafe?.id { cafes = [id] }
        }
    }

    private var form: some View {
        Form {
            Section {
                TextField(lang.t("الاسم الكامل", "Full name"), text: $name)
                TextField(lang.t("جوال الدخول أو رقم الهوية/الإقامة", "Sign-in mobile or national/residence ID"), text: $login)
                    .keyboardType(.numbersAndPunctuation)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                if !login.trimmed.isEmpty && !loginOk {
                    Text(lang.t("أدخل جوالًا سعوديًا مثل 0512345678 أو رقمًا من 10 أرقام يبدأ بـ 1 أو 2.", "Enter a Saudi mobile like 0512345678 or a 10-digit ID starting with 1 or 2.")).font(.footnote).foregroundColor(Tone.red.ink)
                }
                TextField(lang.t("جوال للتواصل (اختياري)", "Contact mobile (optional)"), text: $phone).keyboardType(.numbersAndPunctuation)
                if !phoneOk {
                    Text(lang.t("رقم الجوال غير صحيح: أدخل رقمًا سعوديًا مثل 0512345678.", "The mobile number is not valid: enter a Saudi number like 0512345678.")).font(.footnote).foregroundColor(Tone.red.ink)
                }
            }
            Section(lang.t("المقاصف", "Cafeterias")) { CafeteriaSwitches(cafes: store.administeredCafes, chosen: $cafes) }
            Section(lang.t("الصلاحيات", "Permissions")) { PermissionSwitches(chosen: $grants) }
            Section {
                Label(lang.t("يُنشئ الخادم كلمة مرور مؤقتة تظهر لك مرة واحدة.", "The server makes a temporary password and shows it to you once."), systemImage: "key.fill").font(.footnote)
            }
        }
    }

    private func create() async {
        let ids = store.administeredCafes.map { $0.id }.filter { cafes.contains($0) }
        if let made = await store.createAgent(name: name, login: login, phone: phone, cafeteriaIds: ids, permissions: Array(grants)) { issued = made }
    }
}

private struct AgentEditorSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    let user: CafeUser
    @State private var name = ""
    @State private var phone = ""
    @State private var active = true
    @State private var cafes: Set<String> = []
    @State private var grants: Set<String> = []
    @State private var loaded = false
    @State private var issued: IssuedPassword?
    @State private var confirmReset = false
    @State private var confirmRemove = false

    private var phoneOk: Bool { phone.trimmed.isEmpty || !StaffIdentity.contactPhone(phone).isEmpty }
    private var change: AgentEdit? {
        store.edit(for: user, name: name, phone: phone, active: active, cafeteriaIds: store.administeredCafes.map { $0.id }.filter { cafes.contains($0) }, permissions: Array(grants))
    }
    private var canSave: Bool { name.trimmed.count >= 2 && phoneOk && !grants.isEmpty && !cafes.isEmpty && change != nil && !store.busy }

    var body: some View {
        NavigationStack {
            Group {
                if let issued = issued {
                    IssuedPasswordCard(issued: issued) { dismiss() }
                } else {
                    form
                }
            }
            .navigationTitle(user.fullName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if issued == nil {
                    ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(lang.t("حفظ", "Save")) { Task { if await store.saveAgent(user, change: change) { dismiss() } } }.disabled(!canSave)
                    }
                }
            }
            .onAppear(perform: fill)
            .confirmationDialog(lang.t("كلمة مرور مؤقتة جديدة؟", "A new temporary password?"), isPresented: $confirmReset, titleVisibility: .visible) {
                Button(lang.t("إنشاء كلمة جديدة", "Make a new one"), role: .destructive) { Task { if let made = await store.resetAgentPassword(user) { issued = made } } }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            } message: {
                Text(lang.t("تتوقف كلمة مروره الحالية فورًا ويخرج من كل أجهزته.", "His current password stops working at once and he is signed out everywhere."))
            }
            .confirmationDialog(lang.t("حذف حساب هذا الموظف؟", "Remove this staff account?"), isPresented: $confirmRemove, titleVisibility: .visible) {
                Button(lang.t("حذف الحساب", "Remove the account"), role: .destructive) { Task { if await store.removeAgent(user) { dismiss() } } }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            } message: {
                Text(lang.t("لا يمكن التراجع. إن كان له مبيعات أو منتجات أو حوالات سابقة يرفض الخادم الحذف؛ أوقفه بدلًا من ذلك.", "This cannot be undone. If he has earlier sales, products or transfers the server refuses; switch him off instead."))
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
        .interactiveDismissDisabled(issued != nil)
    }

    private var form: some View {
        Form {
            Section {
                TextField(lang.t("الاسم الكامل", "Full name"), text: $name)
                LabeledContent(lang.t("رقم الدخول", "Signs in with"), value: StaffIdentity.loginNumber(user.loginIdentifier)).environment(\.layoutDirection, .leftToRight)
                TextField(lang.t("جوال للتواصل", "Contact mobile"), text: $phone).keyboardType(.numbersAndPunctuation)
                if !phoneOk {
                    Text(lang.t("رقم الجوال غير صحيح: أدخل رقمًا سعوديًا مثل 0512345678.", "The mobile number is not valid: enter a Saudi number like 0512345678.")).font(.footnote).foregroundColor(Tone.red.ink)
                }
                Toggle(lang.t("الحساب يعمل", "Account is working"), isOn: $active)
                if user.waitingForFirstSignIn {
                    Label(lang.t("لم يستبدل كلمته المؤقتة بعد.", "He has not replaced his temporary password yet."), systemImage: "key.fill").font(.footnote).foregroundColor(Tone.amber.ink)
                }
            }
            Section(lang.t("المقاصف", "Cafeterias")) { CafeteriaSwitches(cafes: store.administeredCafes, chosen: $cafes) }
            Section(lang.t("الصلاحيات", "Permissions")) { PermissionSwitches(chosen: $grants) }
            Section {
                Button(lang.t("كلمة مرور مؤقتة جديدة", "New temporary password")) { confirmReset = true }.disabled(store.busy)
                Button(lang.t("حذف الحساب", "Remove the account"), role: .destructive) { confirmRemove = true }.disabled(store.busy)
            } footer: {
                Text(lang.t("إن كان يعمل أيضًا في مقاصف لا تديرها فلا يمكنك تغيير اسمه أو حالته أو كلمته؛ تعدّل مقاصفه وصلاحياته في مقاصفك فقط.", "If he also works in cafeterias you do not manage you cannot change his name, status or password; you change his cafeterias and permissions in yours only."))
            }
        }
    }

    private func fill() {
        guard !loaded else { return }
        loaded = true
        name = user.fullName
        phone = user.phone ?? ""
        active = user.isActive
        cafes = Set(store.cafeteriaIds(of: user))
        grants = Set(store.permissions(of: user))
    }
}
