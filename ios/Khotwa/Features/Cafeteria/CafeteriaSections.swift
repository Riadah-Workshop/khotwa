import SwiftUI
import PhotosUI
import UniformTypeIdentifiers
import PDFKit
import CoreImage.CIFilterBuiltins

// MARK: Adding credit

/// Step 1: the cafeteria's bank account. Step 2: the picture of the transfer. The parent pays in the bank's own app; nothing is paid in this app.
struct TopUpSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    @ObservedObject var cafe: CafeStore

    @State private var amount = "50"
    @State private var reference = ""
    @State private var picked: PhotosPickerItem?
    @State private var file: FormFile?
    @State private var preview: UIImage?
    @State private var fileName = ""
    @State private var problem: String?
    @State private var copied = false
    @State private var importingPDF = false

    private let amounts = [20, 50, 100, 200, 500]

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let config = cafe.onlineTopup {
                OnlineTopUpCard(record: record, config: config, cafe: cafe)
            }
            bankCard
            receiptCard
        }
        .onChange(of: picked) { item in
            guard let item = item else { return }
            Task { await load(item) }
        }
        .fileImporter(isPresented: $importingPDF, allowedContentTypes: [.pdf]) { result in
            if case .success(let url) = result { loadPDF(url) }
        }
    }

    private var bankCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(lang.t("١. حوّل المبلغ إلى حساب المقصف", "1. Transfer to the cafeteria account"), systemImage: "building.columns.fill").font(.headline).foregroundColor(Tone.blue.ink)
            Text(lang.t("حوّل من تطبيق بنكك ثم ارفع الإيصال في الخطوة التالية.", "Transfer from your bank's app, then upload the receipt in the next step.")).font(.footnote).foregroundColor(.secondary)
            VStack(spacing: 0) {
                fact(lang.t("البنك", "Bank"), record.cafeteria.bankName)
                Divider()
                fact(lang.t("المستفيد", "Beneficiary"), record.cafeteria.beneficiary)
                Divider()
                fact("IBAN", record.cafeteria.iban, ltr: true)
            }
            if let iban = record.cafeteria.iban, !iban.isEmpty {
                Button {
                    UIPasteboard.general.string = iban
                    copied = true
                } label: {
                    Label(copied ? lang.t("تم النسخ", "Copied") : lang.t("نسخ رقم الآيبان", "Copy IBAN"), systemImage: copied ? "checkmark" : "doc.on.doc")
                }
                .buttonStyle(SoftButtonStyle(tone: .blue))
            }
            Label(cafe.onlineTopup != nil ? lang.t("التحويل البنكي يتم مباشرة إلى بنك المقصف، ويراجعه مدير المقصف قبل إضافة الرصيد.", "A bank transfer goes straight to the cafeteria's bank and is checked by the cafeteria administrator before the credit is added.") : lang.t("لا توجد مدفوعات داخل التطبيق: التحويل يتم مباشرة إلى بنك المقصف.", "No payments are made inside the app: the transfer goes straight to the cafeteria's bank."), systemImage: "lock.shield").font(.footnote).foregroundColor(.secondary)
        }
        .card()
    }

    private func fact(_ title: String, _ value: String?, ltr: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.subheadline).foregroundColor(.secondary)
            Spacer(minLength: 12)
            Text((value ?? "").isEmpty ? lang.t("لم يحدد بعد", "Not set yet") : (value ?? ""))
                .font(.subheadline.weight(.semibold))
                .multilineTextAlignment(.trailing)
                .environment(\.layoutDirection, ltr ? .leftToRight : lang.language.layoutDirection)
        }
        .padding(.vertical, 10)
    }

    private var receiptCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(lang.t("٢. ارفع إيصال التحويل", "2. Upload the transfer receipt"), systemImage: "doc.text.image.fill").font(.headline).foregroundColor(Tone.green.ink)
            Text(lang.t("يضاف الرصيد بعد أن يتحقق مدير المقصف من التحويل.", "Credit is added once the cafeteria administrator checks the transfer.")).font(.footnote).foregroundColor(.secondary)

            VStack(alignment: .leading, spacing: 8) {
                Text(lang.t("المبلغ المحوَّل (ر.س)", "Amount transferred (SAR)")).font(.subheadline.weight(.semibold))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(amounts, id: \.self) { value in
                            Button("\(value)") { amount = String(value) }.buttonStyle(SoftButtonStyle(tone: amount == String(value) ? .green : .slate))
                        }
                    }
                }
                TextField("50", text: $amount)
                    .keyboardType(.decimalPad)
                    .textFieldStyle(.roundedBorder)
                    .environment(\.layoutDirection, .leftToRight)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(lang.t("رقم مرجع الحوالة", "Bank reference number")).font(.subheadline.weight(.semibold))
                TextField(lang.t("كما يظهر في إيصال البنك", "As shown on the bank receipt"), text: $reference)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .environment(\.layoutDirection, .leftToRight)
            }
            VStack(alignment: .leading, spacing: 10) {
                Text(lang.t("صورة الإيصال", "Receipt picture")).font(.subheadline.weight(.semibold))
                if let preview = preview {
                    Image(uiImage: preview).resizable().scaledToFit().frame(maxHeight: 220).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else if file != nil {
                    Label(fileName, systemImage: "doc.richtext").font(.subheadline)
                }
                HStack(spacing: 10) {
                    PhotosPicker(selection: $picked, matching: .images) {
                        Label(file == nil ? lang.t("اختر لقطة الشاشة", "Choose the screenshot") : lang.t("تغيير الصورة", "Change picture"), systemImage: "photo.on.rectangle")
                    }
                    .buttonStyle(SoftButtonStyle(tone: .blue))
                    Button {
                        importingPDF = true
                    } label: {
                        Label("PDF", systemImage: "doc")
                    }
                    .buttonStyle(SoftButtonStyle(tone: .slate))
                    if file != nil {
                        Button(lang.t("إزالة", "Remove")) { clearFile() }.buttonStyle(SoftButtonStyle(tone: .red))
                    }
                }
                Text(lang.t("صورة أو ملف PDF حتى 4 ميجابايت.", "A picture or PDF up to 4 MB.")).font(.caption).foregroundColor(.secondary)
            }
            if let problem = problem {
                Text(problem).font(.footnote).foregroundColor(Tone.red.ink)
            }
            Button {
                Task { await send() }
            } label: {
                if cafe.busy { ProgressView().tint(.white) } else { Label(lang.t("إرسال الإيصال", "Send the receipt"), systemImage: "paperplane.fill") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canSend)
            if !record.cafeteria.isActive {
                Text(lang.t("المقصف موقوف حاليًا.", "The cafeteria is switched off.")).font(.footnote).foregroundColor(Tone.amber.ink)
            } else if (record.cafeteria.iban ?? "").isEmpty {
                Text(lang.t("بيانات البنك لم تكتمل بعد. تواصل مع إدارة المقصف.", "The bank details are not complete yet. Contact the cafeteria.")).font(.footnote).foregroundColor(Tone.amber.ink)
            }
        }
        .card()
    }

    private var amountValue: Double? { Money.parseRiyals(amount) }

    private var canSend: Bool {
        guard record.cafeteria.isActive, !(record.cafeteria.iban ?? "").isEmpty, !cafe.busy, file != nil else { return false }
        guard let value = amountValue, value > 0 else { return false }
        let length = reference.trimmed.count
        return length >= 5 && length <= 80
    }

    private func send() async {
        guard let file = file, let value = amountValue else { return }
        problem = nil
        let text = Money.plain(Int((value * 100).rounded()))
        if await cafe.sendReceipt(record, amount: text, reference: reference.trimmed, file: file) {
            clearFile()
            reference = ""
        }
    }

    private func clearFile() {
        file = nil
        preview = nil
        fileName = ""
        picked = nil
        problem = nil
    }

    private func load(_ item: PhotosPickerItem) async {
        problem = nil
        guard let data = try? await item.loadTransferable(type: Data.self), let prepared = ReceiptFile.picture(data) else {
            problem = lang.t("تعذر قراءة الصورة. اختر لقطة شاشة أخرى.", "The picture could not be read. Choose another screenshot.")
            return
        }
        file = prepared
        preview = UIImage(data: prepared.data)
        fileName = prepared.filename
    }

    private func loadPDF(_ url: URL) {
        problem = nil
        let opened = url.startAccessingSecurityScopedResource()
        defer { if opened { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url), ReceiptFile.maxBytes >= data.count else {
            problem = lang.t("الملف كبير جدًا (الحد 4 ميجابايت).", "The file is too large (4 MB at most).")
            return
        }
        file = FormFile(field: "file", filename: "receipt.pdf", mime: "application/pdf", data: data)
        preview = nil
        fileName = url.lastPathComponent
    }
}

