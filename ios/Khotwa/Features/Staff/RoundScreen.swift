import SwiftUI

/// Where the person asked to go while a draft has unsaved changes (the website asks «save, leave without saving, or stay»).
private struct PendingMove: Identifiable {
    let id = UUID()
    let date: String?
    let grade: String?
    let classroom: String?
}

/// «جولة الحصر»: one class on one day. Everybody starts present; mark who is absent or late, add notes, then approve the whole class.
struct RoundScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    @StateObject private var model = RoundModel()

    @State private var reviewing = false
    @State private var pending: PendingMove?
    @State private var asking = false
    @State private var openNotes: Set<String> = []
    @State private var resetting = false

    var body: some View {
        Group {
            if let data = store.data {
                content(data)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .onAppear { if let data = store.data { model.sync(data) } }
        .onChange(of: store.dataVersion) { _ in if let data = store.data { model.sync(data) } }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    // MARK: Content

    @ViewBuilder
    private func content(_ data: StaffData) -> some View {
        let roster = model.roster(data)
        let round = model.round(data)
        let counts = model.counts(roster)
        let changed = model.changedElsewhere(data)
        let outdated = model.isOutdated(data)
        let locked = store.saving || changed || outdated
        List {
            selection(data, round: round)
            if changed { changedBanner(data) }
            if outdated { outdatedBanner }
            summary(counts, round: round)
            studentsSection(data, roster: roster, locked: locked)
            saveSection(data, roster: roster, round: round, counts: counts, locked: locked)
        }
        .listStyle(.insetGrouped)
        .searchable(text: $model.search, prompt: lang.t("البحث داخل الفصل…", "Search in the class…"))
        .confirmationDialog(lang.t("لديك حصر لم يُحفظ", "You have an unsaved round"), isPresented: $asking, titleVisibility: .visible, presenting: pending) { move in
            Button(lang.t("اعتماد الحصر والانتقال", "Approve and move on")) { approveThenMove(move, data) }
            Button(lang.t("انتقال دون حفظ", "Move without saving"), role: .destructive) { apply(move, data) }
            Button(lang.t("البقاء في الفصل", "Stay in the class"), role: .cancel) {}
        } message: { _ in
            Text(lang.t("الفصل الحالي: ", "Current class: ") + model.grade + " / " + model.classroom + " • " + model.date)
        }
        .alert(lang.t("مراجعة الحصر قبل الاعتماد", "Review the round before approving"), isPresented: $reviewing) {
            Button(lang.t("تأكيد اعتماد الحصر", "Confirm and approve")) { approve(data) }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        } message: {
            Text(reviewText(counts))
        }
        .alert(lang.t("إعادة تحميل الحصر", "Reload the round"), isPresented: $resetting) {
            Button(lang.t("إعادة تحميل", "Reload")) { model.reload(data) }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        } message: {
            Text(lang.t("سيتم استبدال التغييرات غير المحفوظة بالرصد المحفوظ لدى المدرسة.", "Unsaved changes will be replaced by what the school has saved."))
        }
    }

    private func reviewText(_ counts: AttendanceLogic.Counts) -> String {
        let head: String = model.grade + " / " + model.classroom + " • " + model.date
        let present: String = lang.t("حاضر: ", "Present: ") + "\(counts.present)"
        let absent: String = lang.t("غائب: ", "Absent: ") + "\(counts.absent)"
        let late: String = lang.t("من الحاضرين متأخرون: ", "of whom late: ") + "\(counts.late)"
        let note: String = lang.t("سيُحفظ رصد جميع طلاب هذا الفصل.", "Every student of this class will be saved.")
        return head + "\n" + present + " • " + late + " • " + absent + "\n" + note
    }

    // MARK: Choosing the class

    private func dayBinding(_ data: StaffData) -> Binding<Date> {
        Binding(
            get: { DateText.date(fromDay: model.date) ?? Date() },
            set: { picked in
                let day = DateText.day(picked)
                if day != model.date { request(PendingMove(date: day, grade: nil, classroom: nil), data) }
            }
        )
    }

    private func request(_ move: PendingMove, _ data: StaffData) {
        if store.saving { return }
        if model.dirty {
            pending = move
            asking = true
        } else {
            apply(move, data)
        }
    }

    private func apply(_ move: PendingMove, _ data: StaffData) {
        model.move(date: move.date, grade: move.grade, classroom: move.classroom, data)
    }

    private func approveThenMove(_ move: PendingMove, _ data: StaffData) {
        Task {
            if await saveDraft(data) { apply(move, data) }
        }
    }

    private func selection(_ data: StaffData, round: StaffRound?) -> some View {
        let grades = AttendanceLogic.grades(data)
        let classes = AttendanceLogic.classrooms(data, grade: model.grade, date: model.date)
        return Section {
            HStack {
                Text(lang.t("جولة حصر الحضور والغياب", "Attendance round")).font(.headline)
                Spacer()
                statusPill(round)
            }
            DatePicker(lang.t("التاريخ — توقيت الرياض", "Date (Riyadh)"), selection: dayBinding(data), in: ...Date(), displayedComponents: .date)
                .environment(\.calendar, DateText.calendar)
                .environment(\.timeZone, DateText.riyadh)
                .disabled(store.saving)
            Picker(lang.t("الصف", "Grade"), selection: Binding(get: { model.grade }, set: { new in
                if new != model.grade { request(PendingMove(date: nil, grade: new, classroom: nil), data) }
            })) {
                ForEach(grades, id: \.self) { Text($0).tag($0) }
            }
            .disabled(store.saving)
            Picker(lang.t("الفصل", "Class"), selection: Binding(get: { model.classroom }, set: { new in
                if new != model.classroom { request(PendingMove(date: nil, grade: nil, classroom: new), data) }
            })) {
                ForEach(classes, id: \.self) { Text($0).tag($0) }
            }
            .disabled(store.saving)
            if let round = round, let at = round.savedAt, !at.isEmpty {
                Text(approvalLine(round, at: at)).font(.footnote).foregroundColor(.secondary)
            }
        } footer: {
            Text(lang.t("اضغط حالة الطالب الغائب لتحديده، واترك بقية الطلاب حاضرين. إذا حضر الطالب بعد رصد غيابه اختر «متأخر». لا يُحفظ الرصد حتى اعتماد الحصر أو حفظ تعديله.", "Mark only the students who are absent and leave everybody else present. If a student comes after being marked absent, choose «Late». Nothing is saved until the round is approved."))
        }
    }

    @ViewBuilder
    private func statusPill(_ round: StaffRound?) -> some View {
        if let round = round {
            if round.completed == 1 {
                Pill(text: lang.t("الحصر معتمد", "Round approved"), tone: .green)
            } else {
                Pill(text: lang.t("حصر جزئي بالباركود", "Partial (barcode)"), tone: .amber)
            }
        } else {
            Pill(text: lang.t("لم يعتمد الحصر بعد", "Not approved yet"), tone: .slate)
        }
    }

    private func draftState(_ round: StaffRound?) -> String {
        if model.dirty { return lang.t("تغييرات غير محفوظة", "Unsaved changes") }
        if round != nil { return lang.t("عرض الرصد المحفوظ", "Showing the saved round") }
        return lang.t("مسودة قبل الاعتماد", "Draft before approval")
    }

    private func approvalLine(_ round: StaffRound, at: String) -> String {
        let by: String = round.actor ?? ""
        let when: String = DateText.stamp(fromISO: at, lang.language)
        var line: String = lang.t("آخر اعتماد: ", "Last approved: ") + when
        if !by.isEmpty { line += " • " + by }
        line += lang.t(" • النسخة ", " • version ")
        line += String(round.revision)
        return line
    }

    private func changedBanner(_ data: StaffData) -> some View {
        Section {
            Label(lang.t("تغير الحصر لدى مستخدم آخر. أعد تحميله قبل التعديل.", "A colleague changed this round. Reload it before editing."), systemImage: "exclamationmark.triangle.fill")
                .foregroundColor(Tone.red.ink)
                .font(.footnote)
            Button(lang.t("إعادة تحميل", "Reload")) {
                if model.dirty { resetting = true } else { model.reload(data) }
            }
        }
    }

    private var outdatedBanner: some View {
        Section {
            Label(lang.t("تغير توزيع الطلاب بين الفصول. حدّث قوائم الفصول لإظهار الطلاب في فصولهم الحالية مع الاحتفاظ برصدهم وملاحظاتهم.", "Students moved between classes. Update the class lists to show them in their current classes, keeping their marks and notes."), systemImage: "arrow.triangle.2.circlepath")
                .foregroundColor(Tone.amber.ink)
                .font(.footnote)
            Button(lang.t("تحديث قوائم الفصول", "Update class lists")) {
                Task { _ = await store.syncRoster() }
            }
            .disabled(store.saving || model.dirty)
            if model.dirty {
                Text(lang.t("احفظ التعديلات أو أعد تحميل الحصر أولًا.", "Save or reload the round first.")).font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    // MARK: Students

    private func summary(_ counts: AttendanceLogic.Counts, round: StaffRound?) -> some View {
        Section {
            HStack(spacing: 8) {
                figure("\(counts.total)", lang.t("طالب", "Students"), .slate)
                figure("\(counts.present)", lang.t("حاضر", "Present"), .green)
                figure("\(counts.late)", lang.t("متأخر", "Late"), .amber)
                figure("\(counts.absent)", lang.t("غائب", "Absent"), .red)
            }
            HStack {
                Text(draftState(round))
                    .font(.footnote)
                    .foregroundColor(model.dirty ? Tone.amber.ink : .secondary)
                Spacer()
            }
        }
    }

    private func figure(_ value: String, _ label: String, _ tone: Tone) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.title3.weight(.bold)).foregroundColor(tone.ink).monospacedDigit()
            Text(label).font(.caption).foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(tone.soft)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private func studentsSection(_ data: StaffData, roster: [RosterEntry], locked: Bool) -> some View {
        let shown = model.visible(roster)
        return Section {
            Toggle(lang.t("عرض الغائبين فقط", "Show absent only"), isOn: $model.absentsOnly)
            Button(lang.t("الكل حاضر في المسودة", "Everybody present in the draft")) { model.allPresent(data) }
                .disabled(locked || roster.isEmpty)
            if roster.isEmpty {
                EmptyState(icon: "person.3", title: lang.t("لا يوجد طلاب لهذا الفصل", "No students in this class"), message: lang.t("اختر الصف والفصل أو أضف الطلاب من إدارة الطلاب.", "Choose the grade and class, or add students in student management."))
            } else if shown.isEmpty {
                Text(lang.t("لا توجد بطاقات مطابقة للبحث.", "No students match the search.")).foregroundColor(.secondary)
            }
            ForEach(shown) { student in
                studentRow(student, locked: locked)
            }
        }
    }

    private func statusTone(_ status: String) -> Tone {
        if status == "absent" { return .red }
        return status == "late" ? .amber : .green
    }

    private func studentRow(_ student: RosterEntry, locked: Bool) -> some View {
        let status = model.status(of: student.id)
        let tone: Tone = statusTone(status)
        let showNotes: Bool = openNotes.contains(student.id) || !model.notes(of: student.id).isEmpty
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Text(String(student.name.prefix(1)))
                    .font(.subheadline.weight(.bold))
                    .foregroundColor(tone.ink)
                    .frame(width: 32, height: 32)
                    .background(tone.soft)
                    .clipShape(Circle())
                Text(student.name).font(.subheadline.weight(.semibold))
                Spacer()
                Button {
                    if openNotes.contains(student.id) { openNotes.remove(student.id) } else { openNotes.insert(student.id) }
                } label: {
                    Image(systemName: showNotes ? "text.bubble.fill" : "text.bubble").foregroundColor(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(lang.t("ملاحظة الرصد", "Note"))
            }
            Picker("", selection: Binding(get: { model.status(of: student.id) }, set: { model.mark(student.id, $0) })) {
                Text(lang.t("حاضر", "Present")).tag("present")
                Text(lang.t("متأخر", "Late")).tag("late")
                Text(lang.t("غائب", "Absent")).tag("absent")
            }
            .pickerStyle(.segmented)
            .disabled(locked)
            if showNotes {
                TextField(lang.t("ملاحظة اختيارية…", "Optional note…"), text: Binding(get: { model.notes(of: student.id) }, set: { model.setNotes(student.id, $0) }))
                    .font(.footnote)
                    .disabled(locked)
            }
        }
        .padding(.vertical, 4)
    }

    // MARK: Approving

    private func saveSection(_ data: StaffData, roster: [RosterEntry], round: StaffRound?, counts: AttendanceLogic.Counts, locked: Bool) -> some View {
        let nothingToSave: Bool = round?.completed == 1 && !model.dirty
        return Section {
            if store.saving {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(round != nil ? lang.t("حفظ تعديل الحصر", "Save changes to the round") : lang.t("اعتماد الحصر", "Approve the round")) { reviewing = true }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(locked || roster.isEmpty || nothingToSave)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        } footer: {
            Text(lang.t("الاعتماد يسجل الفصل كاملًا ويمنع تكرار رصد الطالب في اليوم نفسه.", "Approving records the whole class and prevents marking a student twice in the same day."))
        }
    }

    private func approve(_ data: StaffData) {
        Task { _ = await saveDraft(data) }
    }

    /// Saves the draft; on success the draft is reloaded from what the server now holds.
    private func saveDraft(_ data: StaffData) async -> Bool {
        let body = model.payload(data)
        let saved = await store.saveRound(body)
        if saved, let fresh = store.data { model.reload(fresh) }
        return saved
    }
}
