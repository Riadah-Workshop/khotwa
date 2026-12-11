import SwiftUI

/// «الغائبون»: the absences of a period (today at first), who was told and who was not, and the «came late» correction.
struct AbsenteesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore

    @State private var from = DateText.today()
    @State private var to = DateText.today()
    @State private var pendingOnly = false
    @State private var noticeFor: NoticeRef?
    @State private var lateFor: StaffAttendance?
    @State private var confirmingLate = false

    private struct NoticeRef: Identifiable {
        let id: String
    }

    var body: some View {
        Group {
            if let data = store.data {
                list(data)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .sheet(item: $noticeFor) { ref in
            AbsenceNoticeSheet(store: store, attendanceID: ref.id).environmentObject(lang)
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    /// The website's report order: newest day first, then grade, class and name.
    private func rows(_ data: StaffData) -> [StaffAttendance] {
        var found: [StaffAttendance] = []
        for row in data.attendance where row.status == "absent" {
            if row.date < from || row.date > to { continue }
            if pendingOnly && store.noticeStatus(row) == "sent" { continue }
            found.append(row)
        }
        return found.sorted { a, b in
            if a.date != b.date { return a.date > b.date }
            let ra = NoorReport.gradeRank(a.grade ?? ""), rb = NoorReport.gradeRank(b.grade ?? "")
            if ra != rb { return ra < rb }
            if a.classroom != b.classroom { return AttendanceLogic.arabicLess(a.classroom ?? "", b.classroom ?? "") }
            return AttendanceLogic.arabicLess(a.name ?? "", b.name ?? "")
        }
    }

    private func footerText(_ waiting: Int) -> String {
        let head: String = lang.t("غيابات دون تأكيد إشعار في الفترة المحددة: ", "Absences without a confirmed notice in the period: ")
        let tail: String = lang.t(". فتح واتساب لا يُعدّ إرسالًا؛ أكّد الإرسال بعد إرسال الرسالة فعليًا.", ". Opening WhatsApp is not sending; confirm after the message is really sent.")
        return head + String(waiting) + tail
    }

    private func dateBinding(_ value: Binding<String>) -> Binding<Date> {
        Binding(get: { DateText.date(fromDay: value.wrappedValue) ?? Date() }, set: { value.wrappedValue = DateText.day($0) })
    }

    private func list(_ data: StaffData) -> some View {
        let absences = rows(data)
        let waiting = absences.filter { store.noticeStatus($0) != "sent" }.count
        return List {
            Section {
                DatePicker(lang.t("من تاريخ", "From"), selection: dateBinding($from), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                DatePicker(lang.t("إلى تاريخ", "To"), selection: dateBinding($to), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                Toggle(lang.t("لم يتم إشعارهم — يشمل غير المؤكد", "Not notified (includes unconfirmed)"), isOn: $pendingOnly)
                Button(lang.t("اليوم", "Today")) {
                    from = DateText.today()
                    to = DateText.today()
                }
            } footer: {
                Text(footerText(waiting))
            }
            Section {
                if absences.isEmpty {
                    EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد سجلات معتمدة تطابق هذا النطاق.", "No approved records match this period."))
                }
                ForEach(absences, id: \.rowID) { record in
                    row(record, data)
                }
            }
        }
        .listStyle(.insetGrouped)
        .confirmationDialog(lang.t("سيُعد الطالب حاضرًا متأخرًا بدلًا من غائب، مع حفظ التعديل في سجل الحصر.", "The student will count as present and late instead of absent, and the change is kept in the round's history."), isPresented: $confirmingLate, titleVisibility: .visible, presenting: lateFor) { record in
            Button(lang.t("حضر متأخرًا", "Arrived late")) { Task { _ = await store.markLate(record) } }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
    }

    private func row(_ record: StaffAttendance, _ data: StaffData) -> some View {
        let state = store.noticeStatus(record)
        let pillText: String
        let pillTone: Tone
        if state == "sent" {
            pillText = lang.t("إرسال مؤكد يدويًا", "Sent (confirmed)")
            pillTone = .green
        } else if state == "opened" {
            pillText = lang.t("فُتح واتساب — لم يؤكد الإرسال", "WhatsApp opened, not confirmed")
            pillTone = .amber
        } else {
            pillText = lang.t("لم يتم إشعاره", "Not notified")
            pillTone = .red
        }
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(record.name ?? "").font(.subheadline.weight(.semibold))
                    Text((record.grade ?? "") + " / " + (record.classroom ?? "") + " • " + DateText.medium(record.date, lang.language)).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
            }
            Pill(text: pillText, tone: pillTone)
            if let notes = record.notes, !notes.isEmpty {
                Text(notes).font(.footnote).foregroundColor(.secondary)
            }
            HStack(spacing: 8) {
                if state != "sent" {
                    Button(lang.t("إشعار واتساب", "WhatsApp notice")) { noticeFor = NoticeRef(id: record.rowID) }
                        .buttonStyle(SoftButtonStyle(tone: .green))
                        .disabled(StaffFigures.whatsappNumber(store.student(record.studentId)?.phone) == nil || store.saving)
                }
                if record.roundId != nil {
                    Button(lang.t("حضر متأخرًا", "Arrived late")) {
                        lateFor = record
                        confirmingLate = true
                    }
                    .buttonStyle(SoftButtonStyle(tone: .amber))
                    .disabled(store.saving)
                }
            }
            if StaffFigures.whatsappNumber(store.student(record.studentId)?.phone) == nil {
                Text(lang.t("رقم ولي الأمر غير متوفر أو غير صحيح", "The parent's number is missing or not valid")).font(.caption).foregroundColor(Tone.red.ink)
            }
        }
        .padding(.vertical, 4)
    }
}