/// Makes a receipt picture small enough for the server (4 MB): a screenshot becomes a JPEG at most 2000 points on its long side.
enum ReceiptFile {
    static let maxBytes = 4 * 1024 * 1024

    static func picture(_ data: Data) -> FormFile? {
        guard let image = UIImage(data: data) else { return nil }
        let longSide = max(image.size.width, image.size.height)
        let scale = longSide > 2000 ? 2000 / longSide : 1
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let flattened = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            UIColor.white.setFill()
            UIRectFill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        for quality in [0.82, 0.68, 0.5, 0.35] as [CGFloat] {
            if let jpeg = flattened.jpegData(compressionQuality: quality), jpeg.count <= maxBytes - 200_000 {
                return FormFile(field: "file", filename: "receipt.jpg", mime: "image/jpeg", data: jpeg)
            }
        }
        return nil
    }
}

// MARK: Statement

struct StatementSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    @ObservedObject var cafe: CafeStore
    @State private var viewing: ReceiptDoc?
    @State private var opening = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let history = cafe.history {
                transfers(history.transfers)
                ledger(history.ledger)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            }
        }
        .sheet(item: $viewing) { doc in ReceiptViewer(doc: doc) }
    }

    private func transfers(_ rows: [TransferRow]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(lang.t("الحوالات", "Transfers"), systemImage: "arrow.left.arrow.right.circle.fill").font(.headline).foregroundColor(Tone.blue.ink)
            if rows.isEmpty {
                Text(lang.t("لا توجد حوالات.", "No transfers found.")).font(.subheadline).foregroundColor(.secondary)
            } else {
                ForEach(rows) { row in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Pill(text: TransferStyle.label(row.status, lang), tone: TransferStyle.tone(row.status), icon: TransferStyle.icon(row.status))
                            Spacer()
                            Text(Money.text(row.amountMinor, lang)).font(.subheadline.weight(.bold)).monospacedDigit()
                        }
                        HStack {
                            Text(DateText.medium(DateText.riyadhDay(fromISO: row.createdAt), lang.language)).font(.footnote).foregroundColor(.secondary)
                            if let reference = row.bankReference, !reference.isEmpty {
                                Text("• " + reference).font(.footnote).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
                            }
                            Spacer()
                            Button(lang.t("الإيصال", "Receipt")) { Task { await open(row) } }.buttonStyle(SoftButtonStyle(tone: .blue)).disabled(opening)
                        }
                        if let note = row.reviewNote, !note.isEmpty {
                            Label(note, systemImage: "text.bubble").font(.footnote).foregroundColor(Tone.amber.ink)
                        }
                    }
                    .padding(.vertical, 4)
                    if row.id != rows.last?.id { Divider() }
                }
            }
        }
        .card()
    }

    private func ledger(_ rows: [LedgerEntry]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(lang.t("السجل المالي", "Financial history"), systemImage: "list.bullet.rectangle.fill").font(.headline).foregroundColor(Tone.slate.ink)
            if rows.isEmpty {
                Text(lang.t("لا توجد عمليات شحن أو شراء بعد.", "No transactions recorded yet.")).font(.subheadline).foregroundColor(.secondary)
            } else {
                ForEach(rows) { row in
                    ledgerRow(row)
                    if row.id != rows.last?.id { Divider() }
                }
            }
        }
        .card()
    }

    private func ledgerRow(_ row: LedgerEntry) -> some View {
        let credit = row.amountMinor > 0
        let tone: Tone = credit ? .green : .amber
        let day: String = DateText.medium(DateText.riyadhDay(fromISO: row.createdAt), lang.language)
        let when: String = day + " • " + DateText.clock(fromISO: row.createdAt)
        let sign: String = credit ? "+" : (row.amountMinor < 0 ? "−" : "")
        let figure: String = sign + Money.amount(abs(row.amountMinor))
        return HStack(spacing: 12) {
            Image(systemName: credit ? "plus" : "cart.fill")
                .font(.subheadline.weight(.bold))
                .foregroundColor(tone.ink)
                .frame(width: 34, height: 34)
                .background(tone.soft)
                .clipShape(Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(row.description).font(.subheadline).lineLimit(2)
                Text(when).font(.caption).foregroundColor(.secondary)
            }
            Spacer(minLength: 6)
            Text(figure)
                .font(.subheadline.weight(.bold))
                .monospacedDigit()
                .foregroundColor(credit ? Tone.green.ink : Color.primary)
                .environment(\.layoutDirection, .leftToRight)
        }
    }

    private func open(_ row: TransferRow) async {
        opening = true
        defer { opening = false }
        if let (data, type) = await cafe.receipt(row) {
            viewing = ReceiptDoc(id: row.id, data: data, type: type)
        }
    }
}

