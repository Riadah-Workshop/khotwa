import SwiftUI
import AVFoundation

/// «مسح الباركود»: a student's card marks that student present (and nobody else; the rest of the class stays «not recorded» until the round is approved).
struct ScanScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore

    @State private var day = DateText.today()
    @State private var code = ""
    @State private var scanning = false
    @State private var result: ScanResult?

    private struct ScanResult {
        let text: String
        let good: Bool
    }

    var body: some View {
        List {
            Section {
                DatePicker(lang.t("تاريخ الحضور", "Attendance date"), selection: Binding(get: { DateText.date(fromDay: day) ?? Date() }, set: { day = DateText.day($0) }), in: ...Date(), displayedComponents: .date)
                    .environment(\.calendar, DateText.calendar)
                    .environment(\.timeZone, DateText.riyadh)
                    .disabled(store.saving)
            } footer: {
                Text(lang.t("امسح بطاقة الطالب بالكاميرا أو اكتب رمز الباركود. يسجّل المسح حضور الطالب وحده؛ بقية الفصل تبقى «لم يُحصر» حتى استكمال الجولة واعتمادها.", "Scan the student's card with the camera or type the code. A scan marks that student present only; the rest of the class stays «not recorded» until the round is approved."))
            }
            Section {
                TextField(lang.t("امسح أو أدخل رمز الباركود", "Scan or type the barcode"), text: $code)
                    .keyboardType(.numberPad)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .environment(\.layoutDirection, .leftToRight)
                    .onSubmit { Task { await submit(code) } }
                Button(lang.t("تسجيل الحضور", "Record attendance")) { Task { await submit(code) } }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(store.saving || code.trimmed.isEmpty)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                Button {
                    scanning = true
                } label: {
                    Label(lang.t("تشغيل كاميرا الجوال", "Open the camera"), systemImage: "camera.viewfinder")
                }
                .buttonStyle(SoftButtonStyle(tone: .green))
                .disabled(store.saving)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            if store.saving {
                Section { HStack { Spacer(); ProgressView(); Spacer() } }
            }
            if let result = result {
                Section {
                    Label(result.text, systemImage: result.good ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                        .foregroundColor(result.good ? Tone.green.ink : Tone.red.ink)
                }
            }
        }
        .listStyle(.insetGrouped)
        .sheet(isPresented: $scanning) {
            ScannerSheet(title: lang.t("امسح بطاقة الطالب", "Scan the student's card"), types: [.code128]) { value in
                Task { await submit(value) }
            }
            .environmentObject(lang)
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func submit(_ value: String) async {
        let text = value.trimmed
        guard !text.isEmpty, !store.saving else { return }
        if let answer = await store.scan(date: day, code: text) {
            let name = answer.name ?? ""
            if answer.duplicate == true {
                result = ScanResult(text: name + " — " + lang.t("مسجّل حاضرًا مسبقًا؛ لم يتكرر التسجيل", "already recorded present; not recorded twice"), good: true)
            } else {
                result = ScanResult(text: lang.t("تم تسجيل حضور ", "Marked present: ") + name, good: true)
            }
            code = ""
        } else {
            result = ScanResult(text: lang.t("لم يتم تسجيل الحضور. راجع رسالة الخطأ وحاول مجددًا.", "Attendance was not recorded. Read the error and try again."), good: false)
        }
    }
}
