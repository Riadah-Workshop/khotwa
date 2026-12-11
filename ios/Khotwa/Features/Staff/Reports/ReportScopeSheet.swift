import SwiftUI

/// Which grades, classes or students a report is about. Nothing chosen means the whole school; a grade with no class chosen counts whole.
struct ReportScopeSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ReportStore
    @Binding var scope: ReportScope
    let mode: String
    @State private var text = ""

    private var grades: [ReportGradeClasses] { store.setup?.grades ?? [] }

    private func classes(of grade: String) -> [String] {
        grades.first(where: { $0.grade == grade })?.classes ?? []
    }

    var body: some View {
        NavigationStack {
            Form {
                gradesSection
                if !scope.grades.isEmpty { classesSection }
                if mode == "detail" { studentsSection }
            }
            .navigationTitle(lang.t("اختيار الصفوف والفصول", "Choose grades and classes"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("مسح الاختيار", "Clear")) { scope = ReportScope() }
                        .disabled(scope.isWholeSchool)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("تم", "Done")) { dismiss() }
                }
            }
            .task(id: text) { await store.search(text) }
        }
    }

    // MARK: Grades and classes

    private func toggleGrade(_ grade: String) {
        if let index = scope.grades.firstIndex(of: grade) {
            scope.grades.remove(at: index)
            let kept: [String] = scope.classes.filter { key in scope.grades.contains(where: { key.hasPrefix($0 + "|") }) }
            scope.classes = kept
        } else if scope.grades.count < ReportLogic.gradesMax {
            scope.grades.append(grade)
        }
    }

    private func toggleClass(_ key: String) {
        if let index = scope.classes.firstIndex(of: key) {
            scope.classes.remove(at: index)
        } else if scope.classes.count < ReportLogic.classesMax {
            scope.classes.append(key)
        }
    }

    private func choiceRow(_ title: String, chosen: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(title).foregroundColor(.primary)
                Spacer()
                if chosen { Image(systemName: "checkmark").foregroundColor(Tone.green.ink) }
            }
        }
        .buttonStyle(.plain)
    }

    private var gradesSection: some View {
        Section {
            ForEach(grades, id: \.grade) { entry in
                choiceRow(entry.grade, chosen: scope.grades.contains(entry.grade)) { toggleGrade(entry.grade) }
            }
        } header: {
            Text(lang.t("الصفوف", "Grades"))
        } footer: {
            Text(lang.t("بلا اختيار يعني كل المدرسة.", "Nothing chosen means the whole school."))
        }
    }

    private var classesSection: some View {
        Section {
            ForEach(scope.grades, id: \.self) { grade in
                ForEach(classes(of: grade), id: \.self) { classroom in
                    let key: String = ReportLogic.classKey(grade, classroom)
                    choiceRow(grade + " / " + classroom, chosen: scope.classes.contains(key)) { toggleClass(key) }
                }
            }
        } header: {
            Text(lang.t("الفصول (اتركها فارغة لكل فصول الصف)", "Classes (leave empty for the whole grade)"))
        }
    }

    // MARK: Students

    private var results: [ReportPerson] {
        store.found.filter { found in !scope.people.contains(where: { $0.id == found.id }) }
    }

    private var studentsSection: some View {
        Section {
            TextField(lang.t("اكتب حرفين أو أكثر", "Type two letters or more"), text: $text)
            ForEach(results) { person in
                Button {
                    if scope.people.count < ReportLogic.studentsMax { scope.people.append(person) }
                    text = ""
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(person.name).foregroundColor(.primary)
                        Text(person.grade + " / " + person.classroom).font(.footnote).foregroundColor(.secondary)
                    }
                }
                .buttonStyle(.plain)
            }
            ForEach(scope.people) { person in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(person.name)
                        Text(person.grade + " / " + person.classroom).font(.footnote).foregroundColor(.secondary)
                    }
                    Spacer()
                    Button {
                        scope.people.removeAll(where: { $0.id == person.id })
                    } label: {
                        Image(systemName: "xmark.circle.fill").foregroundColor(.secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(lang.t("إزالة", "Remove") + " " + person.name)
                }
            }
        } header: {
            Text(lang.t("أو طلاب محددون", "Or chosen students"))
        } footer: {
            Text(lang.t("يُعرض تقرير هؤلاء الطلاب فقط.", "The report is about these students only."))
        }
    }
}