enum TransferStyle {
    static func label(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "pending": return lang.t("بانتظار مراجعة البنك", "Awaiting bank verification")
        case "approved": return lang.t("معتمدة", "Approved")
        case "rejected": return lang.t("مرفوضة", "Rejected")
        default: return status
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "pending": return .amber
        case "approved": return .green
        case "rejected": return .red
        default: return .slate
        }
    }

    static func icon(_ status: String) -> String {
        switch status {
        case "approved": return "checkmark"
        case "rejected": return "xmark"
        default: return "clock.fill"
        }
    }
}

/// A receipt the server handed over: a picture or a PDF.
struct ReceiptDoc: Identifiable {
    let id: String
    let data: Data
    let type: String
}

struct ReceiptViewer: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    let doc: ReceiptDoc
    /// The bar's title; the transfer receipt's own when nothing else is said (a notice's attachment uses the same viewer).
    var title: String? = nil

    var body: some View {
        NavigationStack {
            Group {
                if doc.type.contains("pdf") || doc.data.starts(with: Data("%PDF".utf8)) {
                    PDFPreview(data: doc.data)
                } else if let image = UIImage(data: doc.data) {
                    ScrollView([.horizontal, .vertical]) { Image(uiImage: image).resizable().scaledToFit().frame(maxWidth: .infinity) }
                } else {
                    EmptyState(icon: "doc.questionmark", title: lang.t("تعذر عرض الملف", "This file cannot be shown"))
                }
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(title ?? lang.t("إيصال التحويل", "Transfer receipt"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(lang.t("تم", "Done")) { dismiss() } } }
        }
    }
}

