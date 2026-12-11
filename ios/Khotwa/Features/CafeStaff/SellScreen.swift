import SwiftUI

/// «البيع»: the till. Scan the student's card (or type the code under it), see who it is, pick the products, confirm.
struct SellScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @State private var scanning = false
    @State private var typed = ""
    @State private var confirming = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let done = store.receipt {
                    ReceiptCard(done: done) { store.newSale() }
                } else if let found = store.lookup {
                    StudentCard(found: found, cancel: { store.newSale() })
                    if found.absentToday {
                        AlertStrip(text: lang.t("سجل الحضور يظهر غياب الطالب اليوم، لذلك لا يمكن البيع له.", "Today's attendance shows the student absent, so a sale is not possible."), icon: "xmark.octagon.fill", tone: .red)
                    }
                    ProductPicker(store: store, found: found)
                } else {
                    TillScanPanel(store: store, scanning: $scanning, typed: $typed)
                }
            }
            .padding(18)
            .padding(.bottom, store.lookup != nil && store.receipt == nil ? 90 : 0)
        }
        .background(Brand.page.ignoresSafeArea())
        .safeAreaInset(edge: .bottom) {
            if let found = store.lookup, store.receipt == nil, store.cartCount > 0 {
                CheckoutBar(store: store, found: found) { confirming = true }
            }
        }
        .sheet(isPresented: $scanning) {
            ScannerSheet(title: lang.t("امسح بطاقة الطالب", "Scan the student's card")) { code in
                Task { await store.findStudent(code) }
            }
            .environmentObject(lang)
        }
        .confirmationDialog(confirmTitle, isPresented: $confirming, titleVisibility: .visible) {
            Button(lang.t("تأكيد البيع", "Confirm the sale")) { Task { await store.confirmPurchase() } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        }
    }

    private var confirmTitle: String {
        let total: String = Money.text(store.cartTotal, lang)
        let name: String = store.lookup?.student.name ?? ""
        let start: String = lang.t("خصم ", "Charge ")
        let middle: String = lang.t(" من حساب ", " to ")
        return start + total + middle + name
    }
}

private struct TillScanPanel: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @Binding var scanning: Bool
    @Binding var typed: String

    var body: some View {
        VStack(spacing: 16) {
            VStack(spacing: 12) {
                Image(systemName: "qrcode.viewfinder").font(.system(size: 64)).foregroundColor(Brand.solid)
                Text(lang.t("امسح بطاقة الطالب", "Scan the student's card")).font(.title3.weight(.bold))
                Text(lang.t("اطلب من الطالب إظهار رمز QR من حساب ولي الأمر.", "Ask the student to show the QR code from the parent's account."))
                    .font(.subheadline).foregroundColor(.secondary).multilineTextAlignment(.center)
                Button {
                    scanning = true
                } label: {
                    Label(lang.t("فتح الكاميرا", "Open the camera"), systemImage: "camera.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(store.busy)
            }
            .card()

            VStack(alignment: .leading, spacing: 10) {
                Text(lang.t("أو اكتب الرمز يدويًا", "Or type the code by hand")).font(.subheadline.weight(.semibold))
                TextField(lang.t("الصق نص الرمز هنا", "Paste the code text here"), text: $typed)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .padding(12)
                    .background(Brand.page)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                Button {
                    let code = typed
                    Task { await store.findStudent(code) }
                } label: {
                    if store.busy { ProgressView() } else { Text(lang.t("بحث", "Look up")) }
                }
                .buttonStyle(SoftButtonStyle())
                .disabled(typed.trimmed.isEmpty || store.busy)
            }
            .card()
        }
    }
}

private struct StudentCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let found: CardLookup
    let cancel: () -> Void

    var body: some View {
        let grade: String = [found.student.grade ?? "", found.student.classroom ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
        // The server says «unknown» when attendance has not been taken yet today.
        let status: String = found.attendanceStatus == "unknown" ? "unmarked" : found.attendanceStatus
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(found.student.name).font(.title3.weight(.bold))
                    if !grade.isEmpty { Text(grade).font(.subheadline).foregroundColor(.secondary) }
                }
                Spacer()
                Pill(text: AttendanceStyle.label(status, lang), tone: AttendanceStyle.tone(status), icon: AttendanceStyle.icon(status))
            }
            HStack(spacing: 10) {
                StatTile(value: Money.text(found.balanceMinor, lang), label: lang.t("الرصيد", "Balance"), tone: found.balanceMinor > 0 ? .green : .red)
                StatTile(value: Money.text(found.leftToday, lang), label: lang.t("المتبقي من حد اليوم", "Left of today's limit"), tone: .blue)
            }
            Button(lang.t("إلغاء وبيع لطالب آخر", "Cancel and serve someone else"), action: cancel)
                .buttonStyle(SoftButtonStyle(tone: .slate))
        }
        .card()
    }
}

