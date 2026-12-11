import SwiftUI
import AVFoundation
import UIKit

/// Why the camera could not start.
enum ScannerProblem: Equatable {
    case denied
    case unavailable
}

/// The camera, reading one QR code (or product barcode) and handing its text over once.
struct CodeScannerView: UIViewControllerRepresentable {
    var types: [AVMetadataObject.ObjectType] = [.qr]
    let onCode: (String) -> Void
    let onProblem: (ScannerProblem) -> Void

    func makeUIViewController(context: Context) -> ScannerController {
        let controller = ScannerController()
        controller.types = types
        controller.onCode = onCode
        controller.onProblem = onProblem
        return controller
    }

    func updateUIViewController(_ controller: ScannerController, context: Context) {}
}

final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var types: [AVMetadataObject.ObjectType] = [.qr]
    var onCode: (String) -> Void = { _ in }
    var onProblem: (ScannerProblem) -> Void = { _ in }

    private let session = AVCaptureSession()
    private var preview: AVCaptureVideoPreviewLayer?
    private var finished = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            start()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    if granted { self?.start() } else { self?.onProblem(.denied) }
                }
            }
        default:
            onProblem(.denied)
        }
    }

    private func start() {
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            onProblem(.unavailable)
            return
        }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else {
            onProblem(.unavailable)
            return
        }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        output.metadataObjectTypes = types.filter { output.availableMetadataObjectTypes.contains($0) }
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.addSublayer(layer)
        preview = layer
        let running = session
        DispatchQueue.global(qos: .userInitiated).async { running.startRunning() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if session.isRunning { session.stopRunning() }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard !finished,
              let object = objects.compactMap({ $0 as? AVMetadataMachineReadableCodeObject }).first,
              let value = object.stringValue, !value.isEmpty else { return }
        finished = true
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        session.stopRunning()
        onCode(value)
    }
}

/// The scanner as a full-screen sheet: the camera, a frame to aim with, and a way out.
struct ScannerSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    var title: String
    var types: [AVMetadataObject.ObjectType] = [.qr]
    let onCode: (String) -> Void
    @State private var problem: ScannerProblem?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if problem == nil {
                CodeScannerView(types: types, onCode: { code in
                    dismiss()
                    onCode(code)
                }, onProblem: { problem = $0 })
                .ignoresSafeArea()
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .stroke(Color.white.opacity(0.9), lineWidth: 3)
                    .frame(width: 250, height: 250)
                    .accessibilityHidden(true)
            } else {
                VStack(spacing: 14) {
                    Image(systemName: "camera.fill").font(.largeTitle).foregroundColor(.white)
                    Text(problem == .denied
                         ? lang.t("الكاميرا غير مسموحة لتطبيق خطوة. فعّلها من الإعدادات، أو اكتب الرمز يدويًا.", "The camera is not allowed for Khotwa. Turn it on in Settings, or type the code by hand.")
                         : lang.t("لا تتوفر كاميرا على هذا الجهاز. اكتب الرمز يدويًا.", "This device has no camera. Type the code by hand."))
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
                    Button(lang.t("إغلاق", "Close")) { dismiss() }
                        .font(.headline)
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.white.opacity(0.2))
                        .clipShape(Capsule())
                }
                .padding(18)
                Spacer()
            }
        }
    }
}