struct PDFPreview: UIViewRepresentable {
    let data: Data

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.document = PDFDocument(data: data)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {}
}

// MARK: Rules

/// The spending rules: daily and monthly limits, which products are allowed, and the purchase switch.
struct RulesSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    @ObservedObject var cafe: CafeStore

    @State private var daily = ""
    @State private var monthly = ""
    @State private var purchases = true
    @State private var allowed: Set<String> = []

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 14) {
                Label(lang.t("حدود الصرف", "Spending limits"), systemImage: "slider.horizontal.3").font(.headline).foregroundColor(Tone.violet.ink)
                field(lang.t("الحد اليومي (ر.س)", "Daily limit (SAR)"), $daily, note: nil)
                field(lang.t("الحد الشهري (ر.س)", "Monthly limit (SAR)"), $monthly, note: lang.t("0 تعني بدون حد", "0 means no limit"))
                Toggle(isOn: $purchases) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(lang.t("السماح بالشراء", "Allow purchases")).font(.subheadline.weight(.semibold))
                        Text(lang.t("أوقفه لمنع أي شراء ببطاقة هذا الطالب.", "Turn it off to block every purchase with this student's card.")).font(.footnote).foregroundColor(.secondary)
                    }
                }
                .tint(Brand.solid)
            }
            .card()

            VStack(alignment: .leading, spacing: 10) {
                Label(lang.t("المنتجات المسموحة", "Allowed products"), systemImage: "checklist").font(.headline).foregroundColor(Tone.green.ink)
                Text(allowed.isEmpty
                     ? lang.t("لم تحدد أي منتج، لذلك جميع المنتجات مسموحة.", "Nothing selected, so every product is allowed.")
                     : lang.t("\(allowed.count) منتج محدد، وغيرها غير مسموح.", "\(allowed.count) selected; everything else is blocked."))
                    .font(.footnote).foregroundColor(.secondary)
                if cafe.menu.isEmpty {
                    Text(lang.t("لا توجد منتجات في القائمة بعد.", "There are no products on the menu yet.")).font(.subheadline).foregroundColor(.secondary)
                } else {
                    ForEach(cafe.menu) { item in
                        Toggle(isOn: Binding(get: { allowed.contains(item.id) }, set: { on in if on { allowed.insert(item.id) } else { allowed.remove(item.id) } })) {
                            HStack {
                                Text(item.name).font(.subheadline)
                                Spacer()
                                Text(Money.text(item.priceMinor, lang)).font(.footnote).foregroundColor(.secondary).monospacedDigit()
                            }
                        }
                        .tint(Brand.solid)
                    }
                    if !allowed.isEmpty {
                        Button(lang.t("السماح بكل المنتجات", "Allow every product")) { allowed.removeAll() }.buttonStyle(SoftButtonStyle(tone: .slate))
                    }
                }
            }
            .card()

            Button {
                Task { await save() }
            } label: {
                if cafe.busy { ProgressView().tint(.white) } else { Label(lang.t("حفظ الحدود والخيارات", "Save spending rules"), systemImage: "checkmark") }
            }
            .buttonStyle(PrimaryButtonStyle(tone: .violet))
            .disabled(!canSave)
        }
        .onAppear(perform: fill)
    }

    private func field(_ title: String, _ binding: Binding<String>, note: String?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.subheadline.weight(.semibold))
            TextField("0", text: binding)
                .keyboardType(.decimalPad)
                .textFieldStyle(.roundedBorder)
                .environment(\.layoutDirection, .leftToRight)
            if let note = note { Text(note).font(.caption).foregroundColor(.secondary) }
        }
    }

    private func fill() {
        daily = Money.plain(record.dailyLimitMinor)
        monthly = Money.plain(record.monthlyLimitMinor)
        purchases = record.purchasesAllowed
        allowed = Set(record.allowedItemIds)
    }

    private var canSave: Bool {
        guard record.cafeteria.isActive, !cafe.busy else { return false }
        guard let d = Money.parseRiyals(daily), let m = Money.parseRiyals(monthly) else { return false }
        return d <= Money.maxDailyRiyals && m <= Money.maxMonthlyRiyals
    }

    private func save() async {
        guard let d = Money.parseRiyals(daily), let m = Money.parseRiyals(monthly) else { return }
        let ids = cafe.menu.map { $0.id }.filter { allowed.contains($0) }
        _ = await cafe.saveSettings(record, daily: Money.plain(Int((d * 100).rounded())), monthly: Money.plain(Int((m * 100).rounded())), allowed: ids, purchases: purchases)
    }
}

