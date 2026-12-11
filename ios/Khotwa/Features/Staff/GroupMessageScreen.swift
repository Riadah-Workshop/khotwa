import SwiftUI
import UIKit

/// «رسالة جماعية»: choose students, copy their parents' numbers (siblings once) and a shared text, and send from any messaging app.
struct GroupMessageScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore

    @State private var picked: Set<String> = []
    @State private var grade = ""
    @State private var classroom = ""
    @State private var query = ""
    @State private var onlyPicked = false
    @State private var message = ""
    @State private var format = "local"
    @State private var separator = "\n"
    @State private var notice = ""

    var body: some View {
        Group {
            if let students = staff.data?.students {
                form(students)
            } else if let failure = staff.loadError {
                LoadFailure(message: failure) { Task { await staff.load() } }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("رسالة جماعية", "Group message"))
        .navigationBarTitleDisplayMode(.inline)
        .task { if staff.data == nil { await staff.load() } }
    }

    private func form(_ students: [StaffStudent]) -> some View {
        let result: GroupMessage.Result = GroupMessage.recipients(students, picked: picked)
        let numbers: String = GroupMessage.numbers(result.recipients, format: format, separator: separator)
        return List {
            introSection
            chooseSection(students, result: result)
            numbersSection(result, numbers: numbers)
            messageSection
        }
        .listStyle(.insetGrouped)
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: picked) { _ in notice = "" }
    }

    // MARK: Intro

    private var introSection: some View {
        Section {
            Text(lang.t("حدد الطلاب، ثم انسخ أرقام أولياء أمورهم ونص الرسالة لاستخدامهما في تطبيق الرسائل الذي تختاره.", "Select students, then copy their parents’ numbers and the message text for your chosen messaging app."))
                .font(.subheadline)
        } footer: {
            Text(lang.t("تُستخدم أرقام أولياء الأمور الأساسية المسجلة في دليل الطلاب، ويظهر الرقم المشترك للإخوة مرة واحدة فقط.", "Uses the primary parent numbers in the student directory. A number shared by siblings appears only once."))
        }
    }

    // MARK: Choose students

    private func chooseSection(_ students: [StaffStudent], result: GroupMessage.Result) -> some View {
        let list: [StaffStudent] = GroupMessage.visible(students, grade: grade, classroom: classroom, query: query, onlyPicked: onlyPicked, picked: picked)
        return Section {
            TextField(lang.t("البحث باسم الطالب…", "Search by student name…"), text: $query)
            filters(students)
            pickButtons(list)
            Toggle(lang.t("عرض المحددين فقط", "Show selected only"), isOn: $onlyPicked)
            counts(result, shown: list.count)
            rows(list)
        } header: {
            Text(lang.t("اختيار الطلاب", "Select students"))
        }
    }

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

    private func pickButtons(_ list: [StaffStudent]) -> some View {
        HStack(spacing: 8) {
            Button(lang.t("تحديد الطلاب الظاهرين", "Select visible students")) {
                picked.formUnion(list.map { $0.id })
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            .disabled(list.isEmpty)
            Button(lang.t("إلغاء التحديد", "Clear selection")) { picked = [] }
                .buttonStyle(SoftButtonStyle(tone: .slate))
                .disabled(picked.isEmpty)
        }
    }

    private func counts(_ result: GroupMessage.Result, shown: Int) -> some View {
        var text: String = lang.t("الطلاب المحددون", "Selected students")
        text += ": " + String(result.selected.count) + " • "
        text += lang.t("الظاهرون", "Visible students")
        text += ": " + String(shown)
        return Text(text).font(.footnote.weight(.semibold)).foregroundColor(.secondary)
    }

    @ViewBuilder
    private func rows(_ list: [StaffStudent]) -> some View {
        if list.isEmpty {
            EmptyState(icon: "person.2", title: lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
        } else {
            ForEach(list.prefix(NoticeKinds.shownMax)) { student in
                row(student)
            }
            if list.count > NoticeKinds.shownMax {
                Text(lang.t("تظهر أول 400 نتيجة. ضيّق البحث.", "The first 400 are shown. Narrow the search."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
        }
    }

    private func row(_ student: StaffStudent) -> some View {
        let on: Bool = picked.contains(student.id)
        let place: String = student.grade + " / " + student.classroom
        return Button {
            if on { picked.remove(student.id) } else { picked.insert(student.id) }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundColor(on ? Tone.teal.ink : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(student.name).font(.subheadline)
                    Text(place).font(.caption).foregroundColor(.secondary)
                    phoneLine(student)
                }
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder
    private func phoneLine(_ student: StaffStudent) -> some View {
        let number: String = student.phone ?? ""
        let valid: Bool = !GroupMessage.phone(number).isEmpty
        if number.isEmpty {
            Text(lang.t("رقم غير مسجل", "No number recorded")).font(.caption).foregroundColor(Tone.red.ink)
        } else if valid {
            Text(number).font(.caption).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
        } else {
            let text: String = number + " — " + lang.t("يحتاج مراجعة", "Needs review")
            Text(text).font(.caption).foregroundColor(Tone.red.ink).environment(\.layoutDirection, .leftToRight)
        }
    }

    // MARK: Numbers

    private func numbersSection(_ result: GroupMessage.Result, numbers: String) -> some View {
        Section {
            summary(result)
            excluded(result)
            formatPickers
            numbersBox(numbers)
            Button(lang.t("نسخ جميع الأرقام", "Copy all numbers")) {
                copy(numbers, done: lang.t("تم نسخ أرقام أولياء الأمور", "Parent numbers copied"))
            }
            .buttonStyle(PrimaryButtonStyle(tone: .teal))
            .disabled(numbers.isEmpty)
        } header: {
            Text(lang.t("الأرقام الجاهزة للنسخ", "Numbers ready to copy"))
        }
    }

    private func summary(_ result: GroupMessage.Result) -> some View {
        let review: Int = result.missing.count + result.invalid.count
        return VStack(alignment: .leading, spacing: 4) {
            summaryLine(lang.t("أرقام دون تكرار", "Unique numbers"), result.recipients.count)
            summaryLine(lang.t("أرقام مشتركة أزيل تكرارها", "Shared number duplicates removed"), result.duplicates)
            summaryLine(lang.t("أرقام تحتاج مراجعة", "Numbers needing review"), review)
        }
    }

    private func summaryLine(_ title: String, _ value: Int) -> some View {
        HStack {
            Text(title).font(.subheadline)
            Spacer()
            Text(String(value)).font(.subheadline.weight(.bold)).monospacedDigit()
        }
    }

    @ViewBuilder
    private func excluded(_ result: GroupMessage.Result) -> some View {
        let all: [StaffStudent] = result.missing + result.invalid
        if !all.isEmpty {
            DisclosureGroup(lang.t("طلاب لم تدرج أرقامهم في القائمة", "Students whose numbers were excluded")) {
                ForEach(all) { student in
                    excludedRow(student)
                }
            }
        }
    }

    private func excludedRow(_ student: StaffStudent) -> some View {
        let reason: String = (student.phone ?? "").isEmpty ? lang.t("رقم غير مسجل", "No number recorded") : lang.t("رقم يحتاج مراجعة", "Number needs review")
        var text: String = student.name + " — "
        text += student.grade + " / " + student.classroom
        text += " — " + reason
        return Text(text).font(.footnote)
    }

    private var formatPickers: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker(lang.t("صيغة الأرقام", "Number format"), selection: $format) {
                Text(lang.t("محلي للأرقام السعودية (05…)", "Local Saudi format (05…)")).tag("local")
                Text(lang.t("دولي مع رمز الدولة (+966…)", "International with country code (+966…)")).tag("international")
            }
            .pickerStyle(.menu)
            Picker(lang.t("الفاصل بين الأرقام", "Number separator"), selection: $separator) {
                Text(lang.t("كل رقم في سطر", "One number per line")).tag("\n")
                Text(lang.t("فاصلة بين الأرقام", "Comma separated")).tag(", ")
                Text(lang.t("فاصلة منقوطة بين الأرقام", "Semicolon separated")).tag("; ")
            }
            .pickerStyle(.menu)
        }
        .onChange(of: format) { _ in notice = "" }
        .onChange(of: separator) { _ in notice = "" }
    }

    private func numbersBox(_ numbers: String) -> some View {
        Text(numbers.isEmpty ? " " : numbers)
            .font(.callout.monospacedDigit())
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, minHeight: 90, alignment: .topLeading)
            .environment(\.layoutDirection, .leftToRight)
            .accessibilityLabel(lang.t("قائمة الأرقام", "Number list"))
    }

    // MARK: Message

    private var messageSection: some View {
        let messageBinding = Binding(get: { message }, set: { value in
            message = String(value.prefix(GroupMessage.messageMax))
            notice = ""
        })
        let counter: String = String(message.count) + " / " + String(GroupMessage.messageMax)
        return Section {
            TextEditor(text: messageBinding)
                .frame(minHeight: 150)
                .accessibilityLabel(lang.t("نص الرسالة الموحدة", "Shared message text"))
            Text(counter).font(.caption2).foregroundColor(.secondary)
            Button(lang.t("نسخ نص الرسالة", "Copy message text")) {
                copy(message, done: lang.t("تم نسخ نص الرسالة", "Message text copied"))
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            .disabled(message.trimmed.isEmpty)
            if !notice.isEmpty {
                Label(notice, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundColor(Tone.green.ink)
            }
        } header: {
            Text(lang.t("نص الرسالة الموحدة", "Shared message text"))
        } footer: {
            Text(lang.t("النسخ يجهز القائمة والنص فقط؛ أرسل من تطبيق الرسائل الذي تختاره. لا يسجل خطوة إرسالًا عند النسخ.", "Copying prepares the list and text. Send from your chosen messaging app. Khotwa does not record a send when you copy."))
        }
    }

    private func copy(_ text: String, done: String) {
        guard !text.trimmed.isEmpty else { return }
        UIPasteboard.general.string = text
        notice = done
    }
}
