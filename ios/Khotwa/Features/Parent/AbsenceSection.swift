import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// «تقديم عذر غياب»: the parent sends the school an absence excuse the way Madrasati takes it. She picks the child, the kind of absence, the first and
/// last day, may attach one report (a PDF or JPG up to 2 MB) and may write the reason; saving puts the request «under review» until Student Affairs has
/// read it. A past absence can be excused until the fifth school day after it, a future one can be announced. The request can be taken back before it
/// ends. The server decides what is allowed (app/api/parent/absence); the form only says what is wrong early.
struct AbsenceSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let child: Child
    let children: [Child]
    @State private var showForm = false
    @State private var toCancel: AbsenceNotice?

    private var rows: [AbsenceNotice] { store.absence?.notices ?? [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                showForm = true
            } label: {
                Label(lang.t("تقديم عذر غياب", "Submit an absence excuse"), systemImage: "calendar.badge.plus")
            }
            .buttonStyle(PrimaryButtonStyle(tone: .amber))
            Text(lang.t("اختر الابن ونوع الغياب والتاريخ، وأرفق التقرير إن وجد، ثم احفظ ليصل الطلب إلى المدرسة قيد المراجعة.", "Choose the child, the kind of absence and the dates, attach the report if there is one, then save. The request reaches the school under review."))
                .font(.footnote)
                .foregroundColor(.secondary)
            if store.absence == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else if rows.isEmpty {
                EmptyState(icon: "calendar.badge.clock", title: lang.t("لم تقدّم أي طلب عذر غياب", "No absence excuses yet"), message: lang.t("ستظهر هنا طلباتك وحالة كل منها.", "Your requests and where each stands appear here."))
            } else {
                ForEach(rows) { notice in row(notice) }
            }
        }
        .sheet(isPresented: $showForm) { AbsenceFormView(store: store, children: children, selected: child) }
        .confirmationDialog(lang.t("إلغاء طلب العذر؟", "Cancel this request?"), isPresented: Binding(get: { toCancel != nil }, set: { if !$0 { toCancel = nil } }), titleVisibility: .visible) {
            Button(lang.t("إلغاء الطلب", "Cancel the request"), role: .destructive) {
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

    private func reviewPill(_ notice: AbsenceNotice) -> Pill {
        switch notice.reviewState {
        case "reviewed": return Pill(text: lang.t("تمت المراجعة", "Reviewed"), tone: .green)
        case "cancelled": return Pill(text: lang.t("ملغى", "Cancelled"), tone: .slate)
        default: return Pill(text: lang.t("قيد المراجعة", "Under review"), tone: .amber)
        }
    }

    private func row(_ notice: AbsenceNotice) -> some View {
        let days: String = notice.from == notice.to
            ? DateText.long(notice.from, lang.language)
            : DateText.medium(notice.from, lang.language) + " → " + DateText.medium(notice.to, lang.language)
        let hijri: String = notice.from == notice.to
            ? HijriText.day(notice.from)
            : HijriText.day(notice.from) + " → " + HijriText.day(notice.to)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Label(days, systemImage: "calendar").font(.subheadline.weight(.semibold))
                Spacer()
                reviewPill(notice)
            }
            if !hijri.isEmpty {
                Text(hijri + " " + lang.t("هـ", "AH")).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
            }
            Text(notice.studentName).font(.footnote.weight(.semibold))
            Text(AbsenceKinds.label(notice.kind, lang)).font(.subheadline)
            if !notice.note.isEmpty {
                Text(notice.note).font(.footnote).foregroundColor(.secondary)
            }
            if let file = notice.file {
                Label(file.name, systemImage: "paperclip").font(.footnote).foregroundColor(.secondary).lineLimit(1)
            }
            if notice.can.cancel {
                Button(lang.t("إلغاء الطلب", "Cancel the request")) { toCancel = notice }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(store.sending)
            }
        }
        .card()
    }
}

