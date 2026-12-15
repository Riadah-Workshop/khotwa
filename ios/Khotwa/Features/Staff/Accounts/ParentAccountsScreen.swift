import SwiftUI
import UIKit

/// «حسابات أولياء الأمور»: who may sign in to see which children. The number is the sign-in; a new account starts on a temporary password that is
/// shown once, here, and the parent must change it at his first sign-in.
struct ParentAccountsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AccountsStore
    @ObservedObject var staff: StaffStore

    @State private var phoneText = ""
    @State private var picked: Set<String> = []
    @State private var asking: Question?
    @State private var line: String?

    private enum Question: String, Identifiable {
        case link, disable
        var id: String { rawValue }
    }

    private var phone: String { NoticeKinds.parentPhone(phoneText) }

    /// The active students whose number is the one typed.
    private var children: [StaffStudent] {
        guard !phone.isEmpty else { return [] }
        return staff.activeStudents.filter { NoticeKinds.parentPhone($0.phone) == phone }
    }

    private var existing: ParentGrant? {
        store.grants?.grants.first { $0.phone == phone }
    }

    private var locked: Bool { store.lookup?.phone == phone && store.lookup?.locked == true }
    private var knownParent: Bool { store.lookup?.phone == phone && store.lookup?.existing == true }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var portal: String { AppConfig.origin + (store.grants?.portalUrl ?? "/parent-login") }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                intro
                if let text = store.notice ?? line {
                    Label(text, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundColor(Tone.green.ink)
                }
                numberCard
                if let credential = store.credential { credentialCard(credential) }
                accountsList
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("حسابات أولياء الأمور", "Parents' accounts"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.loadParents() }
        .task { await store.loadParents() }
        .task(id: phone) {
            picked = Set(children.map { $0.id })
            store.hideCredential()
            guard !phone.isEmpty else { return }
            try? await Task.sleep(nanoseconds: 300_000_000)
            await store.lookUp(phone)
        }
        .onDisappear { store.hideCredential() }
        .confirmationDialog(question, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
            if asking == .disable {
                Button(lang.t("إيقاف الحساب", "Switch the account off"), role: .destructive) { Task { await store.actOnParent("disable", phone: phone) } }
            } else {
                Button(lang.t("متابعة", "Continue")) { Task { await store.actOnParent("activate", phone: phone, studentIds: ids) } }
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var question: String {
        asking == .disable
            ? lang.t("إيقاف دخول ولي الأمر إلى بيانات أبنائه في مدرستك؟", "Switch off the parent's access to his children's data in your school?")
            : lang.t("سيتم تحديث الأبناء المرتبطين بهذه المدرسة فقط دون تغيير كلمة مرور ولي الأمر. هل تريد المتابعة؟", "Only the children linked in this school are updated. The parent's password does not change. Continue?")
    }

    /// The chosen children in the order of the list (the route takes up to 20).
    private var ids: [String] {
        Array(children.map { $0.id }.filter { picked.contains($0) }.prefix(20))
    }

    private var intro: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(lang.t("الدخول برقم الجوال وكلمة المرور فقط. إذا كان ولي الأمر مسجلًا في مدرسة أخرى، اربط أبناءه هنا دون إنشاء حساب أو كلمة مرور جديدة.", "Sign-in is by mobile number and password only. If the parent already has an account in another school, link his children here: no new account or password is made."))
                .font(.footnote)
                .foregroundColor(.secondary)
            if let url = URL(string: portal) {
                HStack {
                    Link(destination: url) { Label(lang.t("بوابة ولي الأمر", "Parents' portal"), systemImage: "safari") }
                    Spacer()
                    ShareLink(item: url) { Label(lang.t("مشاركة الرابط", "Share the link"), systemImage: "square.and.arrow.up") }
                }
                .font(.subheadline.weight(.semibold))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private var numberCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("رقم جوال ولي الأمر", "The parent's mobile number")).font(.headline)
            TextField("05xxxxxxxx", text: $phoneText)
                .keyboardType(.phonePad)
                .textContentType(.telephoneNumber)
                .environment(\.layoutDirection, .leftToRight)
                .multilineTextAlignment(.leading)
                .padding(10)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .onChange(of: phoneText) { _ in line = nil }
            Text(lang.t("لتغيير الرقم، حدّثه في ملف الطالب ثم فعّل الحساب الجديد.", "To change the number, update it in the student's file, then activate the new account."))
                .font(.caption)
                .foregroundColor(.secondary)
            if !phoneText.trimmed.isEmpty && phone.isEmpty {
                Label(lang.t("اكتب رقمًا سعوديًا صحيحًا يبدأ بـ 05.", "Type a valid Saudi number that starts with 05."), systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundColor(Tone.amber.ink)
            }
            if !phone.isEmpty { detail }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    @ViewBuilder
    private var detail: some View {
        if existing != nil && locked {
            Label(lang.t("دخول ولي الأمر مقفل مؤقتًا بعد محاولات خاطئة متكررة. ارفع القفل بعد التحقق من أن ولي الأمر نفسه من يحاول الدخول.", "The parent's sign-in is locked for a while after repeated wrong attempts. Lift the lock only after checking that the parent himself is trying to sign in."), systemImage: "lock.fill")
                .font(.footnote)
                .foregroundColor(Tone.red.ink)
        }
        if knownParent {
            Label(lang.t("هذا الرقم لديه حساب ولي أمر في خطوة. أضف أبناء هذه المدرسة إلى الحساب نفسه، ولن تتغير كلمة المرور.", "This number already has a parent account in Khotwa. Add this school's children to the same account: the password will not change."), systemImage: "person.crop.circle.badge.checkmark")
                .font(.footnote)
                .foregroundColor(Tone.green.ink)
        }
        Text(lang.t("الأبناء المرتبطون بالرقم (\(children.count))", "Children with this number (\(children.count))")).font(.subheadline.weight(.bold))
        if children.isEmpty {
            Text(lang.t("لا يوجد طالب نشط مرتبط بهذا الرقم. راجع جواله في إدارة الطلاب.", "No active student has this number. Check his mobile number in the student directory.")).font(.footnote).foregroundColor(.secondary)
        }
        ForEach(children) { student in
            Button {
                if picked.contains(student.id) { picked.remove(student.id) } else { picked.insert(student.id) }
            } label: {
                HStack(spacing: 10) {
                    Image(systemName: picked.contains(student.id) ? "checkmark.square.fill" : "square")
                        .foregroundColor(picked.contains(student.id) ? Tone.green.ink : .secondary)
                    Text(student.name).foregroundColor(.primary)
                    Text(classLabel(student.grade, student.classroom)).font(.caption).foregroundColor(.secondary)
                    Spacer()
                }
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(picked.contains(student.id) ? .isSelected : [])
        }
        if !children.isEmpty {
            Button(existing == nil ? lang.t("تفعيل أو ربط حساب ولي الأمر", "Activate or link the parent's account") : lang.t("تحديث الأبناء المرتبطين", "Update the linked children")) {
                if existing != nil { asking = .link } else { Task { await store.actOnParent("activate", phone: phone, studentIds: ids) } }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(ids.isEmpty || store.working)
        }
        if existing != nil && locked {
            Button(lang.t("رفع قفل الدخول", "Lift the sign-in lock")) { Task { await store.actOnParent("unlock", phone: phone) } }
                .buttonStyle(SoftButtonStyle(tone: .blue))
                .disabled(store.working)
        }
        if existing?.isEnabled == true {
            Button(lang.t("إعادة تعيين كلمة المرور", "Reset the password")) { Task { await store.actOnParent("reset", phone: phone) } }
                .buttonStyle(SoftButtonStyle(tone: .amber))
                .disabled(store.working)
            Button(lang.t("إيقاف الحساب", "Switch the account off"), role: .destructive) { asking = .disable }
                .buttonStyle(SoftButtonStyle(tone: .red))
                .disabled(store.working)
        }
    }

    private func credentialCard(_ credential: AccountsStore.Credential) -> some View {
        let message = ParentInvitation.text(phone: credential.phone, password: credential.password, portal: portal)
        return VStack(alignment: .leading, spacing: 10) {
            Label(lang.t("بيانات الدخول المؤقتة", "Temporary sign-in details"), systemImage: "key.fill").font(.headline)
            Text(lang.t("تظهر كلمة المرور الآن فقط. سلّمها لولي الأمر بعد التحقق من هويته؛ لا ترسلها في القروب.", "The password is shown only now. Hand it to the parent after checking who he is; never send it in a group.")).font(.footnote).foregroundColor(.secondary)
            Text(credential.password)
                .font(.system(.title3, design: .monospaced).weight(.bold))
                .textSelection(.enabled)
                .environment(\.layoutDirection, .leftToRight)
                .frame(maxWidth: .infinity)
                .padding(12)
                .background(Tone.amber.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            Text(message).font(.footnote).textSelection(.enabled).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(.secondarySystemBackground)).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            Button(lang.t("نسخ رسالة الدخول", "Copy the sign-in message")) { copy(message) }
                .buttonStyle(PrimaryButtonStyle())
            Text(lang.t("تبقى في الحافظة دقيقتين ثم تُمسح.", "It stays on the clipboard for two minutes, then it is cleared.")).font(.caption).foregroundColor(.secondary)
            Button(lang.t("إخفاء بيانات الدخول", "Hide the sign-in details")) { store.hideCredential() }
                .buttonStyle(SoftButtonStyle(tone: .slate))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    /// On this device only (no Universal Clipboard to the person's other devices), and it expires.
    private func copy(_ text: String) {
        UIPasteboard.general.setItems([["public.utf8-plain-text": text]], options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
        line = lang.t("تم نسخ بيانات الدخول", "The sign-in details were copied")
    }

    private var accountsList: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("الحسابات المفعّلة والموقوفة", "Active and switched-off accounts")).font(.headline)
            if let message = store.loadError, store.grants == nil {
                LoadFailure(message: message) { Task { await store.loadParents() } }
            } else if let list = store.grants {
                if list.grants.isEmpty {
                    Text(lang.t("لم يُفعّل أي حساب بعد.", "No account has been activated yet.")).font(.footnote).foregroundColor(.secondary)
                }
                ForEach(list.grants) { grant in
                    Button { phoneText = grant.phone } label: { row(grant) }.buttonStyle(.plain)
                    if grant.id != list.grants.last?.id { Divider() }
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func row(_ grant: ParentGrant) -> some View {
        let names = grant.linked.map { staff.student($0)?.name ?? lang.t("طالب غير نشط", "Inactive student") }.joined(separator: lang.t("، ", ", "))
        return HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 3) {
                Text(grant.phone).font(.subheadline.weight(.semibold)).environment(\.layoutDirection, .leftToRight)
                Text(names).font(.caption).foregroundColor(.secondary)
            }
            Spacer()
            Pill(text: grant.isEnabled ? lang.t("مفعّل", "Active") : lang.t("موقوف", "Switched off"), tone: grant.isEnabled ? .green : .slate)
            Image(systemName: "chevron.forward").font(.caption).foregroundColor(.secondary)
        }
    }
}
