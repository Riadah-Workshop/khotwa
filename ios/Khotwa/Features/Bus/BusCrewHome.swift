import SwiftUI

/// The driver's and the escort's day: each route of their buses, with its trip of today. Start it (or open the one that is running), keep the route's stops
/// and children up to date, and run the trip on the next screen.
struct BusCrewHome: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: BusStore
    let showAccount: () -> Void
    @State private var showTrip = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let home = store.home {
                        greeting(home)
                        if let absences = home.absences {
                            BusAbsencesCard(today: absences.today, next: absences.next, rows: absences.list)
                        }
                        if store.routes.isEmpty {
                            EmptyState(
                                icon: "bus",
                                title: lang.t("لا توجد حافلة مرتبطة بحسابك", "No bus is linked to your account"),
                                message: lang.t("اطلب من مشغّل النقل ربط حسابك بحافلة.", "Ask the transport operator to link your account to a bus.")
                            )
                        }
                        ForEach(store.routes) { entry in routeCard(bus: entry.bus, route: entry.route) }
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("رحلات اليوم", "Today's trips"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button { showAccount() } label: { Image(systemName: "person.crop.circle") }
                        .accessibilityLabel(lang.t("حسابي", "Account"))
                }
            }
            .refreshable { await store.load() }
            .navigationDestination(isPresented: $showTrip) { BusTripScreen(store: store) }
            .onChange(of: showTrip) { open in
                if !open {
                    store.leaveTrip()
                    Task { await store.refresh() }
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showTrip }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: { Text(store.actionError ?? "") }
        }
    }

    private func greeting(_ home: BusHomeData) -> some View {
        HStack(spacing: 12) {
            Avatar(name: home.me.name, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(home.me.name).font(.headline)
                Text(BusText.kind(home.me.kind, lang) + " • " + home.school).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
        }
    }

    private func routeCard(bus: BusInfo, route: BusRouteInfo) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(route.name).font(.headline)
                    Text(routeLine(bus: bus, route: route)).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
                tripPill(route.trip)
            }
            HStack(spacing: 14) {
                Label(String(route.stops.count) + lang.t(" محطات", " stops"), systemImage: "mappin.and.ellipse")
                Label(String(route.riders.count) + lang.t(" طلاب", " children"), systemImage: "person.2.fill")
                if !route.plannedStart.isEmpty { Label(route.plannedStart, systemImage: "clock") }
            }
            .font(.footnote)
            .foregroundColor(.secondary)
            tripButton(route)
            NavigationLink {
                BusRouteScreen(store: store, routeId: route.id)
            } label: {
                Label(lang.t("المحطات والطلاب", "Stops and children"), systemImage: "list.bullet.rectangle")
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
        }
        .card()
    }

    private func routeLine(bus: BusInfo, route: BusRouteInfo) -> String {
        var parts: [String] = [BusText.direction(route.direction, lang), bus.name]
        if !bus.plate.isEmpty { parts.append(bus.plate) }
        return parts.joined(separator: " • ")
    }

    @ViewBuilder private func tripPill(_ trip: BusTripRef?) -> some View {
        if let trip = trip {
            if trip.isOpen {
                Pill(text: lang.t("جارية منذ ", "Running since ") + BusText.clock(trip.startedAt), tone: .green, icon: "play.fill")
            } else {
                Pill(text: lang.t("أُغلقت ", "Closed ") + BusText.clock(trip.closedAt), tone: .slate, icon: "lock.fill")
            }
        } else {
            Pill(text: lang.t("لم تبدأ", "Not started"), tone: .amber)
        }
    }

    @ViewBuilder private func tripButton(_ route: BusRouteInfo) -> some View {
        if let trip = route.trip {
            Button {
                Task {
                    await store.openTrip(trip.id)
                    if store.trip != nil { showTrip = true }
                }
            } label: {
                Label(trip.isOpen ? lang.t("تابع الرحلة", "Continue the trip") : lang.t("عرض الرحلة", "See the trip"), systemImage: trip.isOpen ? "play.circle.fill" : "doc.text.magnifyingglass")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(store.working)
        } else {
            Button {
                Task { if await store.start(route) { showTrip = true } }
            } label: {
                Label(lang.t("ابدأ الرحلة", "Start the trip"), systemImage: "play.circle.fill")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(store.working || route.stops.isEmpty)
        }
    }
}

/// A route's stops and the children on each, kept up to date by the crew as they drive it: a new stop by its name, and a child put on a stop by reading his
/// card there (a driver never browses the school's children). A trip already running keeps the list it started with.
struct BusRouteScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: BusStore
    let routeId: String
    @State private var newStop = ""
    @State private var placing: BusStopInfo?
    @State private var adding = false

    var body: some View {
        List {
            if let route = store.route(id: routeId) {
                Section(header: Text(BusText.direction(route.direction, lang) + " • " + route.name)) {
                    if route.stops.isEmpty {
                        Text(lang.t("لا محطات بعد. أضف أول محطة أدناه.", "No stops yet. Add the first stop below.")).foregroundColor(.secondary)
                    }
                    ForEach(route.stops) { stop in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(String(stop.seq) + ". " + stop.name).font(.subheadline.weight(.semibold))
                                Spacer()
                                Text(String(stop.riders)).font(.footnote).foregroundColor(.secondary).monospacedDigit()
                            }
                            ForEach(route.riders.filter { $0.stopId == stop.id }) { rider in
                                Text(rider.name).font(.footnote).foregroundColor(.secondary)
                            }
                            Button(lang.t("إضافة طالب بمسح بطاقته", "Add a child by scanning his card")) { placing = stop }
                                .buttonStyle(SoftButtonStyle(tone: .teal))
                        }
                        .padding(.vertical, 4)
                    }
                }
                Section(header: Text(lang.t("محطة جديدة", "A new stop")), footer: Text(lang.t("الرحلة الجارية تبقى على القائمة التي بدأت بها؛ التغيير يظهر في الرحلة التالية.", "A trip that is running keeps the list it started with; the change shows in the next trip."))) {
                    TextField(lang.t("اسم المحطة", "Stop name"), text: $newStop)
                    if let error = store.stepError { Text(error).font(.footnote).foregroundColor(Tone.red.ink) }
                    Button(lang.t("إضافة المحطة", "Add the stop")) { addStop() }
                        .disabled(adding || newStop.trimmed.count < 2)
                }
            } else {
                Text(lang.t("المسار غير موجود", "The route was not found")).foregroundColor(.secondary)
            }
        }
        .navigationTitle(lang.t("المحطات والطلاب", "Stops and children"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { store.stepError = nil }
        .sheet(item: $placing) { stop in
            BusScanSheet(
                title: stop.name,
                hint: lang.t("امسح بطاقة كل طالب يصعد من هذه المحطة.", "Scan the card of each child who boards at this stop."),
                handle: { code in await store.placeChild(routeId: routeId, stopId: stop.id, code: code) }
            )
            .environmentObject(lang)
        }
    }

    private func addStop() {
        adding = true
        let name = newStop
        Task {
            if await store.addStop(routeId: routeId, name: name) { newStop = "" }
            adding = false
        }
    }
}
