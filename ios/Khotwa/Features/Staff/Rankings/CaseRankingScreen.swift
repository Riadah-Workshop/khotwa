import SwiftUI

/// «ترتيب الطلاب حسب نوع الحالة»: a list for each kind of case, the students with the most cases of the kind first, with the grade, class, name,
/// period and "at least N cases" filters. Computed on the phone from the cases the app already holds, by the website's rules.
struct CaseRankingScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore

    @State private var type = CaseRankings.all[0].type
    @State private var grade = ""
    @State private var classroom = ""
    @State private var query = ""
    @State private var limited = false
    @State private var from = Date()
    @State private var to = Date()
    @State private var threshold = 1

    private var grades: [String] {
        Array(Set(staff.activeStudents.map { $0.grade })).sorted { BatchCases.arabicOrder($0, $1) == .orderedAscending }
    }

    private var classes: [String] {
        Array(Set(staff.activeStudents.filter { grade.isEmpty || $0.grade == grade }.map { $0.classroom })).sorted { BatchCases.arabicOrder($0, $1) == .orderedAscending }
    }

    private var fromDay: String { limited ? min(DateText.day(from), DateText.day(to)) : "" }
    private var toDay: String { limited ? max(DateText.day(from), DateText.day(to)) : "" }

    private func list(_ kind: String) -> [RankedStudent] {
        CaseRankings.students(staff.data?.students ?? [], cases: staff.allCases, type: kind, grade: grade, classroom: classroom, query: query, from: fromDay, to: toDay, threshold: threshold)
    }

    var body: some View {
        let lists = Dictionary(uniqueKeysWithValues: CaseRankings.all.map { ($0.type, list($0.type)) })
        let rows = lists[type] ?? []
        let chosen = CaseRankings.all.first { $0.type == type } ?? CaseRankings.all[0]
        let total = rows.reduce(0) { $0 + $1.count }
        VStack(spacing: 0) {
            ChipBar(items: CaseRankings.all.map { ChipItem(id: $0.type, label: CaseRankings.name($0, lang) + " (\(lists[$0.type]?.count ?? 0))") }, selection: $type)
            List {
                Section {
                    Picker(lang.t("الصف", "Grade"), selection: $grade) {
                        Text(lang.t("جميع الصفوف", "All grades")).tag("")
                        ForEach(grades, id: \.self) { Text($0).tag($0) }
                    }
                    Picker(lang.t("الفصل", "Class"), selection: $classroom) {
                        Text(lang.t("جميع الفصول", "All classes")).tag("")
                        ForEach(classes, id: \.self) { Text($0).tag($0) }
                    }
                    TextField(lang.t("بحث باسم الطالب", "Search by name"), text: $query)
                    Stepper(value: $threshold, in: 1...50) {
                        Text(lang.t("الحد الأدنى من النوع نفسه: ", "At least this many of the kind: ") + String(threshold))
                    }
                    Toggle(lang.t("تحديد فترة", "Limit to a period"), isOn: $limited)
                    if limited {
                        DatePicker(lang.t("من", "From"), selection: $from, in: ...Date(), displayedComponents: .date)
                            .environment(\.calendar, DateText.calendar).environment(\.timeZone, DateText.riyadh)
                        DatePicker(lang.t("إلى", "To"), selection: $to, in: ...Date(), displayedComponents: .date)
                            .environment(\.calendar, DateText.calendar).environment(\.timeZone, DateText.riyadh)
                    }
                }
                .onChange(of: grade) { _ in classroom = "" }
                Section {
                    HStack(spacing: 10) {
                        StatTile(value: String(rows.count), label: lang.t("الطلاب في القائمة", "Students listed"), tone: .blue, icon: "person.2.fill")
                        StatTile(value: String(total), label: lang.t("عدد الحالات", "Cases of the kind"), tone: .teal, icon: "doc.text.fill")
                        StatTile(value: String(rows.first?.count ?? 0), label: lang.t("أعلى عدد", "Highest"), tone: .amber, icon: "arrow.up.right")
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
                Section(header: Text(CaseRankings.name(chosen, lang))) {
                    if rows.isEmpty {
                        EmptyState(icon: "list.number", title: lang.t("لا طلاب في هذه القائمة", "No students in this list"), message: lang.t("غيّر النوع أو الفترة أو الحد الأدنى.", "Change the kind, the period or the minimum."))
                            .listRowBackground(Color.clear)
                    }
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                        NavigationLink(value: row.student.id) {
                            HStack(spacing: 12) {
                                Text(String(index + 1)).font(.subheadline.weight(.bold)).foregroundColor(.secondary).frame(minWidth: 26)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(row.student.name).font(.subheadline.weight(.semibold))
                                    Text(classLabel(row.student.grade, row.student.classroom) + " • " + lang.t("آخر حالة ", "Last ") + DateText.medium(DateText.riyadhDay(fromISO: row.lastCase), lang.language))
                                        .font(.caption).foregroundColor(.secondary)
                                }
                                Spacer()
                                Pill(text: String(row.count), tone: row.count >= 4 ? .red : (row.count >= 2 ? .amber : .slate))
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("ترتيب الطلاب حسب الحالة", "Students by kind of case"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                if let url = writeCSV(rows) {
                    ShareLink(item: url) { Image(systemName: "square.and.arrow.up") }
                }
            }
        }
        .task { if staff.data == nil { await staff.load() } }
    }

    private func writeCSV(_ rows: [RankedStudent]) -> URL? {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("khotwa-" + type + "-" + DateText.today() + ".csv")
        do {
            try CaseRankings.csv(rows, type: type, from: fromDay, to: toDay).write(to: url, atomically: true, encoding: .utf8)
            return url
        } catch {
            return nil
        }
    }
}
