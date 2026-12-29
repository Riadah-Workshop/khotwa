import Foundation

/// A route with the bus it belongs to.
struct BusRouteEntry: Identifiable, Equatable {
    let bus: BusInfo
    let route: BusRouteInfo

    var id: String { route.id }
}

/// The school bus for its staff (docs/SCHOOL-BUS.md): the day of an operator, a driver or an escort, and the trip being run. Every step goes to /api/bus.
/// A card scan that finds no signal is kept on the phone and sent when there is one; every other step needs the connection (a hand entry or a
/// «not riding» says why, and a lost answer must never be guessed).
@MainActor
final class BusStore: RemoteStore {
    @Published var home: BusHomeData? { didSet { syncTracking() } }
    @Published var trip: BusTrip? { didSet { syncTracking() } }
    /// The places of the children still to be picked up on the open trip, by child (set by the crew's own read of the trip).
    @Published var tripHomes: [String: BusPlace] = [:]
    /// The line a form or a scan sheet shows when its step was refused (the alert is for the page behind them).
    @Published var stepError: String?
    /// True while one step is on its way; a second one waits.
    @Published var working = false
    /// Scans waiting for a signal, oldest first.
    @Published var queue: [BusQueuedScan] = BusQueue.load()
    /// Scans that were too old to send and were dropped (told once).
    @Published var droppedScans = 0
    @Published var found: [BusStudent] = []
    @Published var searching = false
    private var flushing = false
    /// Where a trip is read from: the staff's own route, or (for Student Affairs, who only reads) the school's.
    var basePath = "/api/bus"
    /// Sends the bus's position while the trip the crew runs is open (BusTracker.swift). Made when first needed, on the main actor.
    lazy var tracker = BusTracker.shared
    /// True once the tracker was made and asked to follow a trip, so a copy of this store that never sends does not start location services.
    private var tracking = false

    override func describe(_ error: APIError) -> String {
        if case .rejected(let text, let problem) = error, let said = BusText.problem(problem, serverText: text, lang) { return said }
        return super.describe(error)
    }

    var me: BusMe? { home?.me }

    /// The phone follows the open trip on screen, or else the first open trip of today on the crew's own routes; the operator's and Student Affairs'
    /// copies of this store never send a position.
    private func syncTracking() {
        guard basePath == "/api/bus", home?.me.runsTrips == true else {
            if tracking {
                tracker.follow(tripId: "")
                tracking = false
            }
            return
        }
        tracking = true
        if let open = trip, open.isOpen {
            tracker.follow(tripId: open.id)
            return
        }
        let running = home?.buses.flatMap { $0.routes }.compactMap { $0.trip }.first(where: { $0.isOpen })
        tracker.follow(tripId: running?.id ?? "")
    }

    func route(id: String) -> BusRouteInfo? {
        home?.buses.flatMap { $0.routes }.first(where: { $0.id == id })
    }

    /// The routes of the buses this person crews that are switched on.
    var routes: [BusRouteEntry] {
        (home?.buses ?? []).filter { $0.active }.flatMap { bus in bus.routes.filter { $0.active }.map { BusRouteEntry(bus: bus, route: $0) } }
    }

