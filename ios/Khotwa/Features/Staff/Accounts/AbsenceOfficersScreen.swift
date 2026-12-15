import SwiftUI

/// «مسؤولو الغياب»: who may be an absence officer in this school. An absence officer sees only the day's class lists, to mark who is absent, present
/// or late, and edits only until the cut-off time. The agent adds a person by name and e-mail (an invitation is sent to set a password), switches
/// him off or on, sends the invitation again, lifts a sign-in lock, or takes the permission away.
struct AbsenceOfficersScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AccountsStore

    @State private var fullName = ""
    @State private var email = ""
    @State private var removing: AbsenceOfficer?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var full: Bool {
        guard let list = store.officers else { return false }
        return list.officers.count >= list.limit
    }

    private var canAdd: Bool {
        OfficerRules.validName(fullName) && OfficerRules.validEmail(email) && store.busyOfficer == nil && !full
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("مسؤول الغياب حساب لا يرى إلا قوائم فصول اليوم ليحدد الغائب والحاضر ومن حضر متأخرًا، ولا يرى أي بيانات أخرى.", "An absence officer sees only today's class lists, to mark who is absent, present or late. He sees nothing else."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
                if let text = store.notice {
                    Label(text, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundColor(Tone.green.ink)
                }
                if let message = store.loadError, store.officers == nil {
                    LoadFailure(message: message) { Task { await store.loadOfficers() } }
                } else if let list = store.officers {
                    if list.legacy == true {
                        Label(lang.t("هذه بيانات المدرسة القديمة (MAIN) ولا تقبل حسابات جديدة. يضيف مدير النظام المدرسة أولًا.", "This is the old MAIN data and cannot have new accounts. The system administrator adds the school first."), systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundColor(Tone.amber.ink)
                    } else {
                        addCard(list)
                    }
                    if list.officers.isEmpty {
                        EmptyState(icon: "person.crop.circle.badge.checkmark", title: lang.t("لا يوجد مسؤولو غياب بعد", "No absence officers yet"), message: lang.t("أضف مسؤول غياب بالاسم والبريد الإلكتروني.", "Add an absence officer by name and e-mail."))
                    }
                    ForEach(list.officers) { officer in card(officer) }
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("مسؤولو الغياب", "Absence officers"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.loadOfficers() }
        .task { await store.loadOfficers() }
        .sheet(item: $removing) { officer in RemoveOfficerSheet(store: store, officer: officer) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func addCard(_ list: AbsenceOfficerList) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("إعطاء الصلاحية", "Give the permission")).font(.headline)
            field(lang.t("اسم مسؤول الغياب", "The officer's name"), text: $fullName, email: false)
            field(lang.t("البريد الإلكتروني", "E-mail"), text: $email, email: true)
            if !email.trimmed.isEmpty && !OfficerRules.validEmail(email) {
                Label(lang.t("اكتب بريدًا إلكترونيًا صحيحًا.", "Type a valid e-mail."), systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink)
            }
            Button(lang.t("إعطاء الصلاحية وإرسال دعوة", "Give the permission and send an invitation")) {
                Task {
                    if await store.addOfficer(name: fullName, email: email) {
                        fullName = ""
                        email = ""
                    }
                }
            }
            .buttonStyle(PrimaryButtonStyle(tone: .red))
            .disabled(!canAdd)
            if full {
                Label(lang.t("بلغت المدرسة الحد الأعلى (\(list.limit)) لمسؤولي الغياب.", "The school has reached the limit (\(list.limit)) of absence officers."), systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundColor(Tone.amber.ink)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func field(_ title: String, text: Binding<String>, email: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundColor(.secondary)
            TextField(title, text: text)
                .keyboardType(email ? .emailAddress : .default)
                .textInputAutocapitalization(email ? .never : .words)
                .autocorrectionDisabled(email)
                .padding(10)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
    }

    private func state(_ officer: AbsenceOfficer) -> (text: String, tone: Tone) {
        if !officer.active { return (lang.t("موقوف", "Switched off"), .slate) }
        if !officer.activated {
            return (officer.invitation.status == "failed" ? lang.t("تعذر إرسال الدعوة", "Invitation not sent") : lang.t("بانتظار تفعيل الحساب", "Waiting to activate"), .amber)
        }
        return (officer.signedIn ? lang.t("فعّال", "Active") : lang.t("مفعّل ولم يسجّل الدخول", "Activated, not signed in yet"), .green)
    }

    private func card(_ officer: AbsenceOfficer) -> some View {
        let status = state(officer)
        let busy = store.busyOfficer != nil
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(officer.name).font(.subheadline.weight(.bold))
                    Text(officer.email).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                }
                Spacer()
                Pill(text: status.text, tone: status.tone)
            }
            if officer.signInLocked == true { Pill(text: lang.t("الدخول مقفل مؤقتًا", "Sign-in locked for now"), tone: .red, icon: "lock.fill") }
            if !officer.grantedBy.isEmpty {
                Text(lang.t("أُعطيت الصلاحية بواسطة ", "Permission given by ") + officer.grantedBy).font(.caption).foregroundColor(.secondary)
            }
            HStack(spacing: 8) {
                Button(officer.active ? lang.t("إيقاف", "Switch off") : lang.t("تشغيل", "Switch on")) {
                    Task { _ = await store.setOfficerActive(officer.id, active: !officer.active) }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busy)
                if officer.active {
                    Button(lang.t("إعادة إرسال الدعوة", "Send the invitation again")) { Task { _ = await store.resendInvitation(officer.id) } }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                }
                if officer.signInLocked == true {
                    Button(lang.t("رفع القفل", "Lift the lock")) { Task { _ = await store.unlockOfficer(officer.id) } }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                }
            }
            Button(role: .destructive) { removing = officer } label: {
                Label(lang.t("سحب الصلاحية وحذف الحساب", "Remove the permission and delete the account"), systemImage: "trash")
            }
            .font(.footnote)
            .disabled(busy)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

/// The e-mail is typed to confirm: nothing is deleted by a stray tap, and it cannot be undone.
struct RemoveOfficerSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: AccountsStore
    let officer: AbsenceOfficer
    @State private var typed = ""

    private var matches: Bool { OfficerRules.normalizedEmail(typed) == officer.email.lowercased() }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(lang.t("اكتب البريد الإلكتروني نفسه لتأكيد الحذف. لا يمكن التراجع.", "Type the same e-mail to confirm. This cannot be undone."))
                    Text(officer.email).font(.footnote.weight(.semibold)).environment(\.layoutDirection, .leftToRight)
                }
                Section {
                    TextField(lang.t("البريد الإلكتروني", "E-mail"), text: $typed)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
            }
            .navigationTitle(lang.t("حذف الحساب", "Delete the account"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حذف", "Delete"), role: .destructive) {
                        Task {
                            if await store.removeOfficer(officer, typedEmail: typed) { dismiss() }
                        }
                    }
                    .disabled(!matches || store.busyOfficer != nil)
                }
            }
        }
        .interactiveDismissDisabled(store.busyOfficer != nil)
    }
}
