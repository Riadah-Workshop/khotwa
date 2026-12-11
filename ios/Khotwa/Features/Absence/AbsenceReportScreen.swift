import SwiftUI
import UniformTypeIdentifiers

/// «التقرير»: the day's absent students (and the late ones when asked) in the layout of the Noor student file, as an Excel file to share.
/// A Noor student file can be chosen to fill the student-number column; it is read here and never sent anywhere.
struct AbsenceReportScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AbsenceStore
    @State private var choosing = false

    private var listed: Int { max(0, store.reportRows.count - 1) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let day = store.day {
                        Text(DateText.long(day.day, lang.language)).font(.subheadline).foregroundColor(.secondary)
                        HStack(spacing: 10) {
                            StatTile(value: String(day.counts.absent), label: lang.t("غائبون", "Absent"), tone: .red, icon: "xmark.circle.fill")
                            StatTile(value: String(day.counts.late), label: lang.t("متأخرون", "Late"), tone: .amber, icon: "clock.fill")
                        }
                        optionsCard
                        noorCard
                        previewCard
                        shareButton
                    } else if let message = store.loadError {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("التقرير", "Report"))
            .navigationBarTitleDisplayMode(.inline)
            .refreshable { await store.load() }
            .task(id: store.reportKey) { store.rebuildReport() }
            .fileImporter(isPresented: $choosing, allowedContentTypes: noorTypes, allowsMultipleSelection: false) { result in
                Task { await store.loadNoorFile(result) }
            }
        }
    }

    private var noorTypes: [UTType] {
        var types: [UTType] = [.commaSeparatedText]
        if let xlsx = UTType(filenameExtension: "xlsx") { types.append(xlsx) }
        if let xls = UTType(filenameExtension: "xls") { types.append(xls) }
        return types
    }

    private var optionsCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(lang.t("قائمة الغياب بصيغة نور", "The absence list in the Noor layout")).font(.headline)
            Text(lang.t("ملف Excel بأعمدة ملف نور: رقم الطالب، الاسم، رقم الصف، الفصل، ثم الحالة والتاريخ، مرتبًا بالصف والفصل.", "An Excel file with the columns of the Noor student file: student number, name, grade number, class, then status and date, sorted by grade and class."))
                .font(.footnote).foregroundColor(.secondary)
            Toggle(lang.t("أضف أيضًا من حضر متأخرًا للفصول", "Also list those who arrived late to classes"), isOn: $store.includeLate)
        }
        .card()
    }

    private var noorCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("أرقام الطلاب (اختياري)", "Student numbers (optional)")).font(.headline)
            Text(lang.t("لا يحتفظ النظام برقم الطالب. اختر ملف طلاب نور (xlsx) ليُكمل العمود من الملف. يُقرأ على جهازك فقط ولا يُرفع.", "The system keeps no student numbers. Choose the Noor student file (xlsx) to fill the column from it. It is read on your device only and never uploaded."))
                .font(.footnote).foregroundColor(.secondary)
            if let numbers = store.noor {
                Label(summary(numbers), systemImage: "checkmark.seal.fill").font(.subheadline).foregroundColor(Tone.green.ink)
                if numbers.ambiguous > 0 {
                    Text(lang.t("بعض الأسماء تكررت في الفصل نفسه فتُركت أرقامها فارغة.", "Some names repeat in the same class, so their numbers are left empty.")).font(.footnote).foregroundColor(.secondary)
                }
                Button(lang.t("إزالة الملف", "Remove the file")) { store.clearNoorFile() }.buttonStyle(SoftButtonStyle(tone: .slate))
            } else {
                Button { choosing = true } label: { Label(lang.t("اختيار ملف نور", "Choose the Noor file"), systemImage: "doc.badge.plus") }
                    .buttonStyle(SoftButtonStyle(tone: .blue))
            }
            if let problem = store.noorProblem {
                Label(problem, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.red.ink)
            }
        }
        .card()
    }

    private func summary(_ numbers: NoorReport.Numbers) -> String {
        let students: String = String(numbers.rows) + lang.t(" طالبًا في ", " students in ") + store.noorFileName
        let found: String = lang.t(" • وُجد رقم ", " • a number for ") + String(store.matchedNumbers) + lang.t(" من ", " of ") + String(listed)
        return students + found
    }

    private var previewCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("في الملف", "In the file"), detail: String(listed))
            if listed == 0 {
                Text(lang.t("لا يوجد غائبون بعد.", "Nobody is marked absent yet.")).font(.subheadline).foregroundColor(.secondary)
            }
            ForEach(Array(store.reportRows.dropFirst().enumerated()), id: \.offset) { _, row in
                previewLine(row)
            }
        }
        .card()
    }

    private func previewLine(_ row: [String]) -> some View {
        let name: String = row.count > 1 ? row[1] : ""
        let place: String = row.count > 5 ? row[4] + " • " + row[5] : ""
        let late: Bool = row.count > 6 && row[6] == NoorReport.lateText
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.subheadline.weight(.semibold))
                Text(place).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
            Pill(text: late ? lang.t("متأخر", "Late") : lang.t("غائب", "Absent"), tone: late ? .amber : .red)
        }
    }

    private var shareTitle: String {
        let word: String = lang.t("مشاركة ملف Excel", "Share the Excel file")
        return word + " (" + String(listed) + ")"
    }

    @ViewBuilder private var shareButton: some View {
        if let file = store.reportFile {
            ShareLink(item: file) {
                Label(shareTitle, systemImage: "square.and.arrow.up")
            }
            .buttonStyle(PrimaryButtonStyle())
        } else {
            Button {} label: { Label(lang.t("مشاركة ملف Excel", "Share the Excel file"), systemImage: "square.and.arrow.up") }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(true)
        }
    }
}
