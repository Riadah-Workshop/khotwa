import SwiftUI

/// What a parent sees of the school bus (GET /api/parent/bus): where the child rides, today's boardings and leavings in order, and his bus card.
@MainActor
final class ParentBusStore: RemoteStore {
    @Published var answer: ParentBusAnswer?
    /// True while a pick-up place is being saved or taken away.
    @Published var saving = false

    override func describe(_ error: APIError) -> String {
        if case .rejected(let text, let problem) = error, let said = BusText.problem(problem, serverText: text, lang) { return said }
        return super.describe(error)
    }

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentBusAnswer.self, "/api/parent/bus") }) { answer = value }
    }

    /// The school the child's bus record is listed under (a parent may have children in several schools).
    func schoolId(for child: Child) -> String? {
        guard let schools = answer?.schools else { return nil }
        if let id = child.schoolId, schools.contains(where: { $0.id == id }) { return id }
        return schools.first(where: { $0.children.contains(where: { $0.id == child.id }) })?.id
    }

    /// Puts the child's pick-up place on the map. The parent's consent is sent with it, in so many words: the server refuses a save without it.
    func saveHome(child: Child, latitude: Double, longitude: Double, label: String) async -> Bool {
        guard !saving, let schoolId = schoolId(for: child) else { return false }
        saving = true
        defer { saving = false }
        actionError = nil
        let body = ParentHomeCall(op: "save-home", schoolId: schoolId, studentId: child.id, lat: latitude, lng: longitude, label: label.trimmed, consent: true)
        guard await run(asAction: true, { try await api.post(BusDone.self, "/api/parent/bus", body: body) }) != nil else { return false }
        await load()
        return true
    }

    /// Takes the pick-up place away (the server deletes it).
    func removeHome(child: Child) async -> Bool {
        guard !saving, let schoolId = schoolId(for: child) else { return false }
        saving = true
        defer { saving = false }
        actionError = nil
        let body = ParentHomeCall(op: "remove-home", schoolId: schoolId, studentId: child.id)
        guard await run(asAction: true, { try await api.post(BusDone.self, "/api/parent/bus", body: body) }) != nil else { return false }
        await load()
        return true
    }

    /// The child's bus record: the school's list is searched by the child's own school when the account has several.
    func record(for child: Child) -> ParentBusChild? {
        guard let schools = answer?.schools else { return nil }
        if let schoolId = child.schoolId, let school = schools.first(where: { $0.id == schoolId }) {
            return school.children.first(where: { $0.id == child.id })
        }
        return schools.flatMap { $0.children }.first(where: { $0.id == child.id })
    }
}

