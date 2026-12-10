import SwiftUI

/// The absence officer's app: today's classes, each student marked present, late or absent until the school's cut-off.
struct AbsenceHome: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = AbsenceStore()

    var body: some View {
        TabView {
            RollScreen(store: store)
                .tabItem { Label(lang.t("حصر اليوم", "Today's roll"), systemImage: "checklist") }
            AccountView(account: account)
                .tabItem { Label(lang.t("حسابي", "Account"), systemImage: "person.crop.circle") }
        }
        .task {
            store.attach(session: session, lang: lang)
            await store.load()
        }
    }
}

struct RollScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AbsenceStore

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
            .refreshable { await store.load() }
            .navigationDestination(for: String.self) { id in
                ClassRollView(store: store, classID: id)
            }
        }
    }

    @ViewBuilder
    private func content(_ day: RollDay) -> some View {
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

    private func list(_ entry: RollClass) -> some View {
        List {
            Section {
                ForEach(entry.students) { student in
                    studentRow(student, in: entry)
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

    private func studentRow(_ student: RollStudent, in entry: RollClass) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(student.name).font(.body)
                Spacer()
                if store.savingID == student.id { ProgressView() }
            }
            HStack(spacing: 8) {
                markButton(student, entry, "present", lang.t("حاضر", "Present"))
                markButton(student, entry, "late", lang.t("متأخر", "Late"))
                markButton(student, entry, "absent", lang.t("غائب", "Absent"))
            }
        }
        .padding(.vertical, 4)
    }

    private func markButton(_ student: RollStudent, _ entry: RollClass, _ status: String, _ title: String) -> some View {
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
