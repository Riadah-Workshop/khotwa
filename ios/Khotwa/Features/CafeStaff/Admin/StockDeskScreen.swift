import SwiftUI
import AVFoundation

/// «مكتب المخزون»: what is on the shelf, what is low, and the moves a person records by hand: receiving, returns, waste, damage, expiry and counts.
/// A sale is recorded by the till, never here. Who may look (inventory_view) and who may change (inventory_manage) is the server's decision per cafeteria.
struct StockDeskScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    @State private var page = "items"
    @State private var search = ""
    @State private var moving: StockItem?
    @State private var scanning = false

    private var cafeteriaId: String { store.cafe?.id ?? "" }
    private var canManage: Bool { admin.stock?.canManage == true }
    private var items: [StockItem] { admin.stock?.items ?? [] }

    private var shown: [StockItem] {
        let sorted = StockKinds.sortedForAttention(items)
        let key = search.trimmed.lowercased()
        guard !key.isEmpty else { return sorted }
        return sorted.filter { $0.name.lowercased().contains(key) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                content
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("مكتب المخزون", "Stock desk"))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, prompt: lang.t("ابحث باسم المنتج", "Search by product name"))
        .task(id: cafeteriaId) {
            admin.stock = nil
            admin.history = nil
            await admin.loadStock(cafeteriaId)
        }
        .refreshable {
            await admin.loadStock(cafeteriaId)
            if page == "history" { await admin.loadHistory(cafeteriaId, menuId: nil, days: 30) }
        }
        .toolbar {
            if canManage || store.can("menu_manage") || store.can("menu_propose") {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button { scanning = true } label: { Image(systemName: "barcode.viewfinder") }
                        .accessibilityLabel(lang.t("استلام بالباركود", "Receive with the barcode"))
                }
            }
        }
        .sheet(item: $moving) { item in StockMoveSheet(store: store, admin: admin, item: item).environmentObject(lang) }
        .sheet(isPresented: $scanning) { StockScanSheet(store: store, admin: admin).environmentObject(lang) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { admin.actionError != nil }, set: { if !$0 { admin.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: { Text(admin.actionError ?? "") }
    }

    @ViewBuilder private var content: some View {
        if let message = admin.loadError, admin.stock == nil {
            LoadFailure(message: message) { Task { await admin.loadStock(cafeteriaId) } }
        } else if admin.stock == nil {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
        } else {
            summary
            Picker("", selection: $page) {
                Text(lang.t("المنتجات", "Products")).tag("items")
                Text(lang.t("الحركة", "Movements")).tag("history")
            }
            .pickerStyle(.segmented)
            .onChange(of: page) { value in
                if value == "history" { Task { await admin.loadHistory(cafeteriaId, menuId: nil, days: 30) } }
            }
            if page == "items" { itemsList } else { historyList }
        }
    }

    private var summary: some View {
        let totals = StockSummary(items)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                StatTile(value: String(totals.tracked), label: lang.t("منتجات متتبعة", "Tracked"), tone: .green, icon: "shippingbox")
                StatTile(value: String(totals.low), label: lang.t("منخفضة", "Low"), tone: .amber, icon: "exclamationmark.triangle")
                StatTile(value: String(totals.out), label: lang.t("نفدت", "Out"), tone: .red, icon: "xmark.octagon")
            }
            StatTile(value: Money.text(totals.valueMinor, lang), label: lang.t("قيمة المخزون بسعر التكلفة", "Stock value at cost price"), tone: .blue, icon: "banknote")
            if totals.withoutCost > 0 {
                Text(lang.t("\(totals.withoutCost) منتج لا يدخل في القيمة لأن سعر تكلفته غير مسجل.", "\(totals.withoutCost) product(s) are not valued because their cost price is not recorded.")).font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    @ViewBuilder private var itemsList: some View {
        if shown.isEmpty {
            EmptyState(icon: "shippingbox", title: lang.t("لا توجد منتجات", "No products"), message: lang.t("أضف المنتجات من تبويب القائمة.", "Add products from the Menu tab."))
        }
        ForEach(shown) { item in
            Button { if canManage { moving = item } } label: { StockLine(item: item) }
                .buttonStyle(.plain)
        }
        if !canManage {
            Text(lang.t("لديك صلاحية عرض المخزون فقط.", "You may only view the stock.")).font(.footnote).foregroundColor(.secondary)
        }
    }

    @ViewBuilder private var historyList: some View {
        if let history = admin.history {
            if history.movements.isEmpty {
                EmptyState(icon: "arrow.left.arrow.right", title: lang.t("لا توجد حركة في آخر 30 يومًا", "No movements in the last 30 days"))
            }
            ForEach(history.movements) { move in MovementLine(move: move) }
        } else {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
        }
    }
}

private struct StockLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let item: StockItem

    private var detail: String {
        guard item.tracked else { return lang.t("المخزون غير متتبع", "Stock is not tracked") }
        let level: String = lang.t("حد التنبيه ", "Low at ") + String(item.threshold)
        let sold: String = lang.t(" • بيع ", " • sold ") + String(item.sold30d) + lang.t(" في 30 يومًا", " in 30 days")
        guard let days = StockKinds.daysOfCover(item) else { return level + sold }
        return level + sold + lang.t(" • يكفي نحو \(days) يومًا", " • about \(days) day(s) of cover")
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.name).font(.body.weight(.semibold))
                Text(detail).font(.footnote).foregroundColor(.secondary)
                if let cost = item.costMinor {
                    Text(lang.t("التكلفة ", "Cost ") + Money.text(cost, lang)).font(.footnote).foregroundColor(.secondary)
                }
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                if item.tracked { Text(String(item.onHand)).font(.title3.weight(.bold)).monospacedDigit() }
                Pill(text: StockKinds.statusName(item.status, lang), tone: StockKinds.statusTone(item.status))
            }
        }
        .card()
    }
}