// MARK: The card

/// The child's permanent cafeteria card as a QR code, and the way to cancel a lost one.
struct CardSection: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    @ObservedObject var cafe: CafeStore
    @State private var confirmRevoke = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 12) {
                Label(lang.t("بطاقة الطالب للمقصف", "Student cafeteria card"), systemImage: "qrcode").font(.headline).foregroundColor(Tone.teal.ink)
                Text(lang.t("رمز QR دائم يقرؤه الكاشير عند الشراء. اعرضه من جوالك أو اطبعه كالبطاقة المدرسية.", "A permanent QR code the cashier scans at the till. Show it from your phone or print it like a school card.")).font(.footnote).foregroundColor(.secondary)
                if let token = cafe.cardToken, let image = QRCode.image(token) {
                    VStack(spacing: 10) {
                        Text(record.studentName).font(.title3.weight(.bold))
                        Text((record.schoolName ?? "") + " — " + record.cafeteria.name).font(.footnote).foregroundColor(.secondary).multilineTextAlignment(.center)
                        Image(uiImage: image)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 240, height: 240)
                            .padding(14)
                            .background(Color.white)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        ShareLink(item: Image(uiImage: image), preview: SharePreview(record.studentName, image: Image(uiImage: image))) {
                            Label(lang.t("مشاركة أو طباعة البطاقة", "Share or print the card"), systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(SoftButtonStyle(tone: .teal))
                    }
                    .frame(maxWidth: .infinity)
                } else {
                    Button {
                        Task { await cafe.showCard(record) }
                    } label: {
                        if cafe.busy { ProgressView().tint(.white) } else { Label(lang.t("عرض البطاقة الدائمة", "Show the permanent card"), systemImage: "qrcode.viewfinder") }
                    }
                    .buttonStyle(PrimaryButtonStyle(tone: .teal))
                    .disabled(cafe.busy || !record.cafeteria.isActive)
                }
            }
            .card()

            VStack(alignment: .leading, spacing: 10) {
                Label(lang.t("فُقدت البطاقة؟", "Lost the card?"), systemImage: "exclamationmark.shield.fill").font(.headline).foregroundColor(Tone.red.ink)
                Text(lang.t("ألغِها وأصدر أخرى، فتتوقف البطاقة القديمة عن العمل فورًا.", "Cancel it and issue a new one; the old card stops working immediately.")).font(.footnote).foregroundColor(.secondary)
                Button(lang.t("إلغاء بطاقة مفقودة", "Cancel a lost card")) { confirmRevoke = true }
                    .buttonStyle(SoftButtonStyle(tone: .red))
                    .disabled(cafe.busy)
            }
            .card()
        }
        .confirmationDialog(lang.t("هل فُقدت البطاقة؟ ستُلغى البطاقة المطبوعة السابقة نهائيًا.", "Lost card? The previously printed card is cancelled for good."), isPresented: $confirmRevoke, titleVisibility: .visible) {
            Button(lang.t("نعم، إلغاء البطاقة", "Yes, cancel the card"), role: .destructive) { Task { _ = await cafe.revokeCard(record) } }
            Button(lang.t("لا", "No"), role: .cancel) {}
        }
    }
}

enum QRCode {
    /// The QR picture of a text (error correction M), sharp when drawn without smoothing.
    static func image(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
        let context = CIContext()
        guard let cg = context.createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
