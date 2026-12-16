import SwiftUI
import AVFoundation

/// «القائمة والمخزون»: the products of the chosen cafeteria. An agent who may only propose adds a product that waits for a price;
/// whoever manages the menu also prices, switches, edits and removes; whoever manages stock counts it.
struct StaffMenuScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    @State private var adding = false
    @State private var editing: StaffMenuItem?
    @State private var search = ""

    private var canAdd: Bool { store.can("menu_manage") || store.can("menu_propose") }
    private var canOpen: Bool { store.can("menu_manage") || store.can("inventory_manage") }

    private var shown: [StaffMenuItem] {
        let key = search.trimmed.lowercased()
        guard !key.isEmpty else { return store.menu }
        return store.menu.filter { $0.name.lowercased().contains(key) || ($0.barcode ?? "").contains(key) }
    }

    private var categories: [String] {
        var order: [String] = []
        for item in shown where !order.contains(item.category) { order.append(item.category) }
        return order
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let notice = store.notice {
                    AlertStrip(text: notice, icon: "checkmark.circle.fill", tone: .green)
                }
                if store.can("inventory_view") || store.can("inventory_manage") {
                    NavigationLink {
                        StockDeskScreen(store: store, admin: admin)
                    } label: {
                        AdminRow(icon: "shippingbox.fill", tone: .amber, title: lang.t("مكتب المخزون", "Stock desk"), detail: lang.t("استلام وإرجاع وهدر وجرد", "Receive, return, waste and count"))
                    }
                    .buttonStyle(.plain)
                }
                if shown.isEmpty {
                    EmptyState(icon: "fork.knife", title: lang.t("لا توجد منتجات", "No products"), message: canAdd ? lang.t("أضف أول منتج بزر +.", "Add the first product with +.") : nil)
                }
                ForEach(categories, id: \.self) { category in
                    VStack(alignment: .leading, spacing: 8) {
                        SectionHeader(title: FushatiCategory.label(category, lang))
                        ForEach(shown.filter { $0.category == category }) { item in
                            Button { if canOpen { editing = item } } label: { MenuLine(item: item, showStock: store.can("inventory_view")) }
                                .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .searchable(text: $search, prompt: lang.t("ابحث بالاسم أو الباركود", "Search by name or barcode"))
        .refreshable { await store.load() }
        .toolbar {
            if canAdd {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button { store.notice = nil; adding = true } label: { Image(systemName: "plus.circle.fill") }
                        .accessibilityLabel(lang.t("إضافة منتج", "Add a product"))
                }
            }
        }
        .sheet(isPresented: $adding) { NewProductSheet(store: store).environmentObject(lang) }
        .sheet(item: $editing) { item in ProductEditorSheet(store: store, item: item).environmentObject(lang) }
    }
}

private struct MenuLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let item: StaffMenuItem
    let showStock: Bool

    private var stockText: String {
        let word: String = lang.t("المخزون ", "Stock ")
        return word + String(item.stockQty ?? 0)
    }

    private var stockTone: Tone {
        switch item.stockState {
        case "ok": return .green
        case "low": return .amber
        default: return .red
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.name).font(.body.weight(.semibold))
                Text(item.waitingForPrice ? lang.t("بلا سعر", "No price") : Money.text(item.priceMinor, lang)).font(.subheadline).foregroundColor(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                if item.waitingForPrice {
                    Pill(text: lang.t("بانتظار السعر", "Waiting for a price"), tone: .amber, icon: "hourglass")
                } else if item.active == 0 {
                    Pill(text: lang.t("متوقف", "Off"), tone: .slate)
                } else if item.available == 0 {
                    Pill(text: lang.t("غير متوفر", "Unavailable"), tone: .slate)
                }
                if showStock && item.tracked {
                    Pill(text: stockText, tone: stockTone)
                }
            }
        }
        .card()
    }
}

/// The riyals a person typed, as the text the server wants («7.5»), or nil when it is not a price.
private func priceText(_ typed: String) -> String? {
    guard let value = Money.parseRiyals(typed) else { return nil }
    return Money.plain(Int((value * 100).rounded()))
}

private struct BarcodeField: View {
    @EnvironmentObject private var lang: LanguageStore
    @Binding var barcode: String
    @State private var scanning = false

    var body: some View {
        HStack {
            TextField(lang.t("الباركود (اختياري)", "Barcode (optional)"), text: $barcode)
                .keyboardType(.numbersAndPunctuation)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
            Button { scanning = true } label: { Image(systemName: "barcode.viewfinder") }
                .accessibilityLabel(lang.t("مسح الباركود", "Scan the barcode"))
        }
        .sheet(isPresented: $scanning) {
            ScannerSheet(title: lang.t("امسح باركود المنتج", "Scan the product barcode"), types: [.ean13, .ean8, .upce, .code128, .code39]) { code in barcode = code }
                .environmentObject(lang)
        }
    }
}