private struct MovementLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let move: StockMovement

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(move.item).font(.body.weight(.semibold))
                Text(StockKinds.movementName(move.type, lang) + " • " + DateText.stamp(fromISO: move.at, lang.language)).font(.footnote).foregroundColor(.secondary)
                if let who = move.actor, !who.isEmpty { Text(who).font(.footnote).foregroundColor(.secondary) }
                if let note = move.note, !note.isEmpty { Text(note).font(.footnote).foregroundColor(.secondary) }
            }
            Spacer()
            Text((move.delta > 0 ? "+" : "") + String(move.delta)).font(.title3.weight(.bold)).monospacedDigit().foregroundColor(move.delta >= 0 ? Tone.green.ink : Tone.red.ink)
        }
        .card()
    }
}

/// One product: start or stop following its stock, and record a move. The request id changes with every edit, so a retry after a dropped connection is not counted twice and an edited retry is a new move.
private struct StockMoveSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    let item: StockItem
    @State private var kind = "receipt"
    @State private var quantity = ""
    @State private var note = ""
    @State private var cost = ""
    @State private var tracked = false
    @State private var threshold = "5"
    @State private var setupCost = ""
    @State private var loaded = false
    @State private var requestId = UUID().uuidString.lowercased()

    private var onHand: Int { current.onHand }
    /// The product as the desk knows it now (the desk reloads after every change).
    private var current: StockItem { admin.stock?.items.first(where: { $0.id == item.id }) ?? item }
    private var amount: Int { Int(StaffIdentity.latinDigits(quantity.trimmed)) ?? -1 }
    private var costValue: String? { StockKinds.costText(cost) }
    private var problem: String? { StockKinds.problem(onHand: onHand, kind: kind, quantity: amount) }
    private var after: Int? { StockKinds.after(onHand: onHand, kind: kind, quantity: amount) }
    private var thresholdValue: Int { Int(StaffIdentity.latinDigits(threshold.trimmed)) ?? -1 }
    private var signature: String { kind + "|" + quantity + "|" + note + "|" + cost }
    private var canMove: Bool { current.tracked && problem == nil && (kind != "receipt" || costValue != nil) && !admin.busy }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent(lang.t("المتوفر الآن", "On hand"), value: current.tracked ? String(onHand) : lang.t("غير متتبع", "Not tracked"))
                    LabeledContent(lang.t("الحالة", "Status"), value: StockKinds.statusName(current.status, lang))
                }
                if current.tracked { moveSection }
                setupSection
            }
            .navigationTitle(item.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .onAppear(perform: fill)
            .onChange(of: signature) { _ in requestId = UUID().uuidString.lowercased() }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { admin.actionError != nil }, set: { if !$0 { admin.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(admin.actionError ?? "") }
        }
    }

    private var moveSection: some View {
        Section(lang.t("تسجيل حركة", "Record a move")) {
            Picker(lang.t("نوع الحركة", "Kind of move"), selection: $kind) {
                ForEach(StockKinds.all) { entry in Text(lang.language.isArabic ? entry.ar : entry.en).tag(entry.id) }
            }
            if let entry = StockKinds.entry(kind) {
                Text(lang.language.isArabic ? entry.hintAr : entry.hintEn).font(.footnote).foregroundColor(.secondary)
            }
            TextField(kind == "stocktake" ? lang.t("الكمية المعدودة", "Counted quantity") : lang.t("الكمية", "Quantity"), text: $quantity).keyboardType(.numberPad)
            if kind == "receipt" {
                TextField(lang.t("سعر تكلفة الوحدة (اختياري)", "Unit cost (optional)"), text: $cost).keyboardType(.decimalPad)
                if costValue == nil { Text(lang.t("اكتب مبلغًا صحيحًا مثل 2.5", "Enter a valid amount like 2.5")).font(.footnote).foregroundColor(Tone.red.ink) }
            }
            TextField(lang.t("ملاحظة (اختياري)", "Note (optional)"), text: $note)
            if problem == "insufficient" {
                Text(lang.t("الكمية المطلوبة أكبر من المتوفر.", "More than is on hand.")).font(.footnote).foregroundColor(Tone.red.ink)
            } else if !quantity.trimmed.isEmpty, let next = after {
                Text(lang.t("المخزون بعد الحركة: ", "Stock after the move: ") + String(next)).font(.footnote.weight(.semibold))
            }
            Button(lang.t("تسجيل", "Record")) { Task { await record() } }.disabled(!canMove)
        }
    }

    private var setupSection: some View {
        Section {
            Toggle(lang.t("تتبع مخزون هذا المنتج", "Follow this product's stock"), isOn: $tracked)
            if tracked {
                TextField(lang.t("حد التنبيه", "Low-stock level"), text: $threshold).keyboardType(.numberPad)
                TextField(lang.t("سعر تكلفة الوحدة (اختياري)", "Unit cost (optional)"), text: $setupCost).keyboardType(.decimalPad)
                if StockKinds.costText(setupCost) == nil { Text(lang.t("اكتب مبلغًا صحيحًا مثل 2.5", "Enter a valid amount like 2.5")).font(.footnote).foregroundColor(Tone.red.ink) }
            }
            Button(lang.t("حفظ الإعداد", "Save the setup")) { Task { await saveSetup() } }
                .disabled(admin.busy || (tracked && (thresholdValue < 0 || StockKinds.costText(setupCost) == nil)))
        } header: {
            Text(lang.t("إعداد المخزون", "Stock setup"))
        } footer: {
            if !current.tracked { Text(lang.t("فعّل التتبع أولًا ثم سجّل الاستلام أو الجرد.", "Switch tracking on first, then record a receipt or a count.")) }
        }
    }

    private func fill() {
        guard !loaded else { return }
        loaded = true
        tracked = item.tracked
        threshold = String(item.threshold)
        if let value = item.costMinor { setupCost = Money.plain(value) }
    }

    private func record() async {
        let given = costValue ?? ""
        let sentCost: String? = (kind == "receipt" && !given.isEmpty) ? given : nil
        guard await admin.move(current, kind: kind, quantity: amount, note: note, cost: sentCost, requestId: requestId, cafeteriaId: store.cafe?.id ?? "") != nil else { return }
        quantity = ""
        note = ""
        cost = ""
        requestId = UUID().uuidString.lowercased()
        await admin.loadHistory(store.cafe?.id ?? "", menuId: nil, days: 30)
        dismiss()
    }

    private func saveSetup() async {
        let given = StockKinds.costText(setupCost) ?? ""
        let sentCost: String? = given.isEmpty ? nil : given
        let level = tracked ? max(0, thresholdValue) : max(0, current.threshold)
        if await admin.setup(current, tracked: tracked, threshold: level, cost: sentCost, cafeteriaId: store.cafe?.id ?? "") { announce() }
    }

    private func announce() {
        store.notice = lang.t("حُفظ إعداد المخزون.", "The stock setup was saved.")
    }
}

