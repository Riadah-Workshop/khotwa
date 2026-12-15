import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// «ملف الشواهد»: reports, pictures and documents gathered by field and day, linked to a student or a case when that helps.
struct EvidenceScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: WorkStore
    @ObservedObject var staff: StaffStore
    @State private var archived = false
    @State private var domain = ""
    @State private var from = ""
    @State private var to = ""
    @State private var query = ""
    @State private var adding = false
    @State private var viewing: ReceiptDoc?
    @State private var notice: String?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var rows: [StaffEvidence] {
        WorkRules.filter(store.evidence, archived: archived, domain: domain, from: from, to: to, query: query, studentName: { store.studentName($0, staff: staff) })
    }

    var body: some View {
        Group {
            if let message = store.loadError, store.data == nil {
                ScrollView { LoadFailure(message: message) { Task { await store.load() } }.padding(18) }
            } else if store.data == nil {
                VStack { ProgressView().padding(.top, 60); Spacer() }.frame(maxWidth: .infinity)
            } else {
                list
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("ملف الشواهد", "Evidence file"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if store.data != nil {
                    Button { adding = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel(lang.t("إضافة شاهد", "Add evidence"))
                }
            }
        }
        .task {
            if staff.data == nil { await staff.load() }
            await store.load()
        }
        .sheet(isPresented: $adding) {
            EvidenceSheet(store: store, staff: staff) { count in
                notice = count > 1 ? lang.t("تم حفظ \(count) شواهد.", "\(count) pieces of evidence were saved.") : lang.t("تم حفظ الشاهد.", "The evidence was saved.")
            }
        }
        .sheet(item: $viewing) { doc in ReceiptViewer(doc: doc, title: lang.t("مرفق الشاهد", "Evidence attachment")) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private var list: some View {
        List {
            Section {
                Picker(lang.t("العرض", "Show"), selection: $archived) {
                    Text(lang.t("الشواهد الحالية", "Current")).tag(false)
                    Text(lang.t("المؤرشفة", "Archived")).tag(true)
                }
                .pickerStyle(.segmented)
                Picker(lang.t("المجال", "Field"), selection: $domain) {
                    Text(lang.t("كل المجالات", "All fields")).tag("")
                    ForEach(WorkRules.domains, id: \.self) { Text(WorkRules.domainName($0, lang)).tag($0) }
                }
                DayFilter(title: lang.t("من تاريخ", "From"), day: $from)
                DayFilter(title: lang.t("إلى تاريخ", "To"), day: $to)
            }
            if let text = notice {
                Section { Label(text, systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink) }
            }
            if rows.isEmpty {
                EmptyState(icon: "tray", title: lang.t("لا توجد شواهد تطابق الاختيار", "No evidence matches"), message: archived ? "" : lang.t("أضف أول شاهد من زر الإضافة.", "Add the first one with the add button."))
                    .listRowBackground(Color.clear)
            }
            ForEach(rows) { row in card(row) }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("العنوان أو الوصف أو الطالب", "Title, description or student"))
        .refreshable { await store.load() }
    }

    private func card(_ row: StaffEvidence) -> some View {
        let name = store.studentName(row.studentId, staff: staff)
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(row.title).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: WorkRules.domainName(row.domain, lang), tone: .teal)
            }
            Text(DateText.medium(row.evidenceDate, lang.language)).font(.caption).foregroundColor(.secondary)
            if !name.isEmpty { Label(name, systemImage: "person.fill").font(.caption).foregroundColor(.secondary) }
            if let id = row.caseId, !id.isEmpty, let linked = staff.savedCase(id) {
                Label(CaseKinds.typeName(linked.type, lang), systemImage: "folder.fill").font(.caption).foregroundColor(.secondary)
            }
            if let notes = row.notes, !notes.isEmpty { Text(notes).font(.footnote).foregroundColor(.secondary) }
            HStack(spacing: 10) {
                if let text = row.url, !text.isEmpty, WorkRules.validLink(text), let link = URL(string: text) {
                    Link(destination: link) { Label(lang.t("الرابط", "Link"), systemImage: "link") }
                        .font(.footnote)
                }
                if row.hasFile {
                    Button {
                        Task { viewing = await store.file(of: row) }
                    } label: {
                        Label(row.fileName ?? lang.t("المرفق", "Attachment"), systemImage: "paperclip").lineLimit(1)
                    }
                    .buttonStyle(SoftButtonStyle(tone: .blue))
                }
                Spacer()
                Button(row.isArchived ? lang.t("استعادة", "Restore") : lang.t("أرشفة", "Archive")) {
                    Task { _ = await store.archive(row, archived: !row.isArchived) }
                }
                .buttonStyle(SoftButtonStyle(tone: .slate))
                .disabled(store.saving)
            }
        }
        .padding(.vertical, 4)
    }
}

