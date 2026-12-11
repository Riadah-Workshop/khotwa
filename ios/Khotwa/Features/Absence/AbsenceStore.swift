import Foundation

@MainActor
final class AbsenceStore: RemoteStore {
    @Published var day: RollDay?
    /// The student whose mark is being saved (the row shows a spinner and its buttons wait).
    @Published var savingID: String?
    @Published var settling = false

    // The Noor absence list: what to include, the optional Noor student file, and the Excel file built from them.
    @Published var includeLate = false
    @Published var noor: NoorReport.Numbers?
    @Published var noorFileName = ""
    @Published var noorProblem: String?
    @Published var reportFile: URL?
    @Published var reportRows: [[String]] = []

    var classes: [RollClass] { day?.classes ?? [] }
    var isOpen: Bool { day?.window.open ?? false }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(RollDay.self, "/api/absence-officer") }) { day = value }
    }

    /// A quiet reload: skipped while a mark is being saved, and a failure keeps what is on screen.
    func refresh() async {
        guard savingID == nil, !settling, !loading, day != nil else { return }
        if let value = await run(asAction: false, { try await api.get(RollDay.self, "/api/absence-officer") }) { day = value }
        loadError = nil
    }

    func rollClass(id: String) -> RollClass? {
        classes.first(where: { $0.id == id })
    }

    /// Marks one student. The server answers with the whole class as it is saved, and that answer replaces ours.
    func mark(_ student: RollStudent, as status: String, in rollClass: RollClass) async {
        guard savingID == nil, student.status != status else { return }
        savingID = student.id
        defer { savingID = nil }
        let body = RollSet(studentId: student.id, status: status)
        if let answer = await run(asAction: true, { try await api.post(RollWrite.self, "/api/absence-officer", body: body) }) {
            apply(answer, to: rollClass)
        }
    }

    /// Closes the class: every student not marked yet becomes present.
    func settle(_ rollClass: RollClass) async {
        guard !settling else { return }
        settling = true
        defer { settling = false }
        let body = RollSettle(grade: rollClass.grade, classroom: rollClass.classroom)
        if let answer = await run(asAction: true, { try await api.post(RollWrite.self, "/api/absence-officer", body: body) }) {
            apply(answer, to: rollClass)
        }
    }

    func apply(_ answer: RollWrite, to rollClass: RollClass) {
        guard let current = day else { return }
        let classes = current.classes.map { entry -> RollClass in
            guard entry.id == rollClass.id else { return entry }
            return RollClass(grade: entry.grade, classroom: entry.classroom, revision: answer.revision ?? entry.revision, students: answer.students)
        }
        day = RollDay(day: current.day, window: current.window, officer: current.officer, school: current.school, classes: classes, counts: AbsenceStore.counts(of: classes))
    }

    static func counts(of classes: [RollClass]) -> RollCounts {
        var absent = 0, present = 0, late = 0, unmarked = 0
        for entry in classes {
            for student in entry.students {
                switch student.status {
                case "absent": absent += 1
                case "present": present += 1
                case "late": late += 1
                default: unmarked += 1
                }
            }
        }
        return RollCounts(absent: absent, present: present, late: late, unmarked: unmarked)
    }

    // MARK: The Noor absence list

    var reportStudents: [NoorReport.Row] {
        classes.flatMap { entry in
            entry.students.map { NoorReport.Row(name: $0.name, grade: entry.grade, classroom: entry.classroom, status: $0.status) }
        }
    }

    /// Changes whenever the list or its options change, so the screen rebuilds the file only then.
    var reportKey: String {
        let marks: String = reportStudents.filter { $0.status == "absent" || $0.status == "late" }.map { $0.name + $0.status }.joined(separator: ",")
        let numbers: String = noorFileName + String(noor?.map.count ?? -1)
        return (day?.day ?? "") + "|" + String(includeLate) + "|" + numbers + "|" + String(marks.hashValue)
    }

    /// Lists in the rows and writes the Excel file (the heading row is not counted).
    func rebuildReport() {
        let rows = NoorReport.rows(reportStudents, day: day?.day ?? "", includeLate: includeLate, numbers: noor?.map ?? [:])
        reportRows = rows
        guard rows.count > 1, let today = day?.day else {
            reportFile = nil
            return
        }
        let sheet: String = lang.t("الغياب", "Absence")
        let data = Xlsx.make(sheet: sheet, rows: rows, widths: NoorReport.widths, rightToLeft: lang.language.isArabic)
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(NoorReport.fileName(today))
        do {
            try data.write(to: url, options: .atomic)
            reportFile = url
        } catch {
            reportFile = nil
        }
    }

    /// How many of the listed students a student number was found for.
    var matchedNumbers: Int {
        reportRows.dropFirst().filter { !($0.first ?? "").isEmpty }.count
    }

    func clearNoorFile() {
        noor = nil
        noorFileName = ""
        noorProblem = nil
    }

    /// Reads a Noor student file (.xlsx or .csv) the person chose, only to find student numbers. It is read here and never sent anywhere.
    func loadNoorFile(_ result: Result<[URL], Error>) async {
        noorProblem = nil
        guard case .success(let urls) = result, let url = urls.first else { return }
        let ext = url.pathExtension.lowercased()
        if ext == "xls" {
            noorProblem = lang.t("ملف xls القديم لا يُقرأ هنا. افتحه في Excel أو Numbers واحفظه بصيغة xlsx، أو استخدم موقع خطوة.", "The old xls format cannot be read here. Open it in Excel or Numbers and save it as xlsx, or use the Khotwa website.")
            return
        }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let name = url.lastPathComponent
        let outcome: NoorReport.FileResult = await Task.detached(priority: .userInitiated) { () -> NoorReport.FileResult in
            guard let data = try? Data(contentsOf: url), data.count <= 20 * 1024 * 1024 else { return .unreadable }
            return NoorReport.read(data, ext: ext)
        }.value
        let numbers: NoorReport.Numbers
        switch outcome {
        case .unreadable:
            noorProblem = lang.t("تعذر قراءة الملف. استخدم ملف نور بصيغة xlsx.", "The file could not be read. Use the Noor file as xlsx.")
            return
        case .notNoor:
            noorProblem = lang.t("هذا ليس ملف نور للطلاب، أو لا يحتوي عمود «رقم الطالب».", "This is not a Noor student file, or it has no \"رقم الطالب\" column.")
            return
        case .found(let value):
            numbers = value
        }
        noor = numbers
        noorFileName = name
    }
}
