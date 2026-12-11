import SwiftUI

/// «إشعار ولي الأمر بغياب الطالب»: the website's message (read only), WhatsApp opened with it, and the person's confirmation that it was sent.
struct AbsenceNoticeSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: StaffStore
    let attendanceID: String

    @State private var confirming = false

    private var record: StaffAttendance? { store.attendanceRecord(attendanceID) }

    private var message: String {
        guard let record = record else { return "" }
        let today: String = DateText.today()
        return AttendanceLogic.absenceMessage(record, today: today, deputy: store.deputyName, school: store.schoolName)
    }

    private var number: String? {
        let phone: String? = store.student(record?.studentId ?? "")?.phone
        return StaffFigures.whatsappNumber(phone)
    }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        NavigationStack {
            form
                .navigationTitle(lang.t("إشعار ولي الأمر بغياب الطالب", "Absence notice"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { closeButton }
                .alert(sentQuestion, isPresented: $confirming) { sentButtons }
                .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) { okButton } message: { Text(store.actionError ?? "") }
        }
    }

    private var sentQuestion: String {
        lang.t("هل أرسلت إشعار الغياب بالفعل إلى ولي الأمر؟", "Did you already send the absence notice to the parent?")
    }

    @ViewBuilder
    private var sentButtons: some View {
        Button(lang.t("نعم، أرسلتها", "Yes, I sent it")) { confirmSent() }
        Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
    }

    @ViewBuilder
    private var okButton: some View {
        Button(lang.t("حسنًا", "OK"), role: .cancel) {}
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button(lang.t("إغلاق", "Close")) {
                store.actionError = nil
                dismiss()
            }
        }
    }

    @ViewBuilder
    private var form: some View {
        if let record = record {
            Form {
                studentSection(record)
                messageSection
                if number == nil { missingNumberSection }
                actionsSection(record)
            }
        } else {
            EmptyState(icon: "doc.questionmark", title: lang.t("سجل الغياب غير موجود", "The absence was not found"))
        }
    }

    private func studentSection(_ record: StaffAttendance) -> some View {
        let name: String = record.name ?? ""
        let day: String = DateText.medium(record.date, lang.language)
        let place: String = (record.grade ?? "") + " / " + (record.classroom ?? "")
        return Section {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.body.weight(.semibold))
                Text(day + " • " + place).font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    private var messageSection: some View {
        let hint: String = lang.t("أرسل الرسالة من واتساب ثم أكّد إرسالها هنا. يبقى الطالب ضمن غير المُشعَرين حتى تأكيد الإرسال.", "Send the message from WhatsApp, then confirm here. The student stays among those not notified until you confirm.")
        return Section {
            Text(message).font(.subheadline).textSelection(.enabled)
        } header: {
            Text(lang.t("نص الرسالة", "Message"))
        } footer: {
            Text(hint)
        }
    }

    private var missingNumberSection: some View {
        Section {
            Label(lang.t("رقم ولي الأمر غير متوفر أو غير صحيح", "The parent's number is missing or not valid"), systemImage: "exclamationmark.triangle.fill")
                .foregroundColor(Tone.red.ink)
                .font(.footnote)
        }
    }

    private func actionsSection(_ record: StaffAttendance) -> some View {
        Section {
            if store.saving {
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
            } else {
                Button(lang.t("فتح واتساب", "Open WhatsApp")) { openWhatsApp(record) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(number == nil)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                Button(lang.t("أؤكد أنني أرسلت الرسالة", "I confirm I sent the message")) { confirming = true }
                    .buttonStyle(SoftButtonStyle(tone: .green))
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
    }

    private func openWhatsApp(_ record: StaffAttendance) {
        guard let target = number else { return }
        let text: String = message
        Task {
            let recorded = await store.absenceNotice(record, status: "opened", message: text)
            if recorded, let url = CaseMessage.whatsappURL(number: target, text: text) { openURL(url) }
        }
    }

    private func confirmSent() {
        guard let record = record else { return }
        let text: String = message
        Task {
            let recorded = await store.absenceNotice(record, status: "sent", message: text)
            if recorded { dismiss() }
        }
    }
}
