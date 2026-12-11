import SwiftUI

/// The absence officer's app: «حصر اليوم» (today's classes, each student marked present, late or absent until the school's cut-off),
/// «التقرير» (the Noor absence list as an Excel file) and «حسابي». The list refreshes every minute so the 10:00 lock and a colleague's marks show.
struct AbsenceHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    let account: Account
    @StateObject private var store = AbsenceStore()

    var body: some View {
        TabView {
            RollScreen(store: store)
                .tabItem { Label(lang.t("حصر اليوم", "Today's roll"), systemImage: "checklist") }
            AbsenceReportScreen(store: store)
                .tabItem { Label(lang.t("التقرير", "Report"), systemImage: "doc.richtext") }
            AccountView(account: account)
                .tabItem { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
        }
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
            // Every minute while the app is open (the website does the same), but never in the middle of saving a mark.
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 60_000_000_000)
                if scenePhase == .active { await store.refresh() }
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active { Task { await store.refresh() } }
        }
    }
}

/// A student found by name, with the class they are in.
private struct RollHit: Identifiable {
    let entry: RollClass
    let student: RollStudent
    var id: String { student.id }
}

struct RollScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AbsenceStore
    @State private var search = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let message = store.loadError, store.day == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let day = store.day {
                        content(day)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("حصر اليوم", "Today's roll"))
            .searchable(text: $search, prompt: lang.t("ابحث عن طالب بالاسم", "Find a student by name"))
            .refreshable { await store.load() }
            .navigationDestination(for: String.self) { id in
                ClassRollView(store: store, classID: id)
            }
            // Marks made from the search results; a class screen on top of this one has its own alert.
            .alert(lang.t("تعذر حفظ التسجيل", "Could not save"), isPresented: Binding(get: { store.actionError != nil && !query.isEmpty }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) { Task { await store.load() } }
            } message: {
                Text(store.actionError ?? "")
            }
        }
    }

    private var query: String { NoorReport.norm(search) }

    @ViewBuilder
    private func content(_ day: RollDay) -> some View {
        if query.isEmpty {
            overview(day)
        } else {
            results(day)
        }
    }

    @ViewBuilder
    private func results(_ day: RollDay) -> some View {
        let hits: [RollHit] = day.classes.flatMap { entry in
            entry.students.filter { NoorReport.norm($0.name).contains(query) }.map { RollHit(entry: entry, student: $0) }
        }
        if hits.isEmpty {
            EmptyState(icon: "magnifyingglass", title: lang.t("لا يوجد طالب بهذا الاسم", "No student has that name"))
        } else {
            windowBanner(day.window)
            ForEach(hits) { hit in
                MarkRow(store: store, student: hit.student, entry: hit.entry, showClass: true).card()
            }
        }
    }

    @ViewBuilder
    private func overview(_ day: RollDay) -> some View {
        Text(DateText.long(day.day, lang.language) + ((day.school ?? "").isEmpty ? "" : " • " + (day.school ?? "")))
            .font(.subheadline)
            .foregroundColor(.secondary)

        windowBanner(day.window)

        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            StatTile(value: "\(day.counts.unmarked)", label: lang.t("لم يُسجَّلوا", "Not recorded"), tone: .slate, icon: "circle.dashed")
            StatTile(value: "\(day.counts.present)", label: lang.t("حاضرون", "Present"), tone: .green, icon: "checkmark.circle.fill")
            StatTile(value: "\(day.counts.late)", label: lang.t("متأخرون", "Late"), tone: .amber, icon: "clock.fill")
            StatTile(value: "\(day.counts.absent)", label: lang.t("غائبون", "Absent"), tone: .red, icon: "xmark.circle.fill")
        }

        SectionHeader(title: lang.t("الفصول", "Classes"), detail: "\(day.classes.count)")
        if day.classes.isEmpty {
            EmptyState(icon: "tray", title: lang.t("لا توجد فصول لهذا اليوم", "No classes for today"))
        } else {
            ForEach(day.classes) { entry in
                NavigationLink(value: entry.id) {
                    classRow(entry)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func windowBanner(_ window: RollWindow) -> some View {
        let tone: Tone = window.open ? .blue : .amber
        let text: String
        if window.open {
            if let minutes = window.minutesLeft {
                text = lang.t("التعديل متاح حتى الساعة \(window.closesAt ?? "10:00") • بقي \(minutes) دقيقة", "You can edit until \(window.closesAt ?? "10:00") • \(minutes) min left")
            } else {
                text = lang.t("التعديل متاح حتى الساعة \(window.closesAt ?? "10:00")", "You can edit until \(window.closesAt ?? "10:00")")
            }
        } else {
            text = lang.t("انتهى وقت التعديل. يعدّل وكيل شؤون الطلاب الحالات بعد ذلك.", "Editing time is over. Student Affairs changes marks after this.")
        }
        return Label(text, systemImage: window.open ? "clock.badge.checkmark" : "lock.fill")
            .font(.subheadline)
            .foregroundColor(tone.ink)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tone.soft)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func classRow(_ entry: RollClass) -> some View {
        let total = entry.students.count
        let counts = AbsenceStore.counts(of: [entry])
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(entry.grade + " • " + entry.classroom).font(.headline)
                Spacer()
                Text("\(entry.marked)/\(total)").font(.subheadline.weight(.semibold)).foregroundColor(.secondary).monospacedDigit()
                Image(systemName: lang.language.isArabic ? "chevron.left" : "chevron.right").foregroundColor(.secondary)
            }
            ProgressView(value: Double(entry.marked), total: Double(max(total, 1))).tint(Brand.solid)
            HStack(spacing: 6) {
                if counts.absent > 0 { Pill(text: lang.t("غائب", "Absent") + " \(counts.absent)", tone: .red) }
                if counts.late > 0 { Pill(text: lang.t("متأخر", "Late") + " \(counts.late)", tone: .amber) }
                if counts.unmarked > 0 { Pill(text: lang.t("متبقٍ", "Left") + " \(counts.unmarked)", tone: .slate) }
                if counts.unmarked == 0 && total > 0 { Pill(text: lang.t("مكتمل", "Done"), tone: .green, icon: "checkmark") }
            }
        }
        .card()
    }
}

