import SwiftUI

/// «الاشتراك»: the cafeteria administrator's own subscription, to read. Nothing here is blocked by a lapsed subscription (the website only warns).
/// Sending a payment (a bank transfer with its receipt) and the prices and bank account are on the website.
struct CafeSubscriptionScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var admin: CafeAdminStore

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                content
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الاشتراك", "Subscription"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await admin.loadSubscription() }
        .refreshable { await admin.loadSubscription() }
    }

    @ViewBuilder private var content: some View {
        if let message = admin.loadError, admin.subscription == nil {
            LoadFailure(message: message) { Task { await admin.loadSubscription() } }
        } else if let info = admin.subscription {
            if !info.enabled {
                EmptyState(icon: "creditcard", title: lang.t("الاشتراكات غير مفعّلة", "Subscriptions are off"), message: lang.t("لا يوجد ما يُدفع الآن.", "Nothing is due right now."))
            } else {
                if let status = info.status { statusCard(status) }
                SectionHeader(title: lang.t("المدفوعات", "Payments"))
                if (info.payments ?? []).isEmpty {
                    Text(lang.t("لا توجد مدفوعات مسجّلة.", "No payments yet.")).font(.subheadline).foregroundColor(.secondary)
                }
                ForEach(info.payments ?? []) { payment in paymentLine(payment) }
                Text(lang.t("لإرسال دفعة جديدة (حوالة بنكية مع صورة الإيصال) افتح موقع خطوة.", "To send a new payment (a bank transfer with its receipt) open the website.")).font(.footnote).foregroundColor(.secondary)
            }
        } else {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
        }
    }

    private func statusCard(_ status: SubscriptionState) -> some View {
        let tone = SubscriptionText.tone(status.state)
        return VStack(alignment: .leading, spacing: 8) {
            Pill(text: SubscriptionText.state(status.state, lang), tone: tone, icon: "creditcard.fill")
            if let until = status.paidUntil, !until.isEmpty {
                Text(lang.t("مغطى حتى ", "Covered until ") + DateText.long(until, lang.language)).font(.title3.weight(.bold))
            }
            if let left = status.daysLeft {
                Text(lang.t("متبقٍ \(left) يومًا", "\(left) day(s) left")).font(.subheadline).foregroundColor(.secondary)
            }
            if let over = status.daysOver, let grace = status.graceLeft {
                Text(lang.t("انتهى منذ \(over) يومًا، وبقي من فترة السماح \(grace) يومًا.", "Ended \(over) day(s) ago; \(grace) grace day(s) left.")).font(.subheadline).foregroundColor(.secondary)
            } else if let over = status.daysOver {
                Text(lang.t("انتهى منذ \(over) يومًا.", "Ended \(over) day(s) ago.")).font(.subheadline).foregroundColor(.secondary)
            }
        }
        .card()
    }

    private func paymentLine(_ payment: SubscriptionPayment) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(Money.text(payment.amountMinor ?? 0, lang)).font(.body.weight(.semibold))
                Spacer()
                Pill(text: SubscriptionText.payment(payment.status, lang), tone: SubscriptionText.paymentTone(payment.status))
            }
            if let start = payment.periodStart, let end = payment.periodEnd, !start.isEmpty, !end.isEmpty {
                Text(DateText.medium(start, lang.language) + " → " + DateText.medium(end, lang.language)).font(.footnote).foregroundColor(.secondary)
            }
            if let note = payment.reviewNote, !note.isEmpty {
                Text(note).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }
}
