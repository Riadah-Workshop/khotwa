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
        return AttendanceLogic.absenceMessage(record, today: DateText.today(), deputy: store.deputyName, school: store.schoolName)
    }
    private var number: String? { StaffFigures.whatsappNumber(store.student(record?.studentId ?? "")?.phone) }

    var body: some View {
        NavigationStack {
            Form {
                if let record = record {
                    Section {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(record.name ?? "").font(.body.weight(.semibold))
                            Text(DateText.medium(record.date, lang.language) + " • " + (record.grade ?? "") + " / " + (record.classroom ?? ""))
                                .font(.footnote)
                                .foregroundColor(.secondary)
                        }
                    }
                    Section(header: Text(lang.t("نص الرسالة", "Message")), footer: Text(lang.t("أرسل الرسالة من واتساب ثم أكّد إرسالها هنا. يبقى الطالب ضمن غير المُشعَرين حتى تأكيد الإرسال.", "Send the message from WhatsApp, then confirm here. The student stays among those not notified until you confirm."))) {
                        Text(message).font(.subheadline).textSelection(.enabled)
                    }
                    if number == nil {
                        Section {
                            Label(lang.t("رقم ولي الأمر غير متوفر أو غير صحيح", "The parent's number is missing or not valid"), systemImage: "exclamationmark.triangle.fill")
                                .foregroundColor(Tone.red.ink)
                                .font(.footnote)
                        }
                    }
                    Section {
                        if store.saving {
                            HStack { Spacer(); ProgressView(); Spacer() }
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
                } else {
                    EmptyState(icon: "doc.questionmark", title: lang.t("سجل الغياب غير موجود", "The absence was not found"))
                }
            }
            .navigationTitle(lang.t("إشعار ولي الأمر بغياب الطالب", "Absence notice"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إغلاق", "Close")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("هل أرسلت إشعار الغياب بالفعل إلى ولي الأمر؟", "Did you already send the absence notice to the parent?"), isPresented: $confirming) {
                Button(lang.t("نعم، أرسلتها", "Yes, I sent it")) { confirmSent() }
                Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
    }

    private func openWhatsApp(_ record: StaffAttendance) {
        guard let number = number else { return }
        let text = message
        Task {
            guard await store.absenceNotice(record, status: "opened", message: text) else { return }
            if let url = CaseMessage.whatsappURL(number: number, text: text) { openURL(url) }
        }
    }

    private func confirmSent() {
        guard let record = record else { return }
        let text = message
        Task {
            if await store.absenceNotice(record, status: "sent", message: text) { dismiss() }
        }
    }
}