/// An optional day: «not set», or a date to change or clear.
private struct DayFilter: View {
    @EnvironmentObject private var lang: LanguageStore
    let title: String
    @Binding var day: String

    var body: some View {
        if day.isEmpty {
            Button { day = DateText.today() } label: {
                HStack { Text(title); Spacer(); Text(lang.t("غير محدد", "Not set")).foregroundColor(.secondary) }
            }
            .foregroundColor(.primary)
        } else {
            HStack {
                DatePicker(title, selection: Binding(get: { DateText.date(fromDay: day) ?? Date() }, set: { day = DateText.day($0) }), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                Button { day = "" } label: { Image(systemName: "xmark.circle.fill").foregroundColor(.secondary) }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(lang.t("مسح التاريخ", "Clear the date"))
            }
        }
    }
}

/// A new piece of evidence, with up to twenty pictures or PDFs: each file becomes its own record.
private struct EvidenceSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: WorkStore
    @ObservedObject var staff: StaffStore
    let onSaved: (Int) -> Void

    @State private var title = ""
    @State private var domain = "reports"
    @State private var day = DateText.today()
    @State private var studentId = ""
    @State private var caseId = ""
    @State private var notes = ""
    @State private var link = ""
    @State private var files: [EvidenceFile] = []
    @State private var picked: [PhotosPickerItem] = []
    @State private var importing = false
    @State private var fileProblem: String?
    @State private var left: String?
    /// The id of the record made when no file is attached; kept, so saving again after a lost answer never makes a second one.
    @State private var recordId = UUID().uuidString.lowercased()

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var arabic: Bool { lang.language == .ar }

    private var problem: String? {
        WorkRules.evidenceProblem(title: title, day: day, notes: notes, link: link, arabic: arabic)
            ?? WorkRules.filesProblem(sizes: files.map { $0.data.count }, arabic: arabic)
    }

    private var cases: [StaffCase] {
        (staff.casesByStudent[studentId] ?? []).filter { !$0.isDeleted }
    }