/// «الحافلة» in the parent's follow-up: the day at a glance. The notice for each boarding and leaving is in the messages.
struct ChildBusSection: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    let child: Child
    @StateObject private var store = ParentBusStore()
    @State private var showCard = false
    @State private var placing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let message = store.loadError, store.answer == nil {
                LoadFailure(message: message) { Task { await store.load() } }
            } else if store.answer == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
            } else if let record = store.record(for: child) {
                content(record)
            } else {
                EmptyState(
                    icon: "bus",
                    title: lang.t("لا توجد حافلة مرتبطة بهذا الابن", "No bus is linked to this child"),
                    message: lang.t("إذا كان ابنك يركب حافلة المدرسة، تواصل مع شؤون الطلاب لربطه بمسار.", "If your child rides the school bus, ask Student Affairs to put him on a route.")
                )
            }
        }
        .task(id: child.listID) {
            store.attach(session: session, lang: lang)
            showCard = false
            await store.load()
            // While the bus is on its way the position is asked again every ten seconds; while the child waits for a trip to start, once a minute, so the card
            // appears by itself.
            while !Task.isCancelled {
                let record = store.record(for: child)
                let seconds: UInt64 = record?.bus.live != nil ? 10 : (record?.bus.today.state == "waiting" ? 60 : 0)
                if seconds == 0 { break }
                try? await Task.sleep(nanoseconds: seconds * 1_000_000_000)
                if Task.isCancelled { break }
                if scenePhase == .active { await store.load() }
            }
        }
        .sheet(isPresented: $placing) {
            if let record = store.record(for: child) {
                BusHomeSheet(store: store, child: child, record: record).environmentObject(lang)
            }
        }
    }

    @ViewBuilder private func content(_ record: ParentBusChild) -> some View {
        let state = record.bus.today.state
        HStack(spacing: 12) {
            Image(systemName: "bus.fill").font(.title2).foregroundColor(BusText.parentTone(state).ink)
            VStack(alignment: .leading, spacing: 2) {
                Text(BusText.parentState(state, lang)).font(.headline)
                Text(lang.t("اليوم", "Today")).font(.footnote).foregroundColor(.secondary)
            }
            Spacer()
            Button { Task { await store.load() } } label: { Image(systemName: "arrow.clockwise") }
                .buttonStyle(SoftButtonStyle(tone: .slate))
                .accessibilityLabel(lang.t("تحديث", "Refresh"))
        }
        .card()
        if let live = record.bus.live { liveCard(live, record) }
        SectionHeader(title: lang.t("تسجيلات اليوم", "Today's records"))
        if record.bus.today.lines.isEmpty {
            Text(lang.t("لا تسجيلات اليوم بعد", "Nothing recorded yet today")).font(.footnote).foregroundColor(.secondary)
        }
        ForEach(Array(record.bus.today.lines.enumerated()), id: \.offset) { entry in
            HStack {
                Text(BusText.line(kind: entry.element.kind, name: record.name, stop: entry.element.stopName, lang) + BusText.lineExtra(entry.element, lang)).font(.subheadline)
                Spacer()
                Text(BusText.clock(entry.element.at)).font(.subheadline.weight(.semibold)).monospacedDigit()
            }
            .card()
        }
        SectionHeader(title: lang.t("مساراته", "His routes"))
        ForEach(Array(record.bus.assignments.enumerated()), id: \.offset) { entry in
            assignment(entry.element)
        }
        placeCard(record)
        if !record.cardCode.isEmpty { cardBlock(record) }
    }

    /// Where the bus is now: shown only while the child's own trip is open and he is waiting for the bus or on it (the server sends nothing else).
    private func liveCard(_ live: ParentBusLive, _ record: ParentBusChild) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label(lang.t("أين الحافلة الآن", "Where the bus is now"), systemImage: "location.fill").font(.headline)
                Spacer()
                if let position = live.position {
                    Pill(text: position.stale ? lang.t("لا يتحدّث • ", "Not updating • ") + BusText.ago(position.ageSec, lang) : BusText.ago(position.ageSec, lang), tone: position.stale ? .amber : .green)
                }
            }
            if let status = BusText.liveStatus(live, lang) {
                Text(status.text).font(.subheadline.weight(.semibold)).foregroundColor(status.tone.ink)
            }
            if let position = live.position {
                BusMapView(pins: livePins(live, position, record))
                if let url = BusMapLinks.show(latitude: position.lat, longitude: position.lng) {
                    Button { openURL(url) } label: { Label(lang.t("فتح موقع الحافلة في الخرائط", "Open the bus in Maps"), systemImage: "map") }
                        .buttonStyle(SoftButtonStyle(tone: .blue))
                }
            } else {
                Text(lang.t("بدأت الرحلة ولم يصل موقع الحافلة بعد.", "The trip has started; the bus has not reported its position yet."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
            Text(lang.t("يظهر الموقع أثناء الرحلة فقط ولا يُحفظ لك.", "The position shows during the trip only and is not kept for you."))
                .font(.caption)
                .foregroundColor(.secondary)
        }
        .card()
    }

    private func livePins(_ live: ParentBusLive, _ position: BusLivePosition, _ record: ParentBusChild) -> [BusMapPin] {
        var pins = [BusMapPin(id: "bus", kind: position.stale ? .busStale : .bus, title: live.busName, latitude: position.lat, longitude: position.lng)]
        if let home = record.home {
            pins.append(BusMapPin(id: "home", kind: .home, title: home.label.isEmpty ? record.name : home.label, latitude: home.lat, longitude: home.lng))
        }
        return pins
    }

    /// «مكان صعود ابني»: the place the parent put on the map, which only the operator and the driver of the child's own bus see.
    private func placeCard(_ record: ParentBusChild) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("مكان صعود ابني", "My child's pick-up place"))
            if let home = record.home {
                BusMapView(pins: [BusMapPin(id: "home", kind: .home, title: home.label.isEmpty ? record.name : home.label, latitude: home.lat, longitude: home.lng)], height: 180)
            } else {
                Text(lang.t("لم تحدّد مكانًا بعد. اختياري، ويساعد السائق على الوصول إلى ابنك بأقرب طريق.", "No place chosen yet. It is optional, and helps the driver reach your child by the best way."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
            Button { placing = true } label: {
                Label(record.home == nil ? lang.t("تحديد المكان على الخريطة", "Choose the place on the map") : lang.t("تغيير المكان أو حذفه", "Change or remove the place"), systemImage: "mappin.and.ellipse")
            }
            .buttonStyle(SoftButtonStyle(tone: .violet))
        }
        .card()
    }

    private func assignment(_ item: ParentBusAssignment) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(item.routeName).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: BusText.direction(item.direction, lang), tone: item.direction == "from_school" ? .blue : .green)
            }
            Text(busLine(item)).font(.footnote).foregroundColor(.secondary)
            Text(stopLine(item)).font(.footnote)
        }
        .card()
    }

    private func stopLine(_ item: ParentBusAssignment) -> String {
        let time: String = item.plannedTime.isEmpty ? "" : " • " + item.plannedTime
        return lang.t("المحطة: ", "Stop: ") + item.stopName + time
    }

    private func busLine(_ item: ParentBusAssignment) -> String {
        item.plate.isEmpty ? item.busName : item.busName + " • " + item.plate
    }

    private func cardBlock(_ record: ParentBusChild) -> some View {
        VStack(alignment: .center, spacing: 10) {
            Button { showCard.toggle() } label: {
                Label(showCard ? lang.t("إخفاء بطاقة الحافلة", "Hide the bus card") : lang.t("عرض بطاقة الحافلة", "Show the bus card"), systemImage: "qrcode")
            }
            .buttonStyle(SoftButtonStyle(tone: .teal))
            if showCard, let image = QRCode.image(record.cardCode) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 220, height: 220)
                    .padding(10)
                    .background(Color.white)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                Text(lang.t("يمسحها الطالب عند صعوده ونزوله. لا تشاركها مع أحد.", "The child shows it when getting on and off. Do not share it.")).font(.footnote).foregroundColor(.secondary).multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        .card()
    }
}
