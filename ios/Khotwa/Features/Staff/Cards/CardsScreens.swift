import SwiftUI

/// «ملصقات ملفات الطلاب»: choose students, get one PDF with 16 stickers (name and school) to an A4 sheet, and share or print it from the phone.
struct FileCardsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CardsStore
    @ObservedObject var staff: StaffStore
    @State private var picked: [String] = []
    @State private var pdf: URL?
    @State private var viewing: ReceiptDoc?

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    /// The chosen students in the website's order, so a file is the same whatever order they were ticked in.
    private var ordered: [String] {
        let chosen = Set(picked)
        return FileCards.roster(staff.data?.students ?? []).filter { chosen.contains($0.id) }.map { $0.id }
    }

    var body: some View {
        List {
            Section {
                NavigationLink {
                    StudentMultiPicker(
                        staff: staff,
                        limit: FileCards.maxStudents,
                        selectLabel: lang.t("تحديد الطلاب المعروضين", "Select the displayed students"),
                        footer: lang.t("يمكن تحديد حتى 600 طالب في الملف الواحد، من فصول مختلفة.", "Up to 600 students in one file, from different classes."),
                        picked: $picked
                    )
                } label: {
                    HStack {
                        Label(lang.t("اختيار الطلاب", "Choose the students"), systemImage: "person.2.fill")
                        Spacer()
                        Text(String(picked.count)).foregroundColor(.secondary)
                    }
                }
            } footer: {
                Text(lang.t("ملصقات AS-LSE-1116: اسم الطالب واسم المدرسة فقط، 16 ملصقًا في كل ورقة A4 بمقاس 105 × 37 مم.", "AS-LSE-1116 stickers: the student's name and the school only, 16 to an A4 sheet, 105 × 37 mm."))
            }
            Section {
                if let url = pdf {
                    ShareLink(item: url) { Label(lang.t("طباعة / حفظ PDF", "Print / Save PDF"), systemImage: "printer.fill") }
                    Button { Task { await preview(url) } } label: { Label(lang.t("معاينة الملف", "Preview"), systemImage: "eye") }
                }
                if store.preparing {
                    HStack { ProgressView(); Text(store.progress ?? "").monospacedDigit() }
                } else {
                    Button(pdf == nil ? lang.t("تجهيز الملصقات", "Prepare the stickers") : lang.t("تحديث الملف", "Prepare again")) { Task { pdf = await store.fileCards(ids: ordered) } }
                        .buttonStyle(PrimaryButtonStyle(tone: .teal))
                        .disabled(picked.isEmpty)
                }
            } footer: {
                if !picked.isEmpty {
                    Text(lang.t("\(picked.count) ملصقًا • \(FileCards.sheets(picked.count)) ورقة A4. اطبع بالحجم الفعلي 100٪ دون «ملاءمة للصفحة»، وجرّب ورقة عادية أولًا.", "\(picked.count) stickers • \(FileCards.sheets(picked.count)) A4 sheets. Print at actual size (100%), not «fit to page», and try plain paper first."))
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(lang.t("ملصقات ملفات الطلاب", "Student file stickers"))
        .navigationBarTitleDisplayMode(.inline)
        .task { if staff.data == nil { await staff.load() } }
        .onChange(of: picked) { _ in pdf = nil }
        .sheet(item: $viewing) { doc in ReceiptViewer(doc: doc, title: lang.t("ملصقات ملفات الطلاب", "Student file stickers")) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func preview(_ url: URL) async {
        guard let data = try? Data(contentsOf: url) else { return }
        viewing = ReceiptDoc(id: url.lastPathComponent, data: data, type: "application/pdf")
    }
}

/// «بطاقات باركود الطلاب»: the attendance card of each student, made on the phone, 8 to an A4 sheet.
struct BarcodeCardsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    @State private var picked: [String] = []
    @State private var pdf: URL?
    @State private var viewing: ReceiptDoc?
    @State private var preparing = false
    @State private var failed = false

    private var students: [StaffStudent] { staff.data?.students ?? [] }
    private var clash: Bool { BarcodeCards.hasClash(students) }

    private var ordered: [StaffStudent] {
        let chosen = Set(picked)
        return FileCards.roster(students).filter { chosen.contains($0.id) }
    }

    var body: some View {
        List {
            Section {
                NavigationLink {
                    StudentMultiPicker(
                        staff: staff,
                        limit: BarcodeCards.maxStudents,
                        selectLabel: lang.t("تحديد الطلاب المعروضين", "Select the displayed students"),
                        footer: lang.t("اختر صفًا وفصلًا ثم حدّد المعروضين، أو اختر طلابًا بأسمائهم.", "Choose a grade and class then select the displayed ones, or pick students by name."),
                        picked: $picked
                    )
                } label: {
                    HStack {
                        Label(lang.t("اختيار الطلاب", "Choose the students"), systemImage: "person.2.fill")
                        Spacer()
                        Text(String(picked.count)).foregroundColor(.secondary)
                    }
                }
            } footer: {
                Text(lang.t("تتضمن البطاقة اسم الطالب وصفه ورمز الحضور فقط.", "The card has the student's name, class and attendance code only."))
            }
            if clash {
                Section {
                    Label(lang.t("يوجد تعارض في الرموز. لن تُجهَّز البطاقات حتى تُعالج البطاقات المتعارضة.", "Two students share a code. No cards are made until that is settled."), systemImage: "exclamationmark.triangle.fill")
                        .foregroundColor(Tone.red.ink)
                }
            }
            Section {
                if let url = pdf {
                    ShareLink(item: url) { Label(lang.t("طباعة / حفظ PDF", "Print / Save PDF"), systemImage: "printer.fill") }
                    Button { preview(url) } label: { Label(lang.t("معاينة الملف", "Preview"), systemImage: "eye") }
                }
                if preparing {
                    HStack { Spacer(); ProgressView(); Spacer() }
                } else {
                    Button(pdf == nil ? lang.t("تجهيز البطاقات", "Prepare the cards") : lang.t("تحديث الملف", "Prepare again")) { prepare() }
                        .buttonStyle(PrimaryButtonStyle(tone: .teal))
                        .disabled(picked.isEmpty || clash)
                }
                if failed {
                    Label(lang.t("تعذر تجهيز الملف.", "The file could not be made."), systemImage: "xmark.octagon.fill").foregroundColor(Tone.red.ink)
                }
            } footer: {
                if !picked.isEmpty {
                    Text(lang.t("\(picked.count) بطاقة. اطبع بالحجم الفعلي دون ضغط الصورة، ثم اختبر قراءة بطاقة قبل طباعة المجموعة كاملة.", "\(picked.count) cards. Print at actual size without shrinking, and test that a card reads before printing them all."))
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(lang.t("بطاقات باركود الطلاب", "Student barcode cards"))
        .navigationBarTitleDisplayMode(.inline)
        .task { if staff.data == nil { await staff.load() } }
        .onChange(of: picked) { _ in
            pdf = nil
            failed = false
        }
        .sheet(item: $viewing) { doc in ReceiptViewer(doc: doc, title: lang.t("بطاقات باركود الطلاب", "Student barcode cards")) }
    }

    private func prepare() {
        preparing = true
        failed = false
        let chosen = ordered
        let school = staff.schoolName
        Task {
            await Task.yield()
            pdf = BarcodeCards.pdf(chosen, school: school, lang)
            failed = pdf == nil
            preparing = false
        }
    }

    private func preview(_ url: URL) {
        guard let data = try? Data(contentsOf: url) else { return }
        viewing = ReceiptDoc(id: url.lastPathComponent, data: data, type: "application/pdf")
    }
}
