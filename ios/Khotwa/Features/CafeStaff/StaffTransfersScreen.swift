import SwiftUI
import PDFKit

/// «الحوالات»: bank transfers parents report, waiting for the cafeteria to check them against the bank and approve (which adds the credit).
struct StaffTransfersScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @State private var filter = "pending"
    @State private var open: StaffTransfer?

    private var rows: [StaffTransfer] {
        filter == "all" ? store.transfers : store.transfers.filter { $0.status == filter }
    }

    private var waitingLabel: String {
        let word: String = lang.t("بانتظار المراجعة", "Waiting")
        return word + " (" + String(store.pendingTransfers.count) + ")"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Picker("", selection: $filter) {
                    Text(waitingLabel).tag("pending")
                    Text(lang.t("المعتمدة", "Approved")).tag("approved")
                    Text(lang.t("المرفوضة", "Rejected")).tag("rejected")
                    Text(lang.t("الكل", "All")).tag("all")
                }
                .pickerStyle(.segmented)
                if rows.isEmpty {
                    EmptyState(icon: "banknote", title: filter == "pending" ? lang.t("لا توجد حوالات بانتظار المراجعة", "No transfers are waiting") : lang.t("لا توجد حوالات", "No transfers"))
                }
                ForEach(rows) { transfer in
                    Button { open = transfer } label: { TransferLine(transfer: transfer, name: store.studentName(for: transfer)) }
                        .buttonStyle(.plain)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .task { await store.loadBalances() }
        .refreshable { await store.load(); await store.loadBalances() }
        .sheet(item: $open) { transfer in
            TransferReviewSheet(store: store, transfer: transfer).environmentObject(lang)
        }
    }
}

private struct TransferLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let transfer: StaffTransfer
    let name: String?

    var body: some View {
        let day: String = DateText.medium(DateText.riyadhDay(fromISO: transfer.createdAt), lang.language)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(Money.text(transfer.amountMinor, lang)).font(.title3.weight(.bold))
                Spacer()
                Pill(text: TransferStyle.label(transfer.status, lang), tone: TransferStyle.tone(transfer.status))
            }
            if let name = name { Label(name, systemImage: "person.fill").font(.subheadline) }
            HStack {
                Text(transfer.bankReference ?? "").font(.footnote).foregroundColor(.secondary).monospacedDigit()
                Spacer()
                Text(day).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }
}

private struct TransferReviewSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    let transfer: StaffTransfer
    @State private var note = ""
    @State private var file: (Data, String)?
    @State private var loadingFile = false
    @State private var fileProblem = false
    @State private var asking: Bool?

    private var pending: Bool { transfer.status == "pending" }

    private var referenceText: String {
        let label: String = lang.t("رقم العملية البنكية", "Bank reference")
        let value: String = transfer.bankReference ?? ""
        return label + ": " + value
    }

    private var askTitle: String {
        if asking == true { return lang.t("اعتماد الحوالة؟ سيُضاف المبلغ إلى رصيد الطالب.", "Approve? The amount is added to the student's balance.") }
        return lang.t("رفض الحوالة؟", "Reject this transfer?")
    }


    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(Money.text(transfer.amountMinor, lang)).font(.largeTitle.weight(.bold))
                        if let name = store.studentName(for: transfer) { Label(name, systemImage: "person.fill") }
                        Text(referenceText).font(.subheadline).foregroundColor(.secondary)
                        Pill(text: TransferStyle.label(transfer.status, lang), tone: TransferStyle.tone(transfer.status))
                        if let reviewed = transfer.reviewNote, !reviewed.isEmpty { Text(reviewed).font(.footnote).foregroundColor(.secondary) }
                    }
                    .card()

                    receiptBlock

                    if pending {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(lang.t("تأكد من وصول المبلغ في كشف البنك قبل الاعتماد.", "Check that the amount is in the bank statement before approving.")).font(.footnote).foregroundColor(.secondary)
                            TextField(lang.t("ملاحظة (اختياري)", "Note (optional)"), text: $note, axis: .vertical)
                                .lineLimit(1...3)
                                .padding(12)
                                .background(Brand.page)
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                            Button(lang.t("اعتماد وإضافة الرصيد", "Approve and add the credit")) { asking = true }
                                .buttonStyle(PrimaryButtonStyle())
                                .disabled(store.busy)
                            Button(lang.t("رفض", "Reject")) { asking = false }
                                .buttonStyle(SoftButtonStyle(tone: .red))
                                .disabled(store.busy)
                        }
                        .card()
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("مراجعة الحوالة", "Review the transfer"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .task { await loadFile() }
            .confirmationDialog(askTitle, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible, presenting: asking) { approve in
                Button(approve ? lang.t("اعتماد", "Approve") : lang.t("رفض", "Reject"), role: approve ? nil : .destructive) {
                    Task { if await store.review(transfer, approve: approve, note: note) { dismiss() } }
                }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }

    @ViewBuilder private var receiptBlock: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(lang.t("إيصال ولي الأمر", "The parent's receipt")).font(.headline)
            if loadingFile {
                ProgressView().frame(maxWidth: .infinity)
            } else if let file = file {
                if file.1.contains("pdf") {
                    PDFPreview(data: file.0).frame(height: 360).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else if let image = UIImage(data: file.0) {
                    Image(uiImage: image).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
            } else {
                Text(fileProblem ? lang.t("تعذر تحميل الإيصال.", "The receipt could not be loaded.") : lang.t("لم يرفق ولي الأمر إيصالًا.", "The parent attached no receipt."))
                    .font(.subheadline).foregroundColor(.secondary)
            }
        }
        .card()
    }

    private func loadFile() async {
        loadingFile = true
        defer { loadingFile = false }
        if let loaded = await store.receiptFile(transfer) { file = loaded } else { fileProblem = true }
    }
}
