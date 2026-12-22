import SwiftUI

/// One alert of the school's buses: what happened, to which child, since when, and what the person who handled it said. Used by the operator and by Student Affairs.
struct BusAlertCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let alert: BusAlert
    var openTrip: (() -> Void)? = nil
    var resolve: (() -> Void)? = nil

    private var resolvedLine: String {
        alert.resolvedByName.isEmpty ? alert.resolution : alert.resolution + " — " + alert.resolvedByName
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: alert.resolvedAt.isEmpty ? "exclamationmark.triangle.fill" : "checkmark.seal.fill")
                    .foregroundColor(alert.resolvedAt.isEmpty ? Tone.red.ink : Tone.green.ink)
                VStack(alignment: .leading, spacing: 3) {
                    Text(BusText.alert(alert.kind, lang)).font(.subheadline.weight(.semibold))
                    if !alert.studentName.isEmpty { Text(alert.studentName).font(.subheadline) }
                    if !alert.detail.isEmpty { Text(alert.detail).font(.footnote).foregroundColor(.secondary) }
                    Text(DateText.riyadhDay(fromISO: alert.createdAt) + " " + BusText.clock(alert.createdAt)).font(.caption).foregroundColor(.secondary).monospacedDigit()
                }
            }
            if !alert.resolvedAt.isEmpty {
                Text(resolvedLine).font(.footnote).foregroundColor(.secondary)
            }
            HStack(spacing: 10) {
                if let openTrip = openTrip {
                    Button(lang.t("عرض الرحلة", "See the trip"), action: openTrip).buttonStyle(SoftButtonStyle(tone: .blue))
                }
                if alert.resolvedAt.isEmpty, let resolve = resolve {
                    Button(lang.t("تمت المعالجة", "Mark as handled"), action: resolve).buttonStyle(SoftButtonStyle(tone: .green))
                }
            }
        }
        .card()
    }
}

/// What was done about an alert, in a few words (three letters at least): kept with the alert.
struct BusResolveSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    let alert: BusAlert
    let submit: (String) async -> Bool
    @State private var text = ""
    @State private var sending = false

    var body: some View {
        NavigationStack {
            Form {
                Section(header: Text(BusText.alert(alert.kind, lang)), footer: Text(lang.t("اكتب ما تم بشأن هذا التنبيه، مثل «تواصلنا مع ولي الأمر». يُحفظ مع اسمك.", "Write what was done, for example «we called the parent». It is kept with your name."))) {
                    TextField(lang.t("ما الذي تم؟", "What was done?"), text: $text)
                }
            }
            .navigationTitle(lang.t("معالجة التنبيه", "Handle the alert"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        sending = true
                        let said = String(text.trimmed.prefix(200))
                        Task {
                            let done = await submit(said)
                            sending = false
                            if done { dismiss() }
                        }
                    }
                    .disabled(sending || text.trimmed.count < 3)
                }
            }
        }
    }
}

