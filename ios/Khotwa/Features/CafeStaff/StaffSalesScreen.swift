import SwiftUI

/// «المبيعات»: today's and the month's sales of the chosen cafeteria, every student's balance, and the month's CSV.
struct StaffSalesScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @State private var search = ""
    @State private var exported: URL?

    private var today: String { DateText.today() }

    private var visibleBalances: [BalanceRow] {
        let key = search.trimmed.lowercased()
        let rows = store.balances.sorted { $0.studentName < $1.studentName }
        guard !key.isEmpty else { return rows }
        return rows.filter { $0.studentName.lowercased().contains(key) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if store.can("sales_view") { salesBlock }
                if store.can("reports") { exportBlock }
                if store.can("balances_view") { balancesBlock }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .searchable(text: $search, prompt: lang.t("ابحث عن طالب", "Search for a student"))
        .task(id: store.cafe?.id ?? "") { exported = nil; await store.loadBalances() }
        .refreshable { await store.load(); await store.loadBalances() }
    }

    private var salesBlock: some View {
        let day = store.sales(on: today)
        let month = store.sales(inMonthOf: today)
        return VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("المبيعات", "Sales"))
            HStack(spacing: 10) {
                StatTile(value: Money.text(day.total, lang), label: lang.t("مبيعات اليوم", "Today's sales"), tone: .green, icon: "banknote")
                StatTile(value: String(day.count), label: lang.t("عمليات اليوم", "Today's sales (count)"), tone: .blue, icon: "cart")
            }
            HStack(spacing: 10) {
                StatTile(value: Money.text(month.total, lang), label: lang.t("مبيعات الشهر", "This month"), tone: .teal, icon: "calendar")
                StatTile(value: String(month.count), label: lang.t("عمليات الشهر", "This month (count)"), tone: .violet, icon: "number")
            }
        }
    }

    private var exportBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("تقرير الشهر (CSV)", "This month's report (CSV)")).font(.headline)
            if let file = exported {
                ShareLink(item: file) { Label(lang.t("مشاركة الملف", "Share the file"), systemImage: "square.and.arrow.up") }
                    .buttonStyle(PrimaryButtonStyle())
            } else {
                Button {
                    Task {
                        let start: String = String(today.prefix(7)) + "-01"
                        exported = await store.exportSales(from: start, to: today)
                    }
                } label: {
                    if store.busy { ProgressView() } else { Label(lang.t("تجهيز الملف", "Prepare the file"), systemImage: "doc.text") }
                }
                .buttonStyle(SoftButtonStyle())
                .disabled(store.busy)
            }
        }
        .card()
    }

    private var balancesBlock: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("أرصدة الطلاب", "Student balances"), detail: String(visibleBalances.count))
            if !store.balancesLoaded {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 20)
            } else if visibleBalances.isEmpty {
                EmptyState(icon: "person.2", title: lang.t("لا توجد حسابات", "No accounts"))
            }
            ForEach(visibleBalances) { row in BalanceLine(row: row) }
        }
    }
}

private struct BalanceLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let row: BalanceRow

    var body: some View {
        let grade: String = [row.grade, row.classroom].filter { !$0.isEmpty }.joined(separator: " · ")
        let limit: String = lang.t("الحد اليومي ", "Daily limit ") + Money.text(row.dailyLimitMinor, lang)
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 3) {
                Text(row.studentName).font(.body.weight(.semibold))
                if !grade.isEmpty { Text(grade).font(.footnote).foregroundColor(.secondary) }
                Text(limit).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                Text(Money.text(row.balanceMinor, lang)).font(.headline).foregroundColor(row.balanceMinor > 0 ? Tone.green.ink : Tone.red.ink)
                if row.active == 0 { Pill(text: lang.t("الشراء متوقف", "Purchases off"), tone: .slate) }
            }
        }
        .card()
    }
}
