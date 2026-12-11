import SwiftUI

/// Chooses the students of a group: filter by grade and class, search by name, tick one by one or all that are shown. At most 200.
struct BatchStudentPicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    /// The kind and the day decide who is marked «already recorded» (morning lateness is written once a day).
    let type: String
    let day: String
    @Binding var picked: [String]

    @State private var grade = ""
    @State private var classroom = ""
    @State private var query = ""
    @State private var onlyPicked = false

    var body: some View {
        let students: [StaffStudent] = staff.data?.students ?? []
        let already: Set<String> = BatchCases.alreadyLate(staff.allCases, type: type, day: day)
        let found: [StaffStudent] = BatchCases.visible(students, grade: grade, classroom: classroom, query: query)
        let list: [StaffStudent] = onlyPicked ? found.filter { picked.contains($0.id) } : found
        return List {
            Section {
                filters(students)
                buttons(list, already: already)
                Toggle(lang.t("عرض المحددين فقط", "Show selected only"), isOn: $onlyPicked)
                countLine(shown: list.count)
            } footer: {
                Text(lang.t("يمكن تحديد حتى 200 طالب في العملية الواحدة.", "Select up to 200 students per operation."))
            }
            Section {
                rows(list, already: already)
            }
        }
        .listStyle(.insetGrouped)
        .searchable(text: $query, prompt: lang.t("البحث بالاسم…", "Search by name…"))
        .navigationTitle(lang.t("اختيار الطلاب", "Choose the students"))
        .navigationBarTitleDisplayMode(.inline)
    }

    // MARK: Filters and buttons

    private func filters(_ students: [StaffStudent]) -> some View {
        let grades: [String] = NoticeKinds.grades(students)
        let classes: [String] = NoticeKinds.classrooms(students, grade: grade)
        let gradeBinding = Binding(get: { grade }, set: { value in
            grade = value
            classroom = ""
        })
        return HStack {
            Picker(lang.t("الصف", "Grade"), selection: gradeBinding) {
                Text(lang.t("كل الصفوف", "All grades")).tag("")
                ForEach(grades, id: \.self) { Text($0).tag($0) }
            }
            Spacer()
            Picker(lang.t("الفصل", "Class"), selection: $classroom) {
                Text(lang.t("كل الفصول", "All classes")).tag("")
                ForEach(classes, id: \.self) { Text($0).tag($0) }
            }
        }
        .pickerStyle(.menu)
    }

    private func buttons(_ list: [StaffStudent], already: Set<String>) -> some View {
        VStack(spacing: 8) {
            Button(lang.t("تحديد الطلاب المعروضين غير المسجلين", "Select displayed students not yet recorded")) {
                picked = BatchCases.adding(picked, shown: list, already: already)
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            .disabled(list.isEmpty || picked.count >= BatchCases.studentsMax)
            Button(lang.t("إلغاء التحديد", "Clear selection")) { picked = [] }
                .buttonStyle(SoftButtonStyle(tone: .slate))
                .disabled(picked.isEmpty)
        }
    }

    private func countLine(shown: Int) -> some View {
        let text: String = lang.t("الطلاب المحددون", "Selected students") + ": " + String(picked.count) + " / " + String(BatchCases.studentsMax) + " • " + lang.t("الظاهرون", "Visible students") + ": " + String(shown)
        return Text(text).font(.footnote.weight(.semibold)).foregroundColor(.secondary)
    }

    // MARK: Rows

    @ViewBuilder
    private func rows(_ list: [StaffStudent], already: Set<String>) -> some View {
        if list.isEmpty {
            EmptyState(icon: "person.2", title: lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
        } else {
            ForEach(list.prefix(NoticeKinds.shownMax)) { student in
                row(student, already: already)
            }
            if list.count > NoticeKinds.shownMax {
                Text(lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
        }
    }

    private func row(_ student: StaffStudent, already: Set<String>) -> some View {
        let on: Bool = picked.contains(student.id)
        let recorded: Bool = already.contains(student.id)
        let allowed: Bool = BatchCases.canPick(picked, student.id, already: already)
        let place: String = recordedPlace(student, recorded: recorded)
        return Button {
            picked = BatchCases.toggled(picked, student.id, already: already)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : (recorded ? "clock.badge.checkmark" : "circle"))
                    .font(.title3)
                    .foregroundColor(on ? Tone.teal.ink : (recorded ? Tone.amber.ink : Color.secondary))
                VStack(alignment: .leading, spacing: 2) {
                    Text(student.name).font(.subheadline)
                    Text(place).font(.caption).foregroundColor(recorded ? Tone.amber.ink : Color.secondary)
                }
                Spacer()
            }
            .contentShape(Rectangle())
            .opacity(allowed ? 1 : 0.55)
        }
        .buttonStyle(.plain)
        .disabled(!allowed)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func recordedPlace(_ student: StaffStudent, recorded: Bool) -> String {
        let place: String = student.grade + " / " + student.classroom
        return recorded ? place + " • " + lang.t("مسجل بالتأخر اليوم المحدد", "Lateness already recorded on this date") : place
    }
}