/// The operator's «اليوم»: every route of the school's buses with its trip of today. A running trip can be opened to read; the setting-up (buses, routes,
/// cards, stickers, readers, accounts) stays on the website.
struct BusTodayScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: BusStore
    let showAccount: () -> Void
    @State private var showTrip = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let home = store.home {
                        summary(home)
                        if let absences = home.absences {
                            BusAbsencesCard(today: absences.today, next: absences.next, rows: absences.list)
                        }
                        if home.buses.isEmpty {
                            EmptyState(
                                icon: "bus",
                                title: lang.t("لا توجد حافلات بعد", "No buses yet"),
                                message: lang.t("أضف الحافلات والمسارات من موقع خطوة.", "Add the buses and routes on the Khotwa website.")
                            )
                        }
                        ForEach(home.buses) { bus in busCard(bus) }
                        AlertStrip(text: lang.t("إعداد الحافلات والمسارات وطباعة البطاقات والملصقات وإدارة الفريق من موقع خطوة.", "Setting up buses and routes, printing cards and stickers, and managing the team are done on the Khotwa website."), icon: "info.circle", tone: .blue)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("اليوم", "Today"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button { showAccount() } label: { Image(systemName: "person.crop.circle") }
                        .accessibilityLabel(lang.t("حسابي", "Account"))
                }
            }
            .refreshable { await store.load() }
            .navigationDestination(isPresented: $showTrip) { BusTripScreen(store: store, canRun: false) }
            .onChange(of: showTrip) { open in
                if !open {
                    store.leaveTrip()
                    Task { await store.refresh() }
                }
            }
        }
    }

    private func summary(_ home: BusHomeData) -> some View {
        let routes = home.buses.flatMap { $0.routes }
        let running = routes.filter { $0.trip?.isOpen == true }.count
        let closed = routes.filter { $0.trip != nil && $0.trip?.isOpen == false }.count
        return VStack(alignment: .leading, spacing: 10) {
            Text(home.school).font(.headline)
            HStack(spacing: 8) {
                StatTile(value: String(running), label: lang.t("رحلات جارية", "Trips running"), tone: .green, icon: "play.circle")
                StatTile(value: String(closed), label: lang.t("رحلات مغلقة", "Trips closed"), tone: .slate, icon: "lock")
                StatTile(value: String(home.alerts.count), label: lang.t("تنبيهات مفتوحة", "Open alerts"), tone: home.alerts.isEmpty ? .slate : .red, icon: "exclamationmark.triangle")
            }
        }
    }

    /// The plate and who crews the bus.
    private func busLine(_ bus: BusInfo) -> String {
        var parts: [String] = []
        if !bus.plate.isEmpty { parts.append(bus.plate) }
        if !bus.crew.isEmpty { parts.append(bus.crew.map { $0.name }.joined(separator: lang.t("، ", ", "))) }
        return parts.joined(separator: " • ")
    }

    private func busCard(_ bus: BusInfo) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(bus.name).font(.headline)
                    Text(busLine(bus)).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
                if !bus.active { Pill(text: lang.t("موقوفة", "Switched off"), tone: .slate) }
            }
            ForEach(bus.routes) { route in
                Divider()
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(route.name).font(.subheadline.weight(.semibold))
                        Text(BusText.direction(route.direction, lang) + " • " + String(route.riders.count) + lang.t(" طلاب", " children")).font(.footnote).foregroundColor(.secondary)
                    }
                    Spacer()
                    if let trip = route.trip {
                        Button {
                            Task {
                                await store.openTrip(trip.id)
                                if store.trip != nil { showTrip = true }
                            }
                        } label: {
                            Text(trip.isOpen ? lang.t("جارية", "Running") : lang.t("أُغلقت ", "Closed ") + BusText.clock(trip.closedAt))
                        }
                        .buttonStyle(SoftButtonStyle(tone: trip.isOpen ? .green : .slate))
                    } else {
                        Pill(text: lang.t("لم تبدأ", "Not started"), tone: .amber)
                    }
                }
            }
        }
        .card()
    }
}

/// The operator's «التنبيهات»: what nobody has handled yet. Handling one asks for a few words, kept with it.
struct BusAlertsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: BusStore
    let showAccount: () -> Void
    @State private var showTrip = false
    @State private var resolving: BusAlert?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let home = store.home {
                        if home.alerts.isEmpty {
                            EmptyState(icon: "checkmark.seal", title: lang.t("لا توجد تنبيهات مفتوحة", "No open alerts"))
                        }
                        ForEach(home.alerts) { alert in
                            BusAlertCard(alert: alert, openTrip: {
                                Task {
                                    await store.openTrip(alert.tripId)
                                    if store.trip != nil { showTrip = true }
                                }
                            }, resolve: { resolving = alert })
                        }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("التنبيهات", "Alerts"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button { showAccount() } label: { Image(systemName: "person.crop.circle") }
                        .accessibilityLabel(lang.t("حسابي", "Account"))
                }
            }
            .refreshable { await store.load() }
            .navigationDestination(isPresented: $showTrip) { BusTripScreen(store: store, canRun: false) }
            .onChange(of: showTrip) { open in
                if !open { store.leaveTrip() }
            }
            .sheet(item: $resolving) { alert in
                BusResolveSheet(alert: alert) { text in await store.resolve(alert, resolution: text) }
                    .environmentObject(lang)
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showTrip }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }
}

/// The operator's «الخريطة»: where every open trip's bus is now (the phone of its driver sends it while the trip is open).
struct BusLiveScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    let showAccount: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                BusLiveSection(path: "/api/bus").padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الخريطة المباشرة", "Live map"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button { showAccount() } label: { Image(systemName: "person.crop.circle") }
                        .accessibilityLabel(lang.t("حسابي", "Account"))
                }
            }
        }
    }
}
