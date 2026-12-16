import SwiftUI

/// «الإجازات الرسمية»: the days besides Friday and Saturday when schools are closed. A parent's leave request is refused on them.
struct AdminHolidaysScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminToolsStore
    @State private var editing: HolidayDraft?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        List {
            if let message = store.loadError, store.holidays == nil {
                LoadFailure(message: message) { Task { await store.loadHolidays() } }
            } else if let list = store.holidays {
                if list.isEmpty {
                    EmptyState(icon: "calendar.badge.clock", title: lang.t("لا توجد إجازات مسجلة", "No holidays saved"), message: lang.t("أضف الإجازات الرسمية ليرفض النظام طلبات الاستئذان فيها.", "Add the school holidays so leave requests on them are refused."))
                        .listRowBackground(Color.clear)
                }
                ForEach(list) { holiday in
                    Button { editing = HolidayDraft(holiday) } label: { row(holiday) }
                        .buttonStyle(.plain)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.loadHolidays() }
        .navigationTitle(lang.t("الإجازات الرسمية", "School holidays"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { editing = HolidayDraft.new() } label: { Image(systemName: "plus") }
                    .accessibilityLabel(lang.t("إضافة إجازة", "Add a holiday"))
                    .disabled((store.holidays?.count ?? 0) >= HolidayRules.rows)
            }
        }
        .task { await store.loadHolidays() }
        .sheet(item: $editing) { draft in HolidaySheet(store: store, draft: draft) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func row(_ holiday: AdminHoliday) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(lang.language == .en && !(holiday.nameEn ?? "").isEmpty ? (holiday.nameEn ?? holiday.name) : holiday.name).font(.subheadline.weight(.semibold))
            Text(holiday.start == holiday.end
                 ? DateText.long(holiday.start, lang.language)
                 : DateText.medium(holiday.start, lang.language) + " – " + DateText.medium(holiday.end, lang.language))
                .font(.footnote)
                .foregroundColor(.secondary)
        }
    }
}

/// The holiday being added or changed.
struct HolidayDraft: Identifiable, Equatable {
    let id: String
    /// The server's id when this changes a holiday that exists.
    var serverId: String?
    var name: String
    var nameEn: String
    var start: String
    var end: String

    static func new() -> HolidayDraft {
        HolidayDraft(id: UUID().uuidString, serverId: nil, name: "", nameEn: "", start: DateText.today(), end: DateText.today())
    }

    init(id: String, serverId: String?, name: String, nameEn: String, start: String, end: String) {
        self.id = id
        self.serverId = serverId
        self.name = name
        self.nameEn = nameEn
        self.start = start
        self.end = end
    }

    init(_ holiday: AdminHoliday) {
        self.init(id: holiday.id, serverId: holiday.id, name: holiday.name, nameEn: holiday.nameEn ?? "", start: holiday.start, end: holiday.end)
    }
}

struct HolidaySheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: AdminToolsStore
    @State var draft: HolidayDraft
    @State private var asking = false

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var valid: Bool {
        HolidayRules.validName(draft.name) && HolidayRules.validEnglishName(draft.nameEn) && HolidayRules.validRange(start: draft.start, end: draft.end)
    }

    private func dayBinding(_ keyPath: WritableKeyPath<HolidayDraft, String>) -> Binding<Date> {
        Binding(get: { DateText.date(fromDay: draft[keyPath: keyPath]) ?? Date() }, set: { draft[keyPath: keyPath] = DateText.day($0) })
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("اسم الإجازة", "Holiday name"), text: $draft.name)
                    TextField(lang.t("الاسم بالإنجليزية (اختياري)", "English name (optional)"), text: $draft.nameEn)
                        .environment(\.layoutDirection, .leftToRight)
                } footer: {
                    Text(lang.t("من \(HolidayRules.nameMin) إلى \(HolidayRules.nameMax) حرفًا.", "\(HolidayRules.nameMin) to \(HolidayRules.nameMax) characters."))
                }
                Section {
                    DatePicker(lang.t("من", "From"), selection: dayBinding(\.start), displayedComponents: .date)
                        .environment(\.calendar, DateText.calendar)
                        .environment(\.timeZone, DateText.riyadh)
                    DatePicker(lang.t("إلى", "To"), selection: dayBinding(\.end), displayedComponents: .date)
                        .environment(\.calendar, DateText.calendar)
                        .environment(\.timeZone, DateText.riyadh)
                    if !HolidayRules.validRange(start: draft.start, end: draft.end) {
                        Label(lang.t("يجب ألا يكون تاريخ النهاية قبل البداية.", "The last day cannot be before the first."), systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundColor(Tone.amber.ink)
                    }
                }
                if draft.serverId != nil {
                    Section {
                        Button(role: .destructive) { asking = true } label: { Label(lang.t("حذف الإجازة", "Delete the holiday"), systemImage: "trash") }
                    }
                }
            }
            .navigationTitle(draft.serverId == nil ? lang.t("إجازة جديدة", "New holiday") : lang.t("تعديل الإجازة", "Edit the holiday"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task {
                            if await store.saveHoliday(id: draft.serverId, name: draft.name, nameEn: draft.nameEn, start: draft.start, end: draft.end) { dismiss() }
                        }
                    }
                    .disabled(!valid || store.saving)
                }
            }
            .confirmationDialog(lang.t("حذف هذه الإجازة؟", "Delete this holiday?"), isPresented: $asking, titleVisibility: .visible) {
                Button(lang.t("حذف", "Delete"), role: .destructive) {
                    Task {
                        if let id = draft.serverId, await store.deleteHoliday(id) { dismiss() }
                    }
                }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            } message: {
                Text(lang.t("تعود طلبات الاستئذان لتُقبل في هذه الأيام.", "Leave requests are accepted again on these days."))
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.saving)
    }
}
