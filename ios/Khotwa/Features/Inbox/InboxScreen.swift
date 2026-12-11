import SwiftUI

/// «الرسائل»: the account's notifications, newest first. The same screen in every role that has an inbox.
struct InboxScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: InboxStore
    /// Something for the leading edge of the bar (the staff app's cafeteria and account menu); nothing in the other apps.
    var leading: AnyView? = nil
    /// Shown inside another screen's navigation (the staff app's «More»): no navigation stack of its own.
    var embedded = false
    @State private var unreadOnly = false

    var body: some View {
        Group {
            if embedded {
                content
            } else {
                NavigationStack { content }
            }
        }
        .task { if store.list == nil { await store.load() } }
    }

    private var content: some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let message = store.loadError, store.list == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if store.list == nil {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    } else {
                        Picker("", selection: $unreadOnly) {
                            Text(lang.t("الكل", "All")).tag(false)
                            Text(lang.t("غير المقروءة", "Unread") + (store.unread > 0 ? " (\(store.unread))" : "")).tag(true)
                        }
                        .pickerStyle(.segmented)
                        if shown.isEmpty {
                            EmptyState(
                                icon: unreadOnly ? "checkmark.circle" : "tray",
                                title: unreadOnly ? lang.t("لا توجد رسائل غير مقروءة", "Nothing unread") : lang.t("لا توجد رسائل بعد", "No messages yet"),
                                message: lang.t("رسائل المدرسة وإعلانات الإدارة تظهر هنا.", "Messages from the school and announcements from the administration appear here.")
                            )
                        } else {
                            ForEach(shown) { item in
                                Button {
                                    Task { await store.open(item) }
                                } label: {
                                    InboxRow(item: item)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الرسائل", "Messages"))
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    if let leading = leading { leading }
                }
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        Task { await store.markAllRead() }
                    } label: {
                        Image(systemName: "envelope.open")
                    }
                    .disabled(store.unread == 0)
                    .accessibilityLabel(lang.t("تعليم الكل كمقروء", "Mark all as read"))
                }
            }
            .refreshable { await store.load() }
            .sheet(item: $store.opened) { item in
                InboxDetailView(item: item)
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
    }

    private var shown: [InboxItem] { unreadOnly ? store.items.filter { !$0.read } : store.items }
}

struct InboxRow: View {
    @EnvironmentObject private var lang: LanguageStore
    let item: InboxItem

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: InboxStyle.icon(item))
                .font(.headline)
                .foregroundColor(InboxStyle.tone(item).ink)
                .frame(width: 42, height: 42)
                .background(InboxStyle.tone(item).soft)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline) {
                    Text(item.title).font(.subheadline.weight(item.read ? .regular : .bold)).lineLimit(2)
                    Spacer(minLength: 6)
                    if !item.read { Circle().fill(Tone.blue.ink).frame(width: 9, height: 9) }
                }
                if let preview = item.preview, !preview.isEmpty {
                    Text(preview).font(.footnote).foregroundColor(.secondary).lineLimit(2)
                }
                HStack(spacing: 8) {
                    if let student = item.studentName, !student.isEmpty { Label(student, systemImage: "person").font(.caption).foregroundColor(.secondary) }
                    Spacer()
                    Text(InboxStyle.when(item.createdAt, lang)).font(.caption).foregroundColor(.secondary)
                }
            }
        }
        .card()
    }
}

struct InboxDetailView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    let item: InboxFull

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 8) {
                        if let pill = InboxStyle.priorityPill(item.priority, lang) { Pill(text: pill.0, tone: pill.1, icon: "exclamationmark.circle.fill") }
                        if let category = InboxStyle.categoryLabel(item.category, lang) { Pill(text: category, tone: .blue) }
                    }
                    Text(item.title).font(.title3.weight(.bold))
                    HStack(spacing: 10) {
                        if let school = item.schoolName, !school.isEmpty { Label(school, systemImage: "building.2") }
                        if let student = item.studentName, !student.isEmpty { Label(student, systemImage: "person") }
                    }
                    .font(.footnote)
                    .foregroundColor(.secondary)
                    Text(InboxStyle.when(item.createdAt, lang)).font(.footnote).foregroundColor(.secondary)
                    Divider()
                    Text(item.body).font(.body).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الرسالة", "Message"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(lang.t("تم", "Done")) { dismiss() } }
            }
        }
    }
}

enum InboxStyle {
    static func icon(_ item: InboxItem) -> String {
        if item.priority == "important" { return "exclamationmark.bubble.fill" }
        return item.kind == "announcement" ? "megaphone.fill" : "envelope.fill"
    }

    static func tone(_ item: InboxItem) -> Tone {
        if item.priority == "important" { return .amber }
        return item.kind == "announcement" ? .violet : .blue
    }

    static func priorityPill(_ priority: String?, _ lang: LanguageStore) -> (String, Tone)? {
        priority == "important" ? (lang.t("مهم", "Important"), .amber) : nil
    }

    /// The kinds the server writes (lib/notifications.ts): about a student, and the administration's announcements.
    static func categoryLabel(_ category: String?, _ lang: LanguageStore) -> String? {
        switch category ?? "" {
        case "attendance": return lang.t("الحضور", "Attendance")
        case "late": return lang.t("التأخر", "Late arrival")
        case "exit": return lang.t("الخروج", "Early exit")
        case "behavior": return lang.t("السلوك", "Behaviour")
        case "academic": return lang.t("التحصيل", "Academic")
        case "health": return lang.t("الصحة", "Health")
        case "meeting": return lang.t("اجتماع", "Meeting")
        case "activity": return lang.t("نشاط", "Activity")
        case "commend": return lang.t("تشجيع", "Praise")
        case "general": return lang.t("عام", "General")
        case "announcement": return lang.t("إعلان", "Announcement")
        case "alert": return lang.t("تنبيه", "Alert")
        case "event": return lang.t("فعالية", "Event")
        case "update": return lang.t("تحديث", "Update")
        case "ad": return lang.t("إعلان", "Notice")
        default: return nil
        }
    }

    /// The day the message was sent, in the person's language.
    static func when(_ iso: String, _ lang: LanguageStore) -> String {
        DateText.medium(DateText.riyadhDay(fromISO: iso), lang.language)
    }
}