/// Receiving with the camera: a known barcode receives the quantity; an unknown one adds the product once (a manager prices it; an agent who may only propose sends it without a price).
private struct StockScanSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    @State private var code = ""
    @State private var info: BarcodeInfo?
    @State private var scanning = false
    @State private var quantity = "1"
    @State private var cost = ""
    @State private var name = ""
    @State private var category = "وجبات خفيفة"
    @State private var price = ""
    @State private var requestId = UUID().uuidString.lowercased()
    @State private var message: String?

    private var cafeteriaId: String { store.cafe?.id ?? "" }
    private var amount: Int { Int(StaffIdentity.latinDigits(quantity.trimmed)) ?? -1 }
    private var costValue: String? { StockKinds.costText(cost) }
    private var priceValue: String? {
        guard !price.trimmed.isEmpty else { return "" }
        guard let value = Money.parseRiyals(price) else { return nil }
        return Money.plain(Int((value * 100).rounded()))
    }
    private var canSend: Bool {
        guard let info = info, !admin.busy, costValue != nil else { return false }
        if info.found { return info.can.stock && amount >= 1 }
        guard info.can.create, name.trimmed.count >= 2, priceValue != nil else { return false }
        return amount == 0 || (info.can.stock && amount >= 1)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        TextField(lang.t("الباركود", "Barcode"), text: $code)
                            .keyboardType(.numbersAndPunctuation)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled(true)
                        Button { scanning = true } label: { Image(systemName: "barcode.viewfinder") }
                            .accessibilityLabel(lang.t("مسح الباركود", "Scan the barcode"))
                    }
                    Button(lang.t("بحث", "Look up")) { Task { await look() } }.disabled(code.trimmed.isEmpty || admin.busy)
                }
                if let message = message {
                    Section { Label(message, systemImage: "checkmark.circle.fill").foregroundColor(Tone.green.ink) }
                }
                if let info = info { details(info) }
            }
            .navigationTitle(lang.t("استلام بالباركود", "Receive with the barcode"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .sheet(isPresented: $scanning) {
                ScannerSheet(title: lang.t("امسح باركود المنتج", "Scan the product barcode"), types: [.ean13, .ean8, .upce, .code128, .code39]) { value in
                    code = value
                    Task { await look() }
                }
                .environmentObject(lang)
            }
            .onChange(of: quantity) { _ in requestId = UUID().uuidString.lowercased() }
            .onChange(of: cost) { _ in requestId = UUID().uuidString.lowercased() }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { admin.actionError != nil }, set: { if !$0 { admin.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(admin.actionError ?? "") }
        }
    }

    @ViewBuilder private func details(_ info: BarcodeInfo) -> some View {
        if let item = info.item {
            Section(item.name) {
                if let onHand = item.onHand { LabeledContent(lang.t("المتوفر الآن", "On hand"), value: String(onHand)) }
                if info.can.stock {
                    TextField(lang.t("الكمية المستلمة", "Quantity received"), text: $quantity).keyboardType(.numberPad)
                    TextField(lang.t("سعر تكلفة الوحدة (اختياري)", "Unit cost (optional)"), text: $cost).keyboardType(.decimalPad)
                } else {
                    Label(lang.t("ليس لديك صلاحية إدارة المخزون لاستلام كمية.", "You may not manage stock, so you cannot receive a quantity."), systemImage: "lock.fill").font(.footnote)
                }
            }
        } else {
            Section(lang.t("منتج جديد", "New product")) {
                if info.can.create {
                    TextField(lang.t("اسم المنتج", "Product name"), text: $name)
                    Picker(lang.t("التصنيف", "Category"), selection: $category) {
                        ForEach(FushatiCategory.all) { entry in Text(lang.language.isArabic ? entry.ar : entry.en).tag(entry.ar) }
                    }
                    if info.can.price {
                        TextField(lang.t("السعر بالريال", "Price in riyals"), text: $price).keyboardType(.decimalPad)
                    } else {
                        Label(lang.t("سيُرسل المنتج بلا سعر ويفعّله المدير بعد تسعيره.", "The product is sent without a price; the manager prices and switches it on."), systemImage: "hourglass").font(.footnote)
                    }
                    if info.can.stock {
                        TextField(lang.t("الكمية المستلمة (0 لإضافة المنتج فقط)", "Quantity received (0 to add the product only)"), text: $quantity).keyboardType(.numberPad)
                        TextField(lang.t("سعر تكلفة الوحدة (اختياري)", "Unit cost (optional)"), text: $cost).keyboardType(.decimalPad)
                    }
                } else {
                    Label(lang.t("هذا الباركود غير مسجل وليس لديك صلاحية إضافة منتجات.", "This barcode is not registered and you may not add products."), systemImage: "lock.fill").font(.footnote)
                }
            }
        }
        if (info.found && info.can.stock) || (!info.found && info.can.create) {
            Section {
                Button(info.found ? lang.t("استلام", "Receive") : lang.t("إضافة المنتج", "Add the product")) { Task { await send(info) } }.disabled(!canSend)
            }
        }
    }

    private func look() async {
        let text = code.trimmed
        guard !text.isEmpty else { return }
        message = nil
        guard let found = await admin.lookupBarcode(text, cafeteriaId: cafeteriaId) else { return }
        info = found
        code = found.barcode
        quantity = found.found ? "1" : (found.can.stock ? "1" : "0")
        cost = ""
        name = ""
        price = ""
        requestId = UUID().uuidString.lowercased()
    }

    private func send(_ info: BarcodeInfo) async {
        let given = costValue ?? ""
        let sentCost: String? = (given.isEmpty || amount < 1) ? nil : given
        var product: StockScanProduct?
        if !info.found {
            let sentPrice: String? = info.can.price ? (priceValue ?? "") : nil
            product = StockScanProduct(name: name.trimmed, category: category, price: (sentPrice ?? "").isEmpty ? nil : sentPrice)
        }
        let body = StockScanBody(cafeteriaId: cafeteriaId, barcode: info.barcode, quantity: max(0, amount), cost: sentCost, requestId: requestId, product: product)
        guard let done = await admin.scan(body, cafeteriaId: cafeteriaId) else { return }
        var text = done.created == true ? lang.t("أُضيف المنتج", "The product was added") : lang.t("تم الاستلام", "Received")
        if done.pending == true { text += lang.t(" وينتظر السعر وموافقة المدير", " and waits for a price and the manager's approval") }
        if let got = done.received, got > 0 { text += lang.t(" • استُلمت \(got)", " • received \(got)") }
        if let stock = done.onHand { text += lang.t(" • المتوفر الآن \(stock)", " • on hand now \(stock)") }
        message = text
        self.info = nil
        code = ""
        requestId = UUID().uuidString.lowercased()
    }
}
