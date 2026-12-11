import SwiftUI

/// A new trip or activity: its details, and the students whose parents are asked to agree. The same rules as the website's form.
struct TripFormSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: TripStore
    @ObservedObject var staff: StaffStore
    /// Called with the new trip's id once it is saved.
    let onSaved: (String) -> Void

    @State private var draft = TripDraft.new()
    @State private var problem: String?

    private var dayRange: ClosedRange<Date> {
        let first: Date = DateText.date(fromDay: "2020-01-01") ?? Date.distantPast
        let last: Date = DateText.date(fromDay: "2100-12-31") ?? Date.distantFuture
        return first...last
    }

    var body: some View {
        NavigationStack {
            Form {
                detailsSection
                timesSection
                notesSection
                studentsSection
                footerSection
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("إضافة نشاط أو رحلة", "Add activity or trip"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("تعذر حفظ الموافقات", "Could not save the consents"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .onAppear { store.actionError = nil }
            .onChange(of: draft) { _ in problem = nil }
        }
    }

    // MARK: Sections

    private var detailsSection: some View {
        Section(header: Text(lang.t("بيانات النشاط أو الرحلة والموافقات", "Activity or trip details and consents"))) {
            Picker(lang.t("نوع النشاط", "Activity type"), selection: $draft.kind) {
                ForEach(TripLogic.kinds, id: \.self) { Text(TripLogic.kindName($0, lang)).tag($0) }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(lang.t("عنوان الرحلة أو النشاط", "Trip or activity title") + " *").font(.footnote).foregroundColor(.secondary)
                TextField("", text: Binding(get: { draft.title }, set: { draft.title = String($0.prefix(TripDraft.titleMax)) }))
            }
            DatePicker(lang.t("التاريخ", "Date") + " *", selection: $draft.eventDate, in: dayRange, displayedComponents: .date)
            VStack(alignment: .leading, spacing: 4) {
                Text(lang.t("المشرف المسؤول", "Supervising staff member") + " *").font(.footnote).foregroundColor(.secondary)
                TextField("", text: Binding(get: { draft.supervisor }, set: { draft.supervisor = String($0.prefix(TripDraft.titleMax)) }))
            }
        }
    }

    private var timesSection: some View {
        Section(header: Text(lang.t("الأوقات", "Times"))) {
            TimeAnswerRow(title: lang.t("موعد التجمع", "Meeting time") + " *", value: $draft.meetingTime, optional: true, day: draft.eventDate)
            TimeAnswerRow(title: lang.t("موعد الانطلاق", "Departure time") + " *", value: $draft.departureTime, optional: true, day: draft.eventDate)
            TimeAnswerRow(title: lang.t("موعد العودة", "Return time") + " *", value: $draft.returnTime, optional: true, day: draft.eventDate)
        }
    }

    private var notesSection: some View {
        Section(header: Text(lang.t("ملاحظات (اختياري)", "Notes (optional)")), footer: Text("\(draft.details.count) / \(TripDraft.detailsMax)")) {
            TextEditor(text: Binding(get: { draft.details }, set: { draft.details = String($0.prefix(TripDraft.detailsMax)) })).frame(minHeight: 80)
        }
    }

    private var studentsSection: some View {
        Section(header: Text(lang.t("الطلاب", "Students")), footer: Text(lang.t("اختر الطلاب، ثم احفظ الموافقات. تأكد من ترتيب أوقات التجمع والانطلاق والعودة.", "Select students, then save the consents. Make sure the meeting, departure and return times are in order."))) {
            NavigationLink {
                StudentMultiPicker(
                    staff: staff,
                    limit: TripLogic.studentsMax,
                    selectLabel: lang.t("تحديد الطلاب الظاهرين", "Select visible students"),
                    footer: lang.t("يمكن اختيار حتى 500 طالب لكل رحلة.", "Up to 500 students can be chosen for a trip."),
                    picked: $draft.studentIds
                )
            } label: {
                studentsRow
            }
        }
    }

    private var studentsRow: some View {
        let title: String = String(draft.studentIds.count) + " / " + String(TripLogic.studentsMax) + " " + lang.t("طالب", "students")
        return Text(title).font(.body.weight(.semibold))
    }

    private var footerSection: some View {
        Section {
            if let text = problem {
                Label(text, systemImage: "exclamationmark.circle.fill").foregroundColor(Tone.red.ink).font(.footnote)
            }
            if store.saving {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(lang.t("حفظ الموافقات", "Save the consents")) { submit() }
                    .buttonStyle(PrimaryButtonStyle())
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
    }

    private func submit() {
        problem = draft.problem(lang)
        guard problem == nil else { return }
        let ready: TripDraft = draft
        Task {
            if let id = await store.create(ready) {
                onSaved(id)
                dismiss()
            }
        }
    }
}