/// One class: every student with three buttons. The server saves the class after each tap and returns it as saved.
struct ClassRollView: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AbsenceStore
    let classID: String
    @State private var confirmSettle = false
    /// «all», «open» (not recorded yet) or «marked» (absent or late).
    @State private var filter = "all"

    var body: some View {
        Group {
            if let entry = store.rollClass(id: classID) {
                list(entry)
            } else {
                EmptyState(icon: "tray", title: lang.t("لم يعد هذا الفصل في القائمة", "This class is no longer in the list"))
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(store.rollClass(id: classID).map { $0.grade + " • " + $0.classroom } ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .alert(lang.t("تعذر حفظ التسجيل", "Could not save"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) { Task { await store.load() } }
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func shown(_ entry: RollClass) -> [RollStudent] {
        switch filter {
        case "open": return entry.students.filter { $0.status == "unmarked" }
        case "marked": return entry.students.filter { $0.status == "absent" || $0.status == "late" }
        default: return entry.students
        }
    }

    private func list(_ entry: RollClass) -> some View {
        List {
            Section {
                Picker("", selection: $filter) {
                    Text(lang.t("الكل", "All")).tag("all")
                    Text(lang.t("لم يُسجَّل", "Not recorded")).tag("open")
                    Text(lang.t("غياب وتأخر", "Absent or late")).tag("marked")
                }
                .pickerStyle(.segmented)
            }
            Section {
                ForEach(shown(entry)) { student in
                    MarkRow(store: store, student: student, entry: entry, showClass: false)
                        .padding(.vertical, 4)
                }
            } footer: {
                if store.isOpen {
                    Button {
                        confirmSettle = true
                    } label: {
                        Label(lang.t("إنهاء الفصل: الباقون حاضرون", "Finish class: the rest are present"), systemImage: "checkmark.circle")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(store.settling || entry.marked == entry.students.count)
                    .padding(.top, 12)
                }
            }
        }
        .listStyle(.insetGrouped)
        .confirmationDialog(
            lang.t("تسجيل كل من لم يُسجَّل كحاضر؟", "Mark everyone not recorded as present?"),
            isPresented: $confirmSettle,
            titleVisibility: .visible
        ) {
            Button(lang.t("نعم، أنهِ الفصل", "Yes, finish the class")) { Task { await store.settle(entry) } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        }
    }
}

/// One student with the three marks. The same row in a class and in the search results.
struct MarkRow: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AbsenceStore
    let student: RollStudent
    let entry: RollClass
    let showClass: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(student.name).font(.body)
                    if showClass { Text(entry.grade + " • " + entry.classroom).font(.footnote).foregroundColor(.secondary) }
                }
                Spacer()
                if store.savingID == student.id { ProgressView() }
            }
            HStack(spacing: 8) {
                markButton("present", lang.t("حاضر", "Present"))
                markButton("late", lang.t("متأخر", "Late"))
                markButton("absent", lang.t("غائب", "Absent"))
            }
        }
    }

    private func markButton(_ status: String, _ title: String) -> some View {
        let chosen = student.status == status
        let tone = AttendanceStyle.tone(status)
        return Button {
            Task { await store.mark(student, as: status, in: entry) }
        } label: {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 9)
                .foregroundColor(chosen ? .white : tone.ink)
                .background(chosen ? tone.ink : tone.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.borderless)
        .disabled(!store.isOpen || store.savingID != nil)
        .accessibilityLabel(student.name + ": " + title)
    }
}
