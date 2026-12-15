import SwiftUI

/// «إبلاغ غياب»: the parent tells the school a child will be away (an appointment, illness, travel, a family matter), from one school day to
/// another, up to 30 school days ahead. Student Affairs sees it in the morning; nobody has to phone. The notice can be taken back before it starts
/// (or ended once it has). The website also takes an attachment; the app does not yet. The server decides what is allowed (app/api/parent/absence).
struct AbsenceSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let child: Child
    @State private var showForm = false
    @State private var toCancel: AbsenceNotice?

    private var rows: [AbsenceNotice] {
        (store.absence?.notices ?? []).filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? "") }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                showForm = true
            } label: {
                Label(lang.t("إبلاغ غياب جديد", "Tell the school about an absence"), systemImage: "calendar.badge.plus")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .amber))
            Text(lang.t("أخبر المدرسة بغياب ابنك مسبقًا، وسيراه وكيل شؤون الطلاب في الصباح دون حاجة للاتصال بك.", "Tell the school in advance that your child will be away. Student Affairs sees it in the morning; nobody has to phone you."))
                .font(.footnote)
                .foregroundColor(.secondary)
            if store.absence == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else if rows.isEmpty {
                EmptyState(icon: "calendar.badge.clock", title: lang.t("لا توجد إبلاغات غياب", "No absence notices"), message: lang.t("ستظهر هنا إبلاغاتك للمدرسة.", "Your notices to the school appear here."))
            } else {
                ForEach(rows) { notice in row(notice) }
            }
        }
        .sheet(isPresented: $showForm) { AbsenceFormView(store: store, child: child) }
        .confirmationDialog(lang.t("إلغاء إبلاغ الغياب؟", "Cancel this absence notice?"), isPresented: Binding(get: { toCancel != nil }, set: { if !$0 { toCancel = nil } }), titleVisibility: .visible) {
            Button(lang.t("إلغاء الإبلاغ", "Cancel the notice"), role: .destructive) {
                if let notice = toCancel { Task { await store.cancelAbsence(notice) } }
                toCancel = nil
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) { toCancel = nil }
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showForm }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func row(_ notice: AbsenceNotice) -> some View {
        let active = notice.status == "active"
        let days: String = notice.from == notice.to
            ? DateText.long(notice.from, lang.language)
            : DateText.medium(notice.from, lang.language) + " → " + DateText.medium(notice.to, lang.language)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Label(days, systemImage: "calendar").font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: active ? lang.t("نشط", "Active") : lang.t("ملغي", "Cancelled"), tone: active ? .green : .slate)
            }
            Text(AbsenceKinds.label(notice.kind, lang)).font(.subheadline)
            if !notice.note.isEmpty {
                Text(notice.note).font(.footnote).foregroundColor(.secondary)
            }
            if active && notice.seen {
                Label(lang.t("اطلعت عليه المدرسة", "The school has seen it"), systemImage: "checkmark.circle").font(.footnote).foregroundColor(Tone.green.ink)
            }
            if notice.can.cancel {
                Button(lang.t("إلغاء الإبلاغ", "Cancel the notice")) { toCancel = notice }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(store.sending)
            }
        }
        .card()
    }
}

/// The new-notice form: the days, the reason and an optional note («سبب آخر» has to say what it is).
struct AbsenceFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let child: Child

    @State private var from = Date()
    @State private var to = Date()
    @State private var kind = "sick"
    @State private var note = ""

    private let maxNote = 500
    private let minOtherNote = 3

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الابن", "Child")) { Text(child.name) }
                Section(lang.t("من يوم", "From day")) {
                    DatePicker(lang.t("التاريخ", "Date"), selection: $from, in: Date()..., displayedComponents: .date)
                }
                Section(header: Text(lang.t("إلى يوم", "Until day")), footer: Text(lang.t("أيام الدراسة من الأحد إلى الخميس. يمكن الإبلاغ حتى 30 يوم دراسة من اليوم.", "School days are Sunday to Thursday. You can tell the school up to 30 school days ahead."))) {
                    DatePicker(lang.t("التاريخ", "Date"), selection: $to, in: from..., displayedComponents: .date)
                }
                Section(lang.t("السبب", "Reason")) {
                    Picker(lang.t("السبب", "Reason"), selection: $kind) {
                        ForEach(AbsenceKinds.all, id: \.self) { value in Text(AbsenceKinds.label(value, lang)).tag(value) }
                    }
                }
                Section(header: Text(lang.t("ملاحظة", "Note")), footer: Text("\(note.trimmed.count) / \(maxNote)")) {
                    TextEditor(text: $note).frame(minHeight: 90)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("إبلاغ غياب", "Absence notice"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if store.sending {
                        ProgressView()
                    } else {
                        Button(lang.t("إرسال", "Send")) { send() }.disabled(!canSend)
                    }
                }
            }
            .onAppear { store.actionError = nil }
            .onChange(of: from) { value in if to < value { to = value } }
        }
    }

    private var canSend: Bool {
        let length = note.trimmed.count
        if length > maxNote || store.sending { return false }
        if kind == "other" && length < minOtherNote { return false }
        return DateText.day(to) >= DateText.day(from)
    }

    private func send() {
        Task {
            let sent = await store.tellAbsence(child: child, from: DateText.day(from), to: DateText.day(to), kind: kind, note: note.trimmed)
            if sent { dismiss() }
        }
    }
}