    // MARK: Reading

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = value }
    }

    /// A quiet reload: skipped while a step is on its way, and a failure keeps what is on screen.
    func refresh() async {
        guard !working, !loading, home != nil else { return }
        if let value = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = value }
        loadError = nil
    }

    func openTrip(_ id: String) async {
        guard !working else { return }
        if let answer = await run({ try await api.get(BusTripAnswer.self, basePath, query: [URLQueryItem(name: "trip", value: id)]) }) {
            trip = answer.trip
            tripHomes = answer.homes ?? [:]
        }
    }

    /// The open trip as it stands now (the server also works out who is due a reminder and tries again the notices that did not go out).
    func refreshTrip() async {
        guard !working, let id = trip?.id else { return }
        if let answer = await run({ try await api.get(BusTripAnswer.self, basePath, query: [URLQueryItem(name: "trip", value: id)]) }) {
            if let fresh = answer.trip { trip = fresh }
            tripHomes = answer.homes ?? [:]
        }
        loadError = nil
    }

    func leaveTrip() {
        trip = nil
        tripHomes = [:]
        found = []
        stepError = nil
    }

    // MARK: The trip's steps

    /// Starts today's trip of a route (or opens the one that is already open).
    func start(_ route: BusRouteInfo) async -> Bool {
        guard !working else { return false }
        working = true
        defer { working = false }
        let body = BusCall(op: "start", routeId: route.id)
        guard let answer = await run(asAction: true, { try await api.post(BusStarted.self, "/api/bus", body: body) }), let started = answer.trip else { return false }
        trip = started
        if let fresh = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = fresh }
        loadError = nil
        return true
    }

    func arrive(at stop: BusTripStop) async {
        guard !working, let id = trip?.id else { return }
        working = true
        defer { working = false }
        let body = BusCall(op: "arrive", tripId: id, stopId: stop.id)
        if let answer = await run(asAction: true, { try await api.post(BusArrived.self, "/api/bus", body: body) }), let fresh = answer.trip { trip = fresh }
    }

    /// Reads a child's card. Returns the line to show: what was recorded, why it was refused, or that it is kept for when there is a signal.
    func scan(code: String, wish: String, stopId: String) async -> String {
        guard let id = trip?.id else { return lang.t("لا توجد رحلة مفتوحة", "There is no open trip") }
        let requestId = BusQueue.newRequestId()
        let body = BusCall(op: "scan", tripId: id, stopId: stopId.isEmpty ? nil : stopId, requestId: requestId, code: code, wish: wish)
        working = true
        defer { working = false }
        if let answer = await run(asAction: true, { try await api.post(BusWritten.self, "/api/bus", body: body) }) {
            if let fresh = answer.trip { trip = fresh }
            return BusText.scanLine(answer, lang)
        }
        let text = actionError ?? ""
        actionError = nil
        if let failure = lastFailure, failure == .offline {
            keep(BusQueuedScan(requestId: requestId, tripId: id, code: code, wish: wish, stopId: stopId, deviceAt: DateText.iso(Date())))
            return lang.t("لا يوجد اتصال. حُفظ المسح وسيُرسل عند عودة الإشارة.", "No connection. The scan is kept and will be sent when the signal is back.")
        }
        return text
    }

    private func keep(_ scan: BusQueuedScan) {
        queue = BusQueue.add(scan, to: queue)
        BusQueue.save(queue)
    }

    /// Sends the scans that were kept, oldest first. Stops at the first sign that there is still no signal; a scan the server refuses is dropped (sending it
    /// again changes nothing) and counted so the person is told.
    func flushQueue() async {
        guard !queue.isEmpty, !flushing else { return }
        flushing = true
        defer { flushing = false }
        let parts = BusQueue.split(queue, now: Date())
        if !parts.stale.isEmpty {
            droppedScans += parts.stale.count
            queue = parts.fresh
            BusQueue.save(queue)
        }
        for scan in parts.fresh {
            let body = BusCall(op: "scan", tripId: scan.tripId, stopId: scan.stopId.isEmpty ? nil : scan.stopId, requestId: scan.requestId, code: scan.code, wish: scan.wish, deviceAt: scan.deviceAt)
            let answer = await run(asAction: true, { try await api.post(BusWritten.self, "/api/bus", body: body) })
            if let answer = answer {
                queue = BusQueue.drop(scan.requestId, from: queue)
                BusQueue.save(queue)
                if let fresh = answer.trip, fresh.id == trip?.id { trip = fresh }
                continue
            }
            actionError = nil
            guard let failure = lastFailure else { break }
            if case .rejected = failure {
                droppedScans += 1
                queue = BusQueue.drop(scan.requestId, from: queue)
                BusQueue.save(queue)
                continue
            }
            break
        }
    }

    /// A child entered by hand (the card is forgotten or damaged, the camera does not work): the same notice to the parent, and the reason is kept.
    func enter(studentId: String, wish: String, reason: String, note: String, stopId: String) async -> Bool {
        guard let id = trip?.id else { return false }
        let body = BusCall(op: "manual", tripId: id, stopId: stopId.isEmpty ? nil : stopId, studentId: studentId, requestId: BusQueue.newRequestId(), wish: wish, reason: reason, note: note.trimmed)
        return await write(body)
    }

    /// «Not riding today».
    func skip(studentId: String, reason: String, note: String) async -> Bool {
        guard let id = trip?.id else { return false }
        let body = BusCall(op: "skip", tripId: id, studentId: studentId, requestId: BusQueue.newRequestId(), reason: reason, note: note.trimmed)
        return await write(body)
    }

    /// Takes back a row that was written by mistake (the row stays in the log, marked).
    func takeBack(eventId: String, reason: String, note: String) async -> Bool {
        guard let id = trip?.id else { return false }
        let body = BusCall(op: "void", tripId: id, eventId: eventId, requestId: BusQueue.newRequestId(), reason: reason, note: note.trimmed)
        return await write(body)
    }

    /// The child on a bus that is not his was taken off: the row is taken back with its reason, and his parent is told he is off the bus.
    func takeOffWrongBus(eventId: String) async -> Bool {
        guard let id = trip?.id else { return false }
        let body = BusCall(op: "void", tripId: id, eventId: eventId, requestId: BusQueue.newRequestId(), reason: "wrong_bus", note: "")
        return await write(body)
    }

    /// The bus broke down: the parents of the children still waiting or on board are told a replacement is on its way, and the transport office gets an alert.
    func reportBreakdown() async -> Bool {
        guard !working, let id = trip?.id else { return false }
        working = true
        defer { working = false }
        stepError = nil
        let body = BusCall(op: "breakdown", tripId: id)
        guard let answer = await run(asAction: true, { try await api.post(BusBreakdownDone.self, "/api/bus", body: body) }) else {
            stepError = actionError
            actionError = nil
            return false
        }
        if let fresh = answer.trip { trip = fresh }
        return true
    }

    private func write(_ body: BusCall) async -> Bool {
        guard !working else { return false }
        working = true
        defer { working = false }
        stepError = nil
        let answer = await run(asAction: true, { try await api.post(BusWritten.self, "/api/bus", body: body) })
        guard let written = answer else {
            stepError = actionError
            actionError = nil
            return false
        }
        if let fresh = written.trip { trip = fresh }
        return true
    }

    /// The sticker behind the bus: the walk-through of the bus at the end of the trip. Returns the line to show.
    func rearCheck(code: String) async -> String {
        guard let id = trip?.id else { return lang.t("لا توجد رحلة مفتوحة", "There is no open trip") }
        working = true
        defer { working = false }
        let body = BusCall(op: "rear-check", tripId: id, code: code)
        if let answer = await run(asAction: true, { try await api.post(BusRearDone.self, "/api/bus", body: body) }) {
            if let fresh = answer.trip { trip = fresh }
            return lang.t("سُجّل مسح ملصق المؤخرة", "The sticker behind the bus was scanned")
        }
        let text = actionError ?? ""
        actionError = nil
        return text
    }

    /// Closes the trip. When the server says it cannot be closed, the trip is read again so the screen lists what is missing.
    func close() async -> Bool {
        guard !working, let id = trip?.id else { return false }
        working = true
        let body = BusCall(op: "close", tripId: id)
        let answer = await run(asAction: true, { try await api.post(BusClosed.self, "/api/bus", body: body) })
        working = false
        if let closed = answer {
            if let fresh = closed.trip { trip = fresh }
            // The day's routes say the trip is closed now, so the phone stops sending the bus's position.
            if let home = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { self.home = home }
            loadError = nil
            return true
        }
        if let failure = lastFailure, case .rejected(_, let problem) = failure, problem == "cannot_close" {
            actionError = nil
            await refreshTrip()
            stepError = lang.t("لا يمكن إغلاق الرحلة بعد. راجع ما ينقص أسفله.", "The trip cannot be closed yet. See what is missing below.")
        }
        return false
    }

    /// A child who is not on the list and has no card: looked up by name (three letters at least), inside the open trip only.
    func find(_ query: String) async {
        guard let id = trip?.id, query.trimmed.count >= 3 else {
            found = []
            return
        }
        searching = true
        defer { searching = false }
        stepError = nil
        let body = BusCall(op: "find", tripId: id, q: query.trimmed)
        if let answer = await run(asAction: true, { try await api.post(BusFound.self, "/api/bus", body: body) }) {
            found = answer.students
        } else {
            stepError = actionError
            actionError = nil
        }
    }

    // MARK: Keeping the route up to date (the crew's own)

    func addStop(routeId: String, name: String) async -> Bool {
        guard !working else { return false }
        working = true
        defer { working = false }
        stepError = nil
        let body = BusCall(op: "save-stop", routeId: routeId, name: name.trimmed)
        guard await run(asAction: true, { try await api.post(BusStopSaved.self, "/api/bus", body: body) }) != nil else {
            stepError = actionError
            actionError = nil
            return false
        }
        if let fresh = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = fresh }
        loadError = nil
        return true
    }

    /// Puts a child on a stop of a route by reading his card there: a driver never browses the school's students.
    func placeChild(routeId: String, stopId: String, code: String) async -> String {
        working = true
        defer { working = false }
        let body = BusCall(op: "set-rider", routeId: routeId, stopId: stopId, code: code)
        if await run(asAction: true, { try await api.post(BusRiderSaved.self, "/api/bus", body: body) }) != nil {
            if let fresh = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = fresh }
            loadError = nil
            return lang.t("أُضيف الطالب إلى هذه المحطة", "The child was put on this stop")
        }
        let text = actionError ?? ""
        actionError = nil
        return text
    }

    // MARK: The operator

    func resolve(_ alert: BusAlert, resolution: String) async -> Bool {
        guard !working else { return false }
        working = true
        defer { working = false }
        let body = BusCall(op: "resolve-alert", alertId: alert.id, resolution: resolution.trimmed)
        guard await run(asAction: true, { try await api.post(BusDone.self, "/api/bus", body: body) }) != nil else { return false }
        if let fresh = await run({ try await api.get(BusHomeData.self, "/api/bus") }) { home = fresh }
        loadError = nil
        return true
    }
}