private struct ProductGroup: Identifiable {
    let category: String
    let items: [StaffMenuItem]
    var id: String { category }
}

private struct ProductPicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    let found: CardLookup

    private var groups: [ProductGroup] {
        let items = store.sellable
        var order: [String] = []
        for item in items where !order.contains(item.category) { order.append(item.category) }
        return order.map { category in ProductGroup(category: category, items: items.filter { $0.category == category }) }
    }

    var body: some View {
        if store.sellable.isEmpty {
            EmptyState(
                icon: "cup.and.saucer",
                title: lang.t("لا توجد منتجات متاحة لهذا الطالب", "No products are available for this student"),
                message: lang.t("قد يكون ولي الأمر قد حدّد منتجات معينة، أو أن القائمة فارغة.", "The parent may have limited the products, or the menu may be empty.")
            )
        } else {
            ForEach(groups) { group in
                VStack(alignment: .leading, spacing: 8) {
                    SectionHeader(title: FushatiCategory.label(group.category, lang))
                    ForEach(group.items) { item in
                        ProductRow(item: item, quantity: store.cart[item.id] ?? 0, locked: found.absentToday) { store.setQuantity(item, $0) }
                    }
                }
            }
        }
    }
}

private struct ProductRow: View {
    @EnvironmentObject private var lang: LanguageStore
    let item: StaffMenuItem
    let quantity: Int
    let locked: Bool
    let change: (Int) -> Void

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.name).font(.body.weight(.semibold))
                HStack(spacing: 6) {
                    Text(Money.text(item.priceMinor, lang)).font(.subheadline).foregroundColor(.secondary)
                    if item.stockState == "low" { Pill(text: lang.t("كمية قليلة", "Low stock"), tone: .amber) }
                    if item.stockState == "out" { Pill(text: lang.t("نفد", "Out"), tone: .red) }
                }
            }
            Spacer()
            if quantity > 0 {
                Button { change(quantity - 1) } label: { Image(systemName: "minus.circle.fill").font(.title2).foregroundColor(Brand.solid) }
                    .accessibilityLabel(lang.t("إنقاص", "Fewer"))
                Text(String(quantity)).font(.headline).monospacedDigit().frame(minWidth: 24)
            }
            Button { change(quantity + 1) } label: { Image(systemName: "plus.circle.fill").font(.title2).foregroundColor(Brand.solid) }
                .accessibilityLabel(lang.t("إضافة", "Add"))
                .disabled(locked || item.stockState == "out")
        }
        .buttonStyle(.plain)
        .card()
    }
}

private struct CheckoutBar: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    let found: CardLookup
    let confirm: () -> Void

    private var short: Bool { store.cartTotal > found.balanceMinor }

    private var buttonText: String {
        let word: String = lang.t("بيع", "Sell")
        let total: String = Money.text(store.cartTotal, lang)
        return word + " · " + total
    }

    var body: some View {
        VStack(spacing: 8) {
            if short {
                Text(lang.t("الرصيد لا يكفي لهذه الطلبية.", "The balance is not enough for this order.")).font(.footnote).foregroundColor(Tone.red.ink)
            }
            Button(action: confirm) {
                HStack {
                    if store.busy { ProgressView().tint(.white) }
                    Text(buttonText)
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(store.busy || found.absentToday || short)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial)
    }
}

private struct ReceiptCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let done: PurchaseDone
    let next: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 60)).foregroundColor(Tone.green.ink)
            Text(done.duplicate == true ? lang.t("سبق تسجيل هذه العملية", "This sale was already recorded") : lang.t("تمت العملية", "Sale complete")).font(.title3.weight(.bold))
            HStack(spacing: 10) {
                StatTile(value: Money.text(done.totalMinor, lang), label: lang.t("المبلغ المخصوم", "Charged"), tone: .green)
                StatTile(value: Money.text(done.balanceMinor, lang), label: lang.t("الرصيد المتبقي", "Balance left"), tone: .blue)
            }
            Button(lang.t("عملية جديدة", "New sale"), action: next).buttonStyle(PrimaryButtonStyle())
        }
        .card()
    }
}
