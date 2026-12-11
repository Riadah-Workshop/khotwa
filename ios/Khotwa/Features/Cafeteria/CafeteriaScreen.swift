import SwiftUI

enum CafeSection: Hashable {
    case topUp, statement, rules, card
}

/// «المقصف»: the chosen child's cafeteria wallet (Fushati): balance, daily limit, adding credit, statement, rules and the QR card.
struct CafeteriaScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: ParentStore
    @ObservedObject var cafe: CafeStore
    @Binding var section: CafeSection
    /// Only used when the child has a wallet in more than one cafeteria.
    @State private var chosenCafeteria = ""

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    content
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("المقصف", "Cafeteria"))
            .navigationBarTitleDisplayMode(.inline)
            .refreshable {
                await cafe.loadRecords()
                if let record = record { await cafe.loadDetails(record) }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { cafe.actionError != nil }, set: { if !$0 { cafe.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(cafe.actionError ?? "")
            }
        }
        .task(id: record?.id ?? "") {
            cafe.clearDetails()
            if let record = record { await cafe.loadDetails(record) }
        }
        .onChange(of: section) { _ in cafe.notice = nil }
    }

    private func alertText(_ alert: CafeAlert) -> String {
        let start: String = lang.t("رُفضت محاولة شراء بالبطاقة يوم ", "A purchase with the card was declined on ")
        let end: String = lang.t(" لأن سجل الحضور يظهر غياب الطالب.", " because the attendance record shows the student absent.")
        return start + alert.dayKey + end
    }

    private var wallets: [CafeRecord] { cafe.records(for: store.selected) }

    private var record: CafeRecord? {
        wallets.first(where: { $0.cafeteria.id == chosenCafeteria }) ?? wallets.first
    }

    @ViewBuilder private var content: some View {
        if store.status == nil {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
        } else if store.children.isEmpty {
            EmptyState(icon: "person.crop.circle.badge.questionmark", title: lang.t("لا يوجد أبناء مرتبطون بهذا الرقم", "No children are linked to this number"))
        } else {
            ChildSwitcher(store: store)
            if let message = cafe.loadError, !cafe.loaded {
                LoadFailure(message: message) { Task { await cafe.loadRecords() } }
            } else if !cafe.loaded {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
            } else if wallets.isEmpty {
                EmptyState(
                    icon: "cup.and.saucer",
                    title: lang.t("لم يتم تفعيل مقصف فسحتي لهذه المدرسة بعد", "Fushati is not available at this school yet"),
                    message: lang.t("عند تفعيله ستظهر هنا محفظة ابنك وطريقة شحن الرصيد.", "When it is switched on, your child's wallet and how to add credit appear here.")
                )
            } else if let record = record {
                if let notice = cafe.notice {
                    AlertStrip(text: notice, icon: "checkmark.circle.fill", tone: .green)
                }
                if wallets.count > 1 {
                    Picker(lang.t("المقصف", "Cafeteria"), selection: Binding(get: { record.cafeteria.id }, set: { chosenCafeteria = $0 })) {
                        ForEach(wallets) { wallet in Text(wallet.cafeteria.name).tag(wallet.cafeteria.id) }
                    }
                    .pickerStyle(.segmented)
                }
                ForEach(cafe.history?.alerts ?? []) { alert in
                    AlertStrip(text: alertText(alert), icon: "shield.lefthalf.filled", tone: .red)
                }
                if !record.cafeteria.isActive {
                    AlertStrip(text: lang.t("هذا المقصف موقوف حاليًا. الرصيد والسجل للمراجعة فقط.", "This cafeteria is switched off. Balance and history are for review only."), icon: "pause.circle.fill", tone: .amber)
                }
                WalletHero(record: record, pending: cafe.history?.transfers.filter { $0.status == "pending" }.count ?? 0)
                QuickLimitCard(record: record, cafe: cafe)
                Picker("", selection: $section) {
                    Text(lang.t("شحن", "Add credit")).tag(CafeSection.topUp)
                    Text(lang.t("الكشف", "Statement")).tag(CafeSection.statement)
                    Text(lang.t("الحدود", "Rules")).tag(CafeSection.rules)
                    Text(lang.t("البطاقة", "Card")).tag(CafeSection.card)
                }
                .pickerStyle(.segmented)
                switch section {
                case .topUp: TopUpSection(record: record, cafe: cafe)
                case .statement: StatementSection(record: record, cafe: cafe)
                case .rules: RulesSection(record: record, cafe: cafe).id(record.id)
                case .card: CardSection(record: record, cafe: cafe)
                }
            }
        }
    }
}