    private var base: EvidenceSave {
        EvidenceSave(id: recordId, studentId: studentId.isEmpty ? nil : studentId, caseId: studentId.isEmpty || caseId.isEmpty ? nil : caseId,
                     title: title.trimmed, domain: domain, evidenceDate: day, notes: notes.trimmed, url: link.trimmed)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("عنوان الشاهد", "Evidence title"), text: $title)
                    Picker(lang.t("المجال", "Field"), selection: $domain) {
                        ForEach(WorkRules.domains, id: \.self) { Text(WorkRules.domainName($0, lang)).tag($0) }
                    }
                    DatePicker(lang.t("تاريخ الشاهد", "Date"), selection: Binding(get: { DateText.date(fromDay: day) ?? Date() }, set: { day = DateText.day($0) }), displayedComponents: .date)
                        .environment(\.calendar, DateText.calendar)
                        .environment(\.timeZone, DateText.riyadh)
                }
                Section(lang.t("الطالب (اختياري)", "Student (optional)")) {
                    NavigationLink {
                        StudentPicker(store: staff, selection: $studentId)
                    } label: {
                        Text(studentId.isEmpty ? lang.t("شاهد عام", "General evidence") : (staff.student(studentId)?.name ?? studentId))
                            .foregroundColor(studentId.isEmpty ? .secondary : .primary)
                    }
                    if !studentId.isEmpty {
                        Button(lang.t("إزالة الطالب", "Remove the student"), role: .destructive) {
                            studentId = ""
                            caseId = ""
                        }
                        if !cases.isEmpty {
                            Picker(lang.t("الحالة المرتبطة", "Linked case"), selection: $caseId) {
                                Text(lang.t("دون حالة", "No case")).tag("")
                                ForEach(cases) { item in
                                    Text(CaseKinds.typeName(item.type, lang) + " — " + String((item.occurredAt ?? "").prefix(10))).tag(item.id)
                                }
                            }
                        }
                    }
                }
                Section(lang.t("وصف الشاهد", "Description")) {
                    TextEditor(text: Binding(get: { notes }, set: { notes = String($0.prefix(WorkRules.notesMax)) })).frame(minHeight: 80)
                    TextField(lang.t("رابط داعم (اختياري)", "Supporting link (optional)"), text: $link)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .environment(\.layoutDirection, .leftToRight)
                }
                Section {
                    PhotosPicker(selection: $picked, maxSelectionCount: WorkRules.maxFiles, matching: .images) {
                        Label(lang.t("اختيار صور", "Choose pictures"), systemImage: "photo.on.rectangle")
                    }
                    Button { importing = true } label: { Label(lang.t("اختيار ملفات PDF أو صور", "Choose PDF files or pictures"), systemImage: "doc.badge.plus") }
                    ForEach(files) { file in
                        HStack {
                            Image(systemName: file.mime == "application/pdf" ? "doc.richtext" : "photo")
                            Text(file.name).lineLimit(1)
                            Spacer()
                            Text(ByteCountFormatter.string(fromByteCount: Int64(file.data.count), countStyle: .file)).font(.caption).foregroundColor(.secondary)
                            Button { files.removeAll { $0.id == file.id } } label: { Image(systemName: "xmark.circle.fill").foregroundColor(.secondary) }
                                .buttonStyle(.borderless)
                                .accessibilityLabel(lang.t("إزالة الملف", "Remove the file"))
                        }
                    }
                } header: {
                    Text(lang.t("صور أو ملفات (اختياري)", "Pictures or files (optional)"))
                } footer: {
                    Text(lang.t("الحد الأقصى للمرفق 8 ميجابايت، وحتى 20 ملفًا معًا؛ يُحفظ كل ملف كشاهد مستقل. الملفات المدعومة PDF وصور.", "A file can be 8 MB at most, up to 20 at a time; each is saved as its own piece of evidence. PDF files and pictures."))
                }
                if let text = fileProblem ?? problem, !title.trimmed.isEmpty || fileProblem != nil {
                    Section { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                }
                if let text = left {
                    Section { Label(text, systemImage: "info.circle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                }
                if let text = store.progress {
                    Section { HStack { ProgressView(); Text(text).monospacedDigit() } }
                }
            }
            .onChange(of: studentId) { _ in
                if !cases.contains(where: { $0.id == caseId }) { caseId = "" }
            }
            .onChange(of: picked) { items in
                guard !items.isEmpty else { return }
                Task { await addPictures(items) }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .png, .jpeg, .webP], allowsMultipleSelection: true) { result in
                if case .success(let urls) = result { addDocuments(urls) }
            }
            .navigationTitle(lang.t("إضافة شاهد", "Add evidence"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) { Task { await save() } }
                        .disabled(problem != nil || store.saving)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.saving)
    }

    private func addPictures(_ items: [PhotosPickerItem]) async {
        fileProblem = nil
        var index = files.count
        for item in items {
            index += 1
            guard files.count < WorkRules.maxFiles else { break }
            if let data = try? await item.loadTransferable(type: Data.self), let file = EvidenceFiles.picture(data, name: "photo-\(index)") {
                files.append(file)
            } else {
                fileProblem = lang.t("تعذر قراءة إحدى الصور.", "One of the pictures could not be read.")
            }
        }
        picked = []
    }

    private func addDocuments(_ urls: [URL]) {
        fileProblem = nil
        for url in urls {
            guard files.count < WorkRules.maxFiles else { break }
            let opened = url.startAccessingSecurityScopedResource()
            defer { if opened { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else {
                fileProblem = lang.t("تعذر قراءة الملف.", "The file could not be read.")
                continue
            }
            let made = data.starts(with: Data("%PDF-".utf8)) ? EvidenceFiles.document(data, name: url.lastPathComponent) : EvidenceFiles.picture(data, name: url.lastPathComponent)
            if let file = made {
                files.append(file)
            } else {
                fileProblem = lang.t("تعذر استخدام «\(url.lastPathComponent)»: الحد الأقصى 8 ميجابايت وPDF أو صورة فقط.", "\"\(url.lastPathComponent)\" cannot be used: 8 MB at most, a PDF or a picture.")
            }
        }
    }

    private func save() async {
        left = nil
        if files.isEmpty {
            if await store.saveWithoutFile(base) {
                onSaved(1)
                dismiss()
            }
            return
        }
        let total = files.count
        let remaining = await store.saveWithFiles(base, files: files)
        files = remaining
        if remaining.isEmpty {
            onSaved(total)
            dismiss()
        } else {
            left = lang.t("حُفظت الملفات الناجحة. بقيت \(remaining.count) لم يكتمل رفعها؛ اضغط حفظ لإعادة محاولتها فقط.", "The files that worked are saved. \(remaining.count) did not finish; tap Save to try only those again.")
        }
    }
}
