import SwiftUI

/// The system administrator's home: the schools, the accounts of every school, and his own account. Only what is safe on a phone: deleting a school or
/// a record, restoring a backup, cleaning students and changing his own e-mail or password stay on the website. His session lasts twelve hours and
/// the app never keeps his details (the server and `SessionStore` both see to it).
struct AdminHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = AdminStore()

    var body: some View {
        TabView {
            AdminSchoolsScreen(store: store)
                .tabItem { Label(lang.t("المدارس", "Schools"), systemImage: "building.2.fill") }
            AdminAccountsScreen(store: store)
                .tabItem { Label(lang.t("الحسابات", "Accounts"), systemImage: "person.2.fill") }
            AdminMoreScreen(account: account, store: store)
                .tabItem { Label(lang.t("المزيد", "More"), systemImage: "ellipsis.circle.fill") }
        }
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
        }
    }
}

struct AdminMoreScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @ObservedObject var store: AdminStore
    @StateObject private var tools = AdminToolsStore()
    @EnvironmentObject private var session: SessionStore
    @State private var unlocking = false

    private var note: String {
        lang.t(
            "جلسة مدير النظام اثنتا عشرة ساعة فقط ولا يحفظ التطبيق بياناتك. حذف المدارس والسجلات واستعادة النسخ الاحتياطية وتنظيف الطلاب وتغيير بريدك وكلمة مرورك تبقى من موقع خطوة.",
            "The system administrator's session lasts twelve hours only and the app keeps none of your details. Deleting schools and records, restoring backups, cleaning students and changing your own e-mail or password stay on the Khotwa website."
        )
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        AdminHolidaysScreen(store: tools)
                    } label: {
                        Label(lang.t("الإجازات الرسمية", "School holidays"), systemImage: "calendar.badge.clock")
                    }
                    NavigationLink {
                        AdminChangeLogScreen(store: tools)
                    } label: {
                        Label(lang.t("سجل التغييرات", "Change log"), systemImage: "list.bullet.rectangle")
                    }
                    Button { unlocking = true } label: {
                        Label(lang.t("رفع قفل دخول حساب", "Lift an account's sign-in lock"), systemImage: "lock.open.fill")
                    }
                } header: {
                    Text(lang.t("أدوات", "Tools"))
                } footer: {
                    Text(lang.t("لأي حساب: بريد، أو جوال ولي أمر أو موظف مقصف، أو رقم هوية. كلمة المرور تبقى كما هي.", "For any account: an e-mail, a parent's or cafeteria agent's mobile, or an ID number. The password stays."))
                }
                Section {
                    NavigationLink {
                        AccountView(account: account, note: note, embedded: true)
                    } label: {
                        Label(lang.t("حسابي", "My account"), systemImage: "person.crop.circle")
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(lang.t("المزيد", "More"))
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $unlocking) { UnlockIdentifierSheet(store: store) }
            .task { tools.attach(session: session, lang: lang) }
        }
    }
}

/// Lifts a sign-in lock by what the owner types to sign in.
struct UnlockIdentifierSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: AdminStore
    @State private var identifier = ""

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("بريد أو جوال أو رقم هوية", "E-mail, mobile or ID number"), text: $identifier)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .environment(\.layoutDirection, .leftToRight)
                } footer: {
                    Text(lang.t("يُرفع القفل فقط. لا تتغير كلمة المرور ولا يخرج أحد من حسابه.", "Only the lock is lifted. The password does not change and nobody is signed out."))
                }
                if let line = store.notice {
                    Section { Label(line, systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink) }
                }
            }
            .navigationTitle(lang.t("رفع قفل الدخول", "Lift the sign-in lock"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("رفع القفل", "Lift the lock")) { Task { _ = await store.unlock(identifier: identifier) } }
                        .disabled(identifier.trimmed.count < 3 || store.busy != nil)
                }
            }
            .onAppear { store.notice = nil }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
    }
}
