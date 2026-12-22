import SwiftUI

/// The camera kept open while a driver or an escort reads card after card. Every code goes to `handle`, which answers the line to show («صعد أحمد عند …»,
/// or why it was refused); the camera starts again a moment later. The same card still in front of the lens is not sent twice.
struct BusScanSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    let title: String
    var hint: String? = nil
    /// Close the sheet after the first code (the sticker behind the bus), instead of keeping the camera for the next child.
    var single = false
    let handle: (String) async -> String

    @State private var round = 0
    @State private var line = ""
    @State private var problem: ScannerProblem?
    @State private var busy = false
    @State private var lastCode = ""
    @State private var lastAt = Date.distantPast
    @State private var count = 0

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if problem == nil {
                CodeScannerView(types: [.qr], onCode: { code in received(code) }, onProblem: { problem = $0 })
                    .id(round)
                    .ignoresSafeArea()
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .stroke(Color.white.opacity(0.9), lineWidth: 3)
                    .frame(width: 250, height: 250)
                    .accessibilityHidden(true)
            } else {
                VStack(spacing: 14) {
                    Image(systemName: "camera.fill").font(.largeTitle).foregroundColor(.white)
                    Text(problem == .denied
                         ? lang.t("الكاميرا غير مسموحة لتطبيق خطوة. فعّلها من الإعدادات، أو أضف الطالب يدويًا.", "The camera is not allowed for Khotwa. Turn it on in Settings, or add the child by hand.")
                         : lang.t("لا تتوفر كاميرا على هذا الجهاز. أضف الطالب يدويًا.", "This device has no camera. Add the child by hand."))
                        .multilineTextAlignment(.center)
                        .foregroundColor(.white)
                    if problem == .denied, let settings = URL(string: UIApplication.openSettingsURLString) {
                        Link(lang.t("فتح الإعدادات", "Open Settings"), destination: settings).buttonStyle(SoftButtonStyle(tone: .green))
                    }
                }
                .padding(30)
            }
            VStack {
                HStack {
                    Text(title).font(.headline).foregroundColor(.white)
                    Spacer()
                    Button(single ? lang.t("إغلاق", "Close") : lang.t("تم", "Done")) { dismiss() }
                        .font(.headline)
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.2))
                        .clipShape(Capsule())
                }
                .padding(18)
                Spacer()
                VStack(spacing: 8) {
                    if busy {
                        ProgressView().tint(.white)
                    } else if !line.isEmpty {
                        Text(line)
                            .font(.headline)
                            .foregroundColor(.white)
                            .multilineTextAlignment(.center)
                            .padding(14)
                            .frame(maxWidth: .infinity)
                            .background(Color.black.opacity(0.65))
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else if let hint = hint {
                        Text(hint).font(.subheadline).foregroundColor(.white.opacity(0.85)).multilineTextAlignment(.center)
                    }
                    if count > 0 && !single {
                        Text(lang.t("عدد ما مُسح: ", "Scanned: ") + String(count)).font(.footnote).foregroundColor(.white.opacity(0.8))
                    }
                }
                .padding(18)
            }
        }
    }

    private func received(_ code: String) {
        if code == lastCode && Date().timeIntervalSince(lastAt) < 4 {
            round += 1
            return
        }
        lastCode = code
        lastAt = Date()
        busy = true
        Task {
            let text = await handle(code)
            line = text
            count += 1
            busy = false
            if single {
                dismiss()
                return
            }
            try? await Task.sleep(nanoseconds: 1_300_000_000)
            round += 1
        }
    }
}