/// The form, in the order of the picture's steps: the child, the kind of absence, the first and last day (with the Hijri date under each), the
/// report, the reason. «حفظ» sends it as one request.
struct AbsenceFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let children: [Child]

    @State private var childKey: String
    @State private var kind = "sick"
    @State private var from = Date()
    @State private var to = Date()
    @State private var note = ""
    @State private var file: FormFile?
    @State private var preview: UIImage?
    @State private var fileProblem: String?
    @State private var picked: PhotosPickerItem?
    @State private var importing = false

    private let maxNote = 500

    init(store: FamilyStore, children: [Child], selected: Child) {
        self.store = store
        self.children = children
        _childKey = State(initialValue: selected.listID)
    }

    /// The earliest day that can still be excused, and the last day a request may reach; today when the server has not said yet.
    private var firstDate: Date {
        DateText.date(fromDay: store.absence?.earliestDay ?? "") ?? Date()
    }

    private var lastDate: Date {
        let last = DateText.date(fromDay: store.absence?.lastDay ?? "") ?? Date.distantFuture
        return max(last, firstDate)
    }

    private var chosenChild: Child? { children.first(where: { $0.listID == childKey }) }

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("اسم الطالب", "Student name")) {
                    Picker(lang.t("الطالب", "Student"), selection: $childKey) {
                        ForEach(children, id: \.listID) { entry in Text(entry.name).tag(entry.listID) }
                    }
                    .disabled(children.count < 2)
                }
                Section(lang.t("نوع الغياب", "Absence type")) {
                    Picker(lang.t("النوع", "Type"), selection: $kind) {
                        ForEach(AbsenceKinds.all, id: \.self) { value in Text(AbsenceKinds.label(value, lang)).tag(value) }
                    }
                }
                Section(header: Text(lang.t("تاريخ البداية", "Start date")), footer: hijriLine(from)) {
                    DatePicker(lang.t("التاريخ", "Date"), selection: $from, in: firstDate...lastDate, displayedComponents: .date)
                }
                Section(header: Text(lang.t("تاريخ النهاية", "End date")), footer: hijriLine(to)) {
                    DatePicker(lang.t("التاريخ", "Date"), selection: $to, in: from...max(lastDate, from), displayedComponents: .date)
                }
                reportSection
                Section(header: Text(lang.t("سبب الغياب (اختياري)", "Reason for the absence (optional)")), footer: Text("\(note.trimmed.count) / \(maxNote)")) {
                    TextEditor(text: $note).frame(minHeight: 90)
                }
                Section {
                    Text(lang.t("الغياب السابق خلال 5 أيام دراسية من يوم الغياب، والغياب المستقبلي متاح. أيام الدراسة من الأحد إلى الخميس.", "A past absence can be excused within 5 school days of the day of absence; a future absence can be announced. School days are Sunday to Thursday."))
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("تقديم عذر غياب", "Absence excuse"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if store.sending {
                        ProgressView()
                    } else {
                        Button(lang.t("حفظ", "Save")) { send() }.disabled(!canSend)
                    }
                }
            }
            .onAppear { store.actionError = nil }
            .onChange(of: from) { value in if to < value { to = value } }
            .onChange(of: picked) { item in
                guard let item = item else { return }
                Task { await load(item) }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .jpeg]) { result in
                if case .success(let url) = result { loadFile(url) }
            }
        }
    }

    private func hijriLine(_ date: Date) -> some View {
        Text(HijriText.day(date) + " " + lang.t("هـ", "AH")).environment(\.layoutDirection, .leftToRight)
    }

    private var reportSection: some View {
        Section(header: Text(lang.t("إرفاق التقرير", "Attach the report")), footer: Text(lang.t("ملف PDF أو JPG واحد، حتى 2 ميجابايت.", "One PDF or JPG file, up to 2 MB."))) {
            if let file = file {
                HStack(spacing: 10) {
                    if let preview = preview {
                        Image(uiImage: preview).resizable().scaledToFill().frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                    Label(file.filename, systemImage: "paperclip").lineLimit(1)
                    Spacer()
                    Button {
                        clearFile()
                    } label: {
                        Image(systemName: "xmark.circle.fill").foregroundColor(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(lang.t("إزالة المرفق", "Remove the attachment"))
                }
            } else {
                PhotosPicker(selection: $picked, matching: .images) {
                    Label(lang.t("إرفاق صورة", "Attach a photo"), systemImage: "photo")
                }
                Button {
                    importing = true
                } label: {
                    Label(lang.t("إرفاق ملف", "Attach a file"), systemImage: "paperclip")
                }
            }
            if let problem = fileProblem {
                Text(problem).font(.footnote).foregroundColor(Tone.red.ink)
            }
        }
    }

    private var canSend: Bool {
        if note.trimmed.count > maxNote || store.sending || chosenChild == nil { return false }
        return DateText.day(to) >= DateText.day(from)
    }

    private func send() {
        guard let target = chosenChild else { return }
        Task {
            let sent = await store.tellAbsence(child: target, from: DateText.day(from), to: DateText.day(to), kind: kind, note: note.trimmed, file: file)
            if sent { dismiss() }
        }
    }

    private func clearFile() {
        file = nil
        preview = nil
        picked = nil
        fileProblem = nil
    }

    private func tooBig() -> String {
        lang.t("تعذر استخدام الملف. اختر ملف PDF أو JPG لا يتجاوز 2 ميجابايت.", "The file could not be used. Choose a PDF or JPG up to 2 MB.")
    }

    private func load(_ item: PhotosPickerItem) async {
        fileProblem = nil
        guard let data = try? await item.loadTransferable(type: Data.self), let prepared = AbsenceFiles.picture(data, name: "report") else {
            clearFile()
            fileProblem = tooBig()
            return
        }
        file = prepared
        preview = UIImage(data: prepared.data)
    }

    private func loadFile(_ url: URL) {
        fileProblem = nil
        let opened = url.startAccessingSecurityScopedResource()
        defer { if opened { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url), let prepared = AbsenceFiles.file(data, name: url.lastPathComponent) else {
            clearFile()
            fileProblem = tooBig()
            return
        }
        file = prepared
        picked = nil
        preview = prepared.mime == "image/jpeg" ? UIImage(data: prepared.data) : nil
    }
}