private struct NewProductSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    @State private var name = ""
    @State private var category = "وجبات خفيفة"
    @State private var price = ""
    @State private var barcode = ""

    private var manages: Bool { store.can("menu_manage") }
    private var priceOk: Bool { price.trimmed.isEmpty ? !manages : priceText(price) != nil }
    private var canSave: Bool { name.trimmed.count >= 2 && priceOk && !store.busy }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("اسم المنتج", "Product name"), text: $name)
                    Picker(lang.t("التصنيف", "Category"), selection: $category) {
                        ForEach(FushatiCategory.all) { entry in Text(lang.language.isArabic ? entry.ar : entry.en).tag(entry.ar) }
                    }
                    if manages {
                        TextField(lang.t("السعر بالريال", "Price in riyals"), text: $price).keyboardType(.decimalPad)
                    }
                    BarcodeField(barcode: $barcode)
                }
                if !manages {
                    Section { Label(lang.t("سيُرسل المنتج بلا سعر، ويفعّله المدير بعد تسعيره.", "The product is sent without a price; the manager prices and switches it on."), systemImage: "info.circle.fill").font(.footnote) }
                }
            }
            .navigationTitle(lang.t("منتج جديد", "New product"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        Task {
                            let given: String? = manages ? priceText(price) : nil
                            let code: String? = barcode.trimmed.isEmpty ? nil : barcode.trimmed
                            if await store.addProduct(name: name.trimmed, category: category, price: given, barcode: code) { dismiss() }
                        }
                    }
                    .disabled(!canSave)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }
}

private struct ProductEditorSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    let item: StaffMenuItem

    @State private var name = ""
    @State private var category = ""
    @State private var price = ""
    @State private var active = true
    @State private var available = true
    @State private var tracked = false
    @State private var threshold = "5"
    @State private var amount = ""
    @State private var removing = false
    @State private var reason = "receipt"
    @State private var confirmDelete = false
    @State private var loaded = false

    private var manages: Bool { store.can("menu_manage") }
    private var counts: Bool { store.can("inventory_manage") }
    private var priceOk: Bool { priceText(price) != nil }
    /// A product with no price cannot be switched on.
    private var activeOk: Bool { !active || (Money.parseRiyals(price) ?? 0) > 0 }
    private var quantity: Int { Int(amount.trimmed) ?? 0 }
    private var thresholdValue: Int { Int(threshold.trimmed) ?? 5 }

    var body: some View {
        NavigationStack {
            Form {
                if manages {
                    Section(lang.t("المنتج", "Product")) {
                        TextField(lang.t("اسم المنتج", "Product name"), text: $name)
                        Picker(lang.t("التصنيف", "Category"), selection: $category) {
                            ForEach(FushatiCategory.all) { entry in Text(lang.language.isArabic ? entry.ar : entry.en).tag(entry.ar) }
                            if !FushatiCategory.all.contains(where: { $0.ar == category }) { Text(category).tag(category) }
                        }
                        TextField(lang.t("السعر بالريال", "Price in riyals"), text: $price).keyboardType(.decimalPad)
                        Toggle(lang.t("مفعّل للبيع", "On sale"), isOn: $active)
                        Toggle(lang.t("متوفر", "Available"), isOn: $available)
                        if !activeOk { Label(lang.t("حدد سعرًا قبل التفعيل.", "Set a price before switching it on."), systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                    }
                    Section {
                        Button(lang.t("حفظ المنتج", "Save the product")) { Task { await saveProduct() } }
                            .disabled(name.trimmed.count < 2 || !priceOk || !activeOk || store.busy)
                    }
                }
                if counts {
                    Section(lang.t("المخزون", "Stock")) {
                        Toggle(lang.t("تتبع المخزون", "Track stock"), isOn: $tracked)
                        if tracked {
                            LabeledContent(lang.t("الكمية الحالية", "On hand"), value: String(item.stockQty ?? 0))
                            TextField(lang.t("حد التنبيه", "Low-stock level"), text: $threshold).keyboardType(.numberPad)
                            Picker("", selection: $removing) {
                                Text(lang.t("إضافة كمية", "Add")).tag(false)
                                Text(lang.t("إنقاص كمية", "Remove")).tag(true)
                            }
                            .pickerStyle(.segmented)
                            TextField(lang.t("الكمية", "Quantity"), text: $amount).keyboardType(.numberPad)
                            Picker(lang.t("السبب", "Reason"), selection: $reason) {
                                Text(lang.t("جرد افتتاحي", "Opening count")).tag("opening")
                                Text(lang.t("استلام بضاعة", "Goods received")).tag("receipt")
                                Text(lang.t("تصحيح", "Correction")).tag("correction")
                            }
                        }
                        Button(lang.t("حفظ المخزون", "Save stock")) { Task { await saveStock() } }
                            .disabled(store.busy || (tracked && quantity < 0))
                    }
                }
                if manages {
                    Section {
                        Button(lang.t("حذف المنتج", "Remove the product"), role: .destructive) { confirmDelete = true }
                    } footer: {
                        Text(lang.t("المنتج الذي سبق بيعه لا يُحذف؛ أوقفه بدلًا من ذلك.", "A product that was already sold cannot be removed; switch it off instead."))
                    }
                }
            }
            .navigationTitle(item.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .onAppear(perform: fill)
            .confirmationDialog(lang.t("حذف هذا المنتج؟", "Remove this product?"), isPresented: $confirmDelete, titleVisibility: .visible) {
                Button(lang.t("حذف", "Remove"), role: .destructive) { Task { if await store.deleteProduct(item) { dismiss() } } }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }

    private func fill() {
        guard !loaded else { return }
        loaded = true
        name = item.name
        category = item.category
        price = item.priceMinor > 0 ? Money.plain(item.priceMinor) : ""
        active = item.active != 0
        available = item.available != 0
        tracked = item.tracked
        threshold = String(item.lowStockThreshold ?? 5)
    }

    private func saveProduct() async {
        let given: String = priceText(price) ?? "0"
        if await store.editProduct(item, name: name.trimmed, category: category, price: given, active: active, available: available) { dismiss() }
    }

    private func saveStock() async {
        let signed: Int = removing ? -quantity : quantity
        let change: Int = tracked ? signed : 0
        if await store.adjustStock(item, delta: change, tracked: tracked, threshold: thresholdValue, reason: reason) { dismiss() }
    }
}
