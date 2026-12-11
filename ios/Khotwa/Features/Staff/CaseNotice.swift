import SwiftUI

/// The WhatsApp text for a parent, and the link that opens it (the website's wording, `messageFor` in the dashboard).
enum CaseMessage {
    static func text(_ saved: StaffCase, student: StaffStudent, school: String) -> String {
        var lines: [String] = []
        lines.append("ولي أمر الطالب " + student.name + "، السلام عليكم.")
        if !school.isEmpty { lines.append(school) }
        lines.append("نوع الحالة: " + saved.type)
        lines.append("التاريخ: " + DateText.stamp(fromISO: saved.occurredAt ?? "", .ar))
        lines.append("التفاصيل: " + (saved.details ?? ""))
        let summary = CaseKinds.summary(saved.type, CaseKinds.values(fromJSON: saved.extra))
        if !summary.isEmpty { lines.append(summary) }
        lines.append("الإجراء: " + (saved.action ?? ""))
        lines.append("مع تحيات شؤون الطلاب.")
        return lines.joined(separator: "\n")
    }

    /// Like JavaScript's encodeURIComponent (the website builds the same link).
    static func encode(_ text: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-_.!~*'()")
        return text.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }

    static func whatsappURL(number: String, text: String) -> URL? {
        URL(string: "https://wa.me/" + number + "?text=" + encode(text))
    }
}

struct CaseRef: Identifiable, Hashable {
    let id: String
}

/// «إشعار ولي الأمر»: the message is shown and can be changed; WhatsApp opens with it, and the person confirms once it is sent.
struct ParentNoticeSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: StaffStore
    let caseID: String

    @State private var message = ""
    @State private var prepared = false
    @State private var confirming = false

    private var saved: StaffCase? { store.savedCase(caseID) }
    private var student: StaffStudent? { saved.flatMap { store.student($0.studentId) } }
    private var number: String? { StaffFigures.whatsappNumber(student?.phone) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if let student = student {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(student.name).font(.body.weight(.semibold))
                            Text(student.phone ?? "").font(.footnote).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                        }
                    }
                }
                Section(header: Text(lang.t("نص الرسالة", "Message")), footer: Text(lang.t("فتح واتساب يجهّز الرسالة. أرسلها من واتساب، ثم أكّد الإرسال هنا لتوثيقه.", "Opening WhatsApp prepares the message. Send it from WhatsApp, then confirm here so it is recorded."))) {
                    TextEditor(text: Binding(get: { message }, set: { message = String($0.prefix(3000)) })).frame(minHeight: 200)
                }
                if number == nil {
                    Section {
                        Label(lang.t("رقم ولي الأمر غير صالح. حدّثه في إدارة الطلاب بالموقع.", "The parent's number is not valid. Update it in student management on the website."), systemImage: "exclamationmark.triangle.fill")
                            .foregroundColor(Tone.red.ink)
                            .font(.footnote)
                    }
                }
                Section {
                    if store.saving {
                        HStack { Spacer(); ProgressView(); Spacer() }
                    } else {
                        Button(lang.t("فتح واتساب", "Open WhatsApp")) { openWhatsApp() }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(number == nil || message.trimmed.isEmpty)
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                        Button(lang.t("تم الإرسال", "I sent it")) { confirming = true }
                            .buttonStyle(SoftButtonStyle(tone: .green))
                            .disabled(message.trimmed.isEmpty)
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                    }
                }
            }
            .navigationTitle(lang.t("إشعار ولي الأمر", "Notify the parent"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إغلاق", "Close")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .alert(lang.t("هل أرسلت الرسالة بالفعل إلى ولي الأمر؟", "Did you already send the message to the parent?"), isPresented: $confirming) {
                Button(lang.t("متابعة", "Yes, I sent it")) { confirmSent() }
                Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
            }
            .onAppear { prepare() }
        }
    }

    private func prepare() {
        guard !prepared, let saved = saved, let student = student else { return }
        prepared = true
        message = CaseMessage.text(saved, student: student, school: store.schoolName)
    }

    private func openWhatsApp() {
        guard let number = number, !message.trimmed.isEmpty else { return }
        let text = message
        Task {
            guard await store.contact(caseID, status: "opened", message: text) else { return }
            if let url = CaseMessage.whatsappURL(number: number, text: text) { openURL(url) }
        }
    }

    private func confirmSent() {
        let text = message
        Task {
            if await store.contact(caseID, status: "sent", message: text) { dismiss() }
        }
    }
}

/// «تحديث المتابعة»: the result is written, then the follow-up is closed or kept open.
struct FollowSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffStore
    let caseID: String

    @State private var outcome = ""
    @State private var prepared = false

    private var saved: StaffCase? { store.savedCase(caseID) }

    var body: some View {
        NavigationStack {
            Form {
                if let saved = saved {
                    Section {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(store.student(saved.studentId)?.name ?? "").font(.body.weight(.semibold))
                            Text(CaseKinds.typeName(saved.type, lang)).font(.footnote).foregroundColor(.secondary)
                        }
                    }
                }
                Section(header: Text(lang.t("الإجراء / نتيجة المتابعة *", "Action / result of the follow-up *")), footer: Text("\(outcome.count) / 3000")) {
                    TextEditor(text: Binding(get: { outcome }, set: { outcome = String($0.prefix(3000)) })).frame(minHeight: 140)
                }
                Section {
                    if store.saving {
                        HStack { Spacer(); ProgressView(); Spacer() }
                    } else {
                        Button(lang.t("توثيق النتيجة وإغلاق", "Record the result and close")) { save("done") }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(outcome.trimmed.isEmpty)
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                        Button(lang.t("حفظ واستمرار المتابعة", "Save and keep following up")) { save("open") }
                            .buttonStyle(SoftButtonStyle(tone: .amber))
                            .disabled(outcome.trimmed.isEmpty)
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                    }
                }
            }
            .navigationTitle(lang.t("تحديث المتابعة", "Update follow-up"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .onAppear {
                guard !prepared else { return }
                prepared = true
                outcome = saved?.outcome ?? ""
            }
        }
    }

    private func save(_ status: String) {
        let text = outcome
        Task {
            if await store.follow(caseID, status: status, outcome: text) { dismiss() }
        }
    }
}
