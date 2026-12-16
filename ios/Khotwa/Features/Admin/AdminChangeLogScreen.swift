import SwiftUI

/// «سجل التغييرات»: who changed what and when. Read only: nothing in the app edits or removes a row.
struct AdminChangeLogScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminToolsStore
    @State private var search = ""

    private var days: Binding<Int> {
        Binding(get: { store.days }, set: { value in Task { await store.setDays(value) } })
    }

    private var chips: [ChipItem<Int>] {
        [ChipItem(id: 1, label: lang.t("اليوم", "Today")), ChipItem(id: 7, label: lang.t("7 أيام", "7 days")), ChipItem(id: 30, label: lang.t("30 يومًا", "30 days"))]
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: days)
            List {
                Section {
                    Picker(lang.t("الدور", "Role"), selection: Binding(get: { store.role }, set: { value in Task { await store.setRole(value) } })) {
                        Text(lang.t("كل الأدوار", "All roles")).tag("")
                        ForEach(ChangeLogRules.roles, id: \.self) { Text(ChangeLogRules.roleName($0, lang)).tag($0) }
                    }
                } footer: {
                    if let page = store.page {
                        Text(lang.t("\(page.total) تغييرًا من \(page.actors) مستخدمًا. تُحفظ السجلات \(page.retentionDays) يومًا.", "\(page.total) changes by \(page.actors) users. Entries are kept \(page.retentionDays) days."))
                    }
                }
                if let message = store.loadError, store.page == nil {
                    LoadFailure(message: message) { Task { await store.loadChanges() } }
                        .listRowBackground(Color.clear)
                } else if store.page == nil {
                    ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
                } else if store.rows.isEmpty {
                    EmptyState(icon: "list.bullet.rectangle", title: lang.t("لا توجد تغييرات", "No changes"), message: lang.t("لا شيء في هذه الفترة بهذه المرشحات.", "Nothing in this period with these filters."))
                        .listRowBackground(Color.clear)
                }
                ForEach(store.rows) { entry in
                    row(entry)
                }
                if store.page?.next != nil {
                    Button(lang.t("عرض المزيد", "Show more")) { Task { await store.loadMore() } }
                        .disabled(store.loadingMore)
                }
            }
            .listStyle(.insetGrouped)
            .refreshable { await store.loadChanges() }
        }
        .background(Brand.page.ignoresSafeArea())
        .searchable(text: $search, prompt: lang.t("اسم أو بريد أو مدرسة أو إجراء", "Name, e-mail, school or action"))
        .onSubmit(of: .search) { Task { await store.setQuery(search) } }
        .onChange(of: search) { value in
            if value.isEmpty { Task { await store.setQuery("") } }
        }
        .navigationTitle(lang.t("سجل التغييرات", "Change log"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadChanges() }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func row(_ entry: ChangeEntry) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(entry.actorName.isEmpty ? entry.actorEmail : entry.actorName).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: String(entry.status), tone: entry.succeeded ? .green : .red)
            }
            Text(ChangeLogRules.roleName(entry.actorRole, lang) + (entry.schoolName.isEmpty ? "" : " • " + entry.schoolName)).font(.caption).foregroundColor(.secondary)
            Text(entry.method + " " + entry.action).font(.system(.caption, design: .monospaced)).environment(\.layoutDirection, .leftToRight)
            if entry.count > 1 { Text(lang.t("\(entry.count) سجلات", "\(entry.count) records")).font(.caption).foregroundColor(.secondary) }
            Text(DateText.stamp(fromISO: entry.at, lang.language) + (entry.channel.isEmpty ? "" : " • " + entry.channel + (entry.appVersion.isEmpty ? "" : " " + entry.appVersion)))
                .font(.caption2)
                .foregroundColor(.secondary)
        }
        .padding(.vertical, 2)
    }
}