/// The balance, big, with today's and this month's spending.
struct WalletHero: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    let pending: Int

    var body: some View {
        HeroPanel {
            HStack {
                Label(record.cafeteria.name, systemImage: "cup.and.saucer.fill").font(.subheadline.weight(.semibold))
                Spacer()
                if !record.purchasesAllowed { Pill(text: lang.t("الشراء موقوف", "Purchases off"), tone: .amber, icon: "pause.fill") }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(lang.t("الرصيد الحالي", "Current balance")).font(.footnote).opacity(0.85)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(Money.amount(record.balanceMinor)).font(.system(size: 44, weight: .bold, design: .rounded)).monospacedDigit()
                    Text(lang.t("ر.س", "SAR")).font(.headline).opacity(0.9)
                }
            }
            HStack(spacing: 8) {
                fact(lang.t("صُرف اليوم", "Spent today"), Money.text(record.todaySpentMinor, lang))
                fact(lang.t("هذا الشهر", "This month"), Money.text(record.monthSpentMinor, lang))
            }
            if pending > 0 {
                Label(lang.t("\(pending) حوالة قيد المراجعة", "\(pending) transfer(s) in review"), systemImage: "hourglass").font(.footnote.weight(.semibold))
            }
        }
    }

    private func fact(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption).opacity(0.85)
            Text(value).font(.subheadline.weight(.bold)).monospacedDigit()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Color.white.opacity(0.14))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// The daily limit, one tap away: minus and plus, a few common amounts, and one Save. Only the daily limit is sent.
struct QuickLimitCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let record: CafeRecord
    @ObservedObject var cafe: CafeStore
    @State private var text = ""

    private var parsed: Double? { Money.parseRiyals(text) }
    private var current: Double { Double(record.dailyLimitMinor) / 100 }
    private var dirty: Bool { parsed != nil && (parsed ?? 0) != current && (parsed ?? 0) <= Money.maxDailyRiyals }
    private var locked: Bool { !record.cafeteria.isActive || cafe.busy }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Label(lang.t("الحد اليومي", "Daily limit"), systemImage: "gauge.with.dots.needle.50percent").font(.headline).foregroundColor(Tone.violet.ink)
                Spacer()
            }
            Text(lang.t("يتغير فورًا ويبقى كل يوم حتى تغيّره من جديد.", "Changes at once and stays every day until you change it again.")).font(.footnote).foregroundColor(.secondary)
            HStack(spacing: 14) {
                stepButton("minus") { set((parsed ?? current) - 1) }.disabled(locked || (parsed ?? current) <= 0)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    TextField("0", text: $text)
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.center)
                        .font(.system(size: 34, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .frame(minWidth: 70)
                        .disabled(locked)
                    Text(lang.t("ر.س", "SAR")).font(.subheadline.weight(.semibold)).foregroundColor(.secondary)
                }
                .frame(maxWidth: .infinity)
                stepButton("plus") { set((parsed ?? current) + 1) }.disabled(locked || (parsed ?? current) >= Money.maxDailyRiyals)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Money.dailyPresets, id: \.self) { preset in
                        Button("\(preset)") { set(Double(preset)) }
                            .buttonStyle(SoftButtonStyle(tone: parsed == Double(preset) ? .green : .slate))
                            .disabled(locked)
                    }
                }
            }
            if parsed == nil {
                Text(lang.t("اكتب رقمًا صحيحًا مثل 10 أو 7.5", "Enter a valid number like 10 or 7.5")).font(.footnote).foregroundColor(Tone.red.ink)
            } else if (parsed ?? 0) > Money.maxDailyRiyals {
                Text(lang.t("الحد الأقصى 100 ر.س", "The most allowed is SAR 100")).font(.footnote).foregroundColor(Tone.red.ink)
            } else if parsed == 0 {
                Text(lang.t("لن يتمكن من الشراء.", "Purchases will be blocked.")).font(.footnote).foregroundColor(Tone.amber.ink)
            }
            Button {
                Task { _ = await cafe.saveDaily(record, riyals: Money.plain(Int(((parsed ?? 0) * 100).rounded()))) }
            } label: {
                if cafe.busy { ProgressView().tint(.white) } else { Label(dirty ? lang.t("حفظ الحد", "Save limit") : lang.t("الحد محفوظ", "Limit is saved"), systemImage: "checkmark") }
            }
            .buttonStyle(PrimaryButtonStyle(tone: .violet))
            .disabled(locked || !dirty)
        }
        .card()
        .onAppear { text = Money.plain(record.dailyLimitMinor) }
        .onChange(of: record.dailyLimitMinor) { value in text = Money.plain(value) }
    }

    private func set(_ value: Double) {
        let clamped = min(Money.maxDailyRiyals, max(0, (value * 100).rounded() / 100))
        text = Money.plain(Int((clamped * 100).rounded()))
    }

    private func stepButton(_ icon: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.title3.weight(.bold)).frame(width: 48, height: 48)
                .background(Tone.violet.soft).foregroundColor(Tone.violet.ink).clipShape(Circle())
        }
        .buttonStyle(.plain)
    }
}
