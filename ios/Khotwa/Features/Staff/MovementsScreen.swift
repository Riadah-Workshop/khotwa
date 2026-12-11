import SwiftUI

/// «القبول والنقل»: new admissions and transfers in and out, with a follow-up checklist. An internal record; it does not change the student in the directory.
struct MovementsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: MovementsStore
    @ObservedObject var staff: StaffStore
    let school: String
    let responsible: String

    @State private var kind = ""
    @State private var status = "all"
    @State private var query = ""
    @State private var editing: MovementDraft?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil && editing == nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var statusFilter: String { status == "all" ? "" : status }

    var body: some View {
        VStack(spacing: 0) {
            ChipBar(items: chips, selection: $status)
            content
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("القبول والنقل", "Admissions and transfers"))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: lang.t("بحث في الطلبات", "Search requests"))
        .toolbar { ToolbarItem(placement: .primaryAction) { newMenu } }
        .task { await store.load() }
        .sheet(item: $editing) { draft in
            MovementFormSheet(store: store, staff: staff, start: draft)
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private var chips: [ChipItem<String>] {
        let rows: [StaffMovement] = store.rows ?? []
        let everything: String = lang.t("الكل", "All") + " (" + String(rows.count) + ")"
        var items: [ChipItem<String>] = [ChipItem(id: "all", label: everything, badge: 0)]
        for value in Movements.statuses {
            let label: String = Movements.statusName(value, lang) + " (" + String(Movements.count(rows, status: value)) + ")"
            items.append(ChipItem(id: value, label: label, badge: 0))
        }
        return items
    }

    private var newMenu: some View {
        Menu {
            ForEach(Movements.kinds, id: \.self) { value in
                Button(Movements.kindName(value, lang)) {
                    editing = MovementDraft.new(kind: value, responsible: responsible, today: DateText.today())
                }
            }
        } label: {
            Image(systemName: "plus.circle.fill")
        }
        .accessibilityLabel(lang.t("طلب جديد", "New request"))
    }

    // MARK: List

    @ViewBuilder
    private var content: some View {
        if let message = store.loadError, store.rows == nil {
            LoadFailure(message: message) { Task { await store.load() } }
        } else if let rows = store.rows {
            list(rows)
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func list(_ rows: [StaffMovement]) -> some View {
        let shown: [StaffMovement] = Movements.filtered(rows, kind: kind, status: statusFilter, query: query)
        return List {
            introSection
            filterSection(shown)
            Section {
                if let notice = store.notice {
                    Label(notice, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundColor(Tone.green.ink)
                }
                if shown.isEmpty {
                    EmptyState(icon: "person.badge.plus", title: lang.t("لا توجد طلبات مطابقة.", "No matching requests."))
                }
                ForEach(shown) { row in
                    card(row)
                }
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.load() }
    }

    private var introSection: some View {
        Section {
            Text(lang.t("متابعة قبول الطلاب الجدد والنقل من المدرسة وإليها.", "Track new admissions and transfers to and from the school."))
                .font(.subheadline)
        } footer: {
            Text(lang.t("سجل متابعة داخلي؛ الإجراء الرسمي يُستكمل في النظام المعتمد. إكمال الطلب هنا لا يحذف الطالب ولا يغيّر حالته في دليل الطلاب.", "Internal tracking; complete official processing in the approved system. Completing a request here does not delete or change the student in the directory."))
        }
    }

    private func filterSection(_ shown: [StaffMovement]) -> some View {
        let count: String = String(shown.count) + " " + lang.t("طلب", "requests")
        return Section {
            Picker(lang.t("نوع الطلب", "Request type"), selection: $kind) {
                Text(lang.t("الكل", "All")).tag("")
                ForEach(Movements.kinds, id: \.self) { Text(Movements.kindName($0, lang)).tag($0) }
            }
            HStack {
                Text(count).font(.footnote).foregroundColor(.secondary)
                Spacer()
                if !shown.isEmpty { shareList(shown) }
            }
        }
    }

    private func shareList(_ shown: [StaffMovement]) -> some View {
        ShareLink(item: Movements.report(shown, school: school, today: DateText.today(), lang)) {
            Label(lang.t("مشاركة القائمة المعروضة", "Share filtered list"), systemImage: "square.and.arrow.up")
                .font(.footnote.weight(.semibold))
        }
        .buttonStyle(SoftButtonStyle(tone: .slate))
    }

    // MARK: Cards

    private func card(_ row: StaffMovement) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            cardHead(row)
            cardFacts(row)
            if !row.notes.isEmpty { Text(row.notes).font(.footnote).foregroundColor(.secondary) }
            cardButtons(row)
        }
        .padding(.vertical, 4)
    }

    private func cardHead(_ row: StaffMovement) -> some View {
        let place: String = (row.grade + " " + row.classroom).trimmed
        return HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).font(.subheadline.weight(.semibold))
                if !place.isEmpty { Text(place).font(.footnote).foregroundColor(.secondary) }
            }
            Spacer()
            Pill(text: Movements.statusName(row.status, lang), tone: Movements.tone(row.status))
        }
    }

    private func cardFacts(_ row: StaffMovement) -> some View {
        let day: String = DateText.medium(row.date, lang.language)
        let steps: String = String(row.checks.count) + "/4 " + lang.t("خطوات مكتملة", "steps complete")
        return VStack(alignment: .leading, spacing: 2) {
            Text(Movements.kindName(row.kind, lang) + " · " + day).font(.footnote.weight(.semibold))
            if !row.school.isEmpty { Text(row.school).font(.footnote) }
            Text(steps).font(.caption).foregroundColor(.secondary)
        }
    }

    private func cardButtons(_ row: StaffMovement) -> some View {
        let linked: Bool = !row.studentId.isEmpty && staff.studentsByID[row.studentId] != nil
        return HStack(spacing: 8) {
            Button(lang.t("تعديل ومتابعة", "Edit / follow up")) { editing = MovementDraft(row: row) }
                .buttonStyle(SoftButtonStyle(tone: .blue))
            ShareLink(item: Movements.report([row], school: school, today: DateText.today(), lang)) {
                Label(lang.t("مشاركة", "Share"), systemImage: "square.and.arrow.up")
            }
            .buttonStyle(SoftButtonStyle(tone: .slate))
            if linked {
                NavigationLink(value: row.studentId) {
                    Label(lang.t("ملف الطالب", "Student file"), systemImage: "graduationcap")
                }
                .buttonStyle(SoftButtonStyle(tone: .teal))
            }
        }
    }
}
