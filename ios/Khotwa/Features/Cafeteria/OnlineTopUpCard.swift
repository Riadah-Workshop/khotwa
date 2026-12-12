import SwiftUI
import SafariServices

/// «Pay online»: the amount, then the payment provider's own page in a sheet (mada, Apple Pay, STC Pay, cards). The app never sees card details;
/// the wallet is credited by the server once the provider confirms. When the sheet is closed the app asks the server what happened.
struct OnlineTopUpCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    let config: OnlineTopupConfig
    @ObservedObject var cafe: CafeStore

    @State private var amount = "50"

    private let amounts = [20, 50, 100, 200, 500]

    private var minor: Int? { OnlinePayments.minor(from: amount) }

    private var canPay: Bool {
        guard record.cafeteria.isActive, !cafe.busy, !cafe.checking, let value = minor else { return false }
        return value >= config.minMinor && value <= config.maxMinor
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label(lang.t("الدفع الإلكتروني", "Pay online"), systemImage: "creditcard.fill").font(.headline).foregroundColor(Tone.green.ink)
            Text(lang.t("ادفع بمدى أو Apple Pay أو STC Pay أو بطاقة، ويُضاف الرصيد تلقائيًا بعد تأكيد الدفع.", "Pay with mada, Apple Pay, STC Pay or a card. The credit is added automatically once the payment is confirmed.")).font(.footnote).foregroundColor(.secondary)
            if config.isTest {
                AlertStrip(text: lang.t("وضع تجريبي: لا يُخصم أي مبلغ حقيقي.", "Test mode: no real money is charged."), icon: "exclamationmark.triangle.fill", tone: .amber)
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(lang.t("المبلغ (ر.س)", "Amount (SAR)")).font(.subheadline.weight(.semibold))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(amounts.filter { $0 * 100 >= config.minMinor && $0 * 100 <= config.maxMinor }, id: \.self) { value in
                            Button("\(value)") { amount = String(value) }.buttonStyle(SoftButtonStyle(tone: amount == String(value) ? .green : .slate))
                        }
                    }
                }
                TextField("50", text: $amount)
                    .keyboardType(.decimalPad)
                    .textFieldStyle(.roundedBorder)
                    .environment(\.layoutDirection, .leftToRight)
                Text(lang.t("من \(config.minMinor / 100) إلى \(config.maxMinor / 100) ريال في المرة الواحدة.", "From \(config.minMinor / 100) to \(config.maxMinor / 100) SAR each time.")).font(.caption).foregroundColor(.secondary)
            }
            Button {
                if let value = minor { Task { await cafe.startOnlinePayment(record, minor: value) } }
            } label: {
                if cafe.busy || cafe.checking { ProgressView().tint(.white) } else { Label(lang.t("ادفع الآن", "Pay now"), systemImage: "creditcard.fill") }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canPay)
            if cafe.checking {
                Label(lang.t("نتحقق من عملية الدفع…", "Checking your payment…"), systemImage: "clock.fill").font(.footnote).foregroundColor(Tone.blue.ink)
            }
            Label(lang.t("تتم عملية الدفع في صفحة مزوّد الدفع الآمنة. لا يرى التطبيق بيانات بطاقتك.", "The payment happens on the provider's secure page. The app never sees your card details."), systemImage: "lock.shield.fill").font(.footnote).foregroundColor(.secondary)
            if !cafe.onlinePayments.isEmpty {
                VStack(spacing: 0) {
                    ForEach(cafe.onlinePayments.prefix(5)) { payment in
                        HStack {
                            Text(Money.text(payment.amountMinor, lang)).font(.subheadline.weight(.semibold))
                            Spacer(minLength: 12)
                            Pill(text: lang.language.isArabic ? payment.text.ar : payment.text.en, tone: OnlinePayments.tone(payment.status), icon: OnlinePayments.icon(payment.status))
                        }
                        .padding(.vertical, 8)
                        if payment.id != cafe.onlinePayments.prefix(5).last?.id { Divider() }
                    }
                }
            }
        }
        .card()
        .sheet(item: $cafe.checkout, onDismiss: { Task { await cafe.finishCheckout(record) } }) { page in
            SafariPage(url: page.url).ignoresSafeArea()
        }
    }
}

/// The provider's page in Safari's own sheet: it has its own cookies and keeps the address visible, so the parent can see where the card is typed.
struct SafariPage: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
