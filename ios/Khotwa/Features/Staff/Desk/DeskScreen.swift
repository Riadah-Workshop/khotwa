import SwiftUI

/// «وش عندي اليوم؟»: one list of what waits for Student Affairs: parents' messages and thanks, open case follow-ups, today's cases and absences
/// whose notice has not been confirmed sent, and absence follow-ups; with the day's documented achievements. Tap a task to open where it is done.
struct DeskScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    @ObservedObject var desk: DeskStore
    @ObservedObject var parentMessages: ParentMessagesStore
    let recorder: String

    @State private var group = "all"
    @State private var query = ""
    @State private var limit = 50

    private var result: DeskResult? {
        guard let data = staff.data else { return nil }
        return WorkDesk.build(data, messages: desk.messages?.messages ?? [], events: desk.messages?.events ?? [], ui: DeskWords.ui(lang))
    }

    private func shown(_ result: DeskResult) -> [DeskTask] {
        result.tasks.filter { task in
            (!desk.messagesFailed || (task.kind != .message && task.kind != .thanks)) && (desk.messages != nil || (task.kind != .message && task.kind != .thanks))
                && (group == "all" || task.kind.rawValue == group)
                && (query.trimmed.isEmpty || [task.title, task.detail, task.kind.name(lang)].joined(separator: " ").contains(query.trimmed))
        }
    }

    var body: some View {
        Group {
            if let result = result {
                content(result)
            } else if let message = staff.loadError {
                ScrollView { LoadFailure(message: message) { Task { await staff.load() } }.padding(18) }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("وش عندي اليوم؟", "What is on my desk?"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if staff.data == nil { await staff.load() }
            await desk.loadMessages()
        }
        .refreshable {
            await staff.load()
            await desk.loadMessages()
        }
    }

    private func content(_ result: DeskResult) -> some View {
        let known = desk.messages != nil && !desk.messagesFailed
        let rows = shown(result)
        return List {
            Section {
                HStack(spacing: 10) {
                    StatTile(value: known ? String(result.tasks.count) : "…", label: lang.t("بانتظار الإجراء", "Waiting"), tone: .amber, icon: "tray.full.fill")
                    StatTile(value: known ? String(result.completed) : "…", label: lang.t("أُنجز اليوم (موثّق)", "Done today (documented)"), tone: .green, icon: "checkmark.seal.fill")
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(result.today + " • " + lang.t("توقيت الرياض", "Riyadh time"))
                    if desk.messagesFailed { Text(lang.t("تعذر قراءة رسائل أولياء الأمور، فلا تُحسب مهامها الآن. اسحب للتحديث.", "The parents' messages could not be read, so their tasks are not counted now. Pull to refresh.")).foregroundColor(Tone.amber.ink) }
                }
            }
            Section {
                ChipBar(items: chips(result, known: known), selection: $group)
                    .listRowInsets(EdgeInsets())
                TextField(lang.t("بحث في المهام", "Search the tasks"), text: $query)
            }
            Section {
                if rows.isEmpty {
                    EmptyState(icon: "sparkles", title: lang.t("لا مهام بانتظارك", "Nothing is waiting for you"), message: lang.t("كل ما يظهر هنا يختفي عند توثيقه في خطوة.", "Everything here goes away once it is documented in Khotwa."))
                        .listRowBackground(Color.clear)
                }
                ForEach(rows.prefix(limit)) { task in
                    NavigationLink {
                        destination(task)
                    } label: {
                        row(task)
                    }
                }
                if rows.count > limit {
                    Button(lang.t("عرض المزيد", "Show more")) { limit += 50 }
                }
            }
        }
        .listStyle(.insetGrouped)
        .onChange(of: group) { _ in limit = 50 }
        .onChange(of: query) { _ in limit = 50 }
    }

    private func chips(_ result: DeskResult, known: Bool) -> [ChipItem<String>] {
        var items: [ChipItem<String>] = [ChipItem(id: "all", label: lang.t("الكل", "All"))]
        for kind in DeskKind.allCases {
            let counted = known || (kind != .message && kind != .thanks)
            items.append(ChipItem(id: kind.rawValue, label: kind.name(lang) + (counted ? " (\(result.count(kind)))" : "")))
        }
        return items
    }

    private func row(_ task: DeskTask) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: task.kind.icon).foregroundColor(tone(task.kind).ink).frame(width: 26)
            VStack(alignment: .leading, spacing: 3) {
                Text(task.title).font(.subheadline.weight(.semibold))
                Text(task.detail).font(.footnote).foregroundColor(.secondary).lineLimit(2)
                HStack(spacing: 8) {
                    Pill(text: task.kind.name(lang), tone: tone(task.kind))
                    if task.phoneMissing { Pill(text: lang.t("لا رقم صالح", "No usable number"), tone: .red) }
                    if !WorkDesk.day(task.at).isEmpty { Text(DateText.stamp(fromISO: task.at, lang.language)).font(.caption).foregroundColor(.secondary) }
                }
            }
        }
        .padding(.vertical, 2)
    }

    private func tone(_ kind: DeskKind) -> Tone {
        switch kind {
        case .message: return .violet
        case .thanks: return .red
        case .follow: return .blue
        case .caseNotify: return .violet
        case .absenceNotify: return .blue
        case .absenceFollow: return .slate
        }
    }

    @ViewBuilder
    private func destination(_ task: DeskTask) -> some View {
        switch task.kind {
        case .message, .thanks:
            ParentMessagesScreen(store: parentMessages, staff: staff)
        case .absenceFollow:
            FollowCentreScreen(store: staff)
        default:
            if let id = task.studentId { StudentDetailView(store: staff, studentID: id, recorder: recorder) } else { EmptyState(icon: "person", title: lang.t("الطالب غير موجود", "The student is not in the list")) }
        }
    }
}
