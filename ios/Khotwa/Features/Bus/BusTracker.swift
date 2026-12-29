import CoreLocation
import SwiftUI

/// Records where the bus went, second by second, while a trip is open, and sends it to the school (docs/SCHOOL-BUS.md, «The path, second by second»).
///
/// * **Only while a trip is open.** The phone records from the moment the crew's trip is open until it is closed (morning and afternoon alike); nothing outside a trip.
/// * **A point a second**, kept in a queue (BusTrackQueue.swift) and sent as batches of up to 400 every five seconds to /api/bus (`op: "track"`). The server keeps the path
///   and feeds the live position from the newest point of each batch.
/// * **With the app closed.** With the `location` background mode and «Always» permission the phone keeps recording with the screen locked (iOS shows the blue bar), and if the
///   system ends the app, a «significant location change» wakes it again and it carries on with the same trip. A swipe-away (force quit) is the person's decision: iOS does
///   not wake the app again until it is opened. A phone that is switched off or without a signal cannot send; the points wait on the phone and are sent when it can, up to
///   two hours of them.
/// * **Stops** when the trip closes (by the crew, or elsewhere: the server says so), when the person signs out, or when the server refuses the trip (not this bus). The points
///   not sent yet are still sent; the server takes them for two hours after the trip closed. On sign-out they are deleted.
@MainActor
final class BusTracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    /// One tracker for the whole app: the system may wake the app in the background and the location callbacks must reach the same object as the screens.
    static let shared = BusTracker()

    enum State: Equatable {
        case idle
        /// Following a trip, no point sent yet (waiting for the phone's position or for the permission answer).
        case waiting
        case sending
        /// The person refused the permission (or it is switched off in Settings): the school cannot see the bus.
        case denied
        /// A batch could not be sent for want of a signal; the points are kept and sent when there is one.
        case offline
    }

    @Published private(set) var state: State = .idle
    @Published private(set) var lastSentAt: Date?
    /// Where the phone is (the last point it gave), for the «you are here» marker on the trip's map.
    @Published private(set) var latitude: Double?
    @Published private(set) var longitude: Double?
    /// True when the permission is «Always»: only then can the system wake the app again after it ended it.
    @Published private(set) var alwaysAllowed = false
    private(set) var tripId = ""

    private let manager = CLLocationManager()
    private let api = APIClient.shared
    private var queue = BusTrackQueue(tripId: "")
    private var inFlight = false
    private var lastFlush = Date.distantPast
    private var lastSaved = Date.distantPast
    private var askedAlways = false
    /// A trip the server refused points for (closed, not this bus): not followed again until another trip is.
    private var refusedTrip = ""
    private let flushEverySeconds: TimeInterval = 5
    private let saveEverySeconds: TimeInterval = 30

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .automotiveNavigation
        manager.pausesLocationUpdatesAutomatically = false
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.persist(force: true) }
        }
    }

    // MARK: Following a trip

    /// Follows this trip (or stops, with an empty id). Asking again for the trip already followed changes nothing.
    func follow(tripId id: String) {
        guard id != tripId else { return }
        if id.isEmpty {
            finish()
            return
        }
        if id == refusedTrip { return }
        if !queue.isEmpty && queue.tripId != id {
            // Points of an earlier trip that were not sent: one more try, then they are forgotten.
            let old = queue
            queue = BusTrackQueue(tripId: id)
            Task { await self.sendOld(old) }
        }
        if queue.tripId != id { queue = BusTrackQueue(tripId: id) }
        tripId = id
        UserDefaults.standard.set(id, forKey: BusTrackStore.tripKey)
        lastFlush = Date.distantPast
        begin()
    }

    /// Called once the app has started, whatever woke it: the person, or the system after it ended the app (a significant location change). It takes up the trip that was
    /// being recorded, with the points that were not sent, and sends what is left of a trip that is already over.
    func resumeAfterLaunch() {
        if let saved = BusTrackStore.load() {
            queue = saved
            queue.dropStale(now: BusTracker.nowMs())
        }
        if let id = UserDefaults.standard.string(forKey: BusTrackStore.tripKey), !id.isEmpty {
            follow(tripId: id)
        } else if !queue.isEmpty {
            Task { await self.drain() }
        }
    }

    /// The app became active: points kept for want of a signal are sent now if no trip is being recorded.
    func sendPending() {
        guard tripId.isEmpty, !queue.isEmpty else { return }
        Task { await self.drain() }
    }

    /// Stops recording. What was not sent is still sent (the server takes it for two hours after the trip closed).
    private func finish() {
        manager.stopUpdatingLocation()
        manager.stopMonitoringSignificantLocationChanges()
        if manager.allowsBackgroundLocationUpdates { manager.allowsBackgroundLocationUpdates = false }
        manager.showsBackgroundLocationIndicator = false
        UserDefaults.standard.removeObject(forKey: BusTrackStore.tripKey)
        tripId = ""
        latitude = nil
        longitude = nil
        state = .idle
        persist(force: true)
        if !queue.isEmpty { Task { await self.drain() } }
    }

    /// Signed out or the account ended: stop, and delete what was kept for sending.
    private func forgetEverything() {
        queue = BusTrackQueue(tripId: "")
        BusTrackStore.save(nil)
        finish()
    }

    private func begin() {
        alwaysAllowed = manager.authorizationStatus == .authorizedAlways
        switch manager.authorizationStatus {
        case .denied, .restricted:
            state = .denied
        case .notDetermined:
            state = .waiting
            manager.requestWhenInUseAuthorization()
        default:
            start()
        }
    }

    private func start() {
        if state != .sending && state != .offline { state = .waiting }
        // Setting this without the `location` background mode in Info.plist would crash the app, so it is only set when the mode is declared.
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
        if modes.contains("location") {
            manager.allowsBackgroundLocationUpdates = true
            manager.showsBackgroundLocationIndicator = true
        }
        manager.startUpdatingLocation()
        switch manager.authorizationStatus {
        case .authorizedAlways:
            // The system wakes the app again after it ended it, and this trip carries on.
            manager.startMonitoringSignificantLocationChanges()
        case .authorizedWhenInUse:
            // Asked once; iOS shows its own question («keep only while using» or «always»).
            if !askedAlways {
                askedAlways = true
                manager.requestAlwaysAuthorization()
            }
        default:
            break
        }
    }

    // MARK: Delegate (called by the system, on the thread the manager was made on)

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in self.authorizationChanged(status) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        // Several points may arrive together after the app was suspended: all of them are kept, in order.
        let points = locations.map { location in
            BusTrackPoint(
                at: Int64((location.timestamp.timeIntervalSince1970 * 1000).rounded()),
                lat: location.coordinate.latitude,
                lng: location.coordinate.longitude,
                speed: location.speed >= 0 ? location.speed : -1,
                heading: location.course >= 0 ? location.course.rounded() : -1,
                accuracy: location.horizontalAccuracy >= 0 ? location.horizontalAccuracy.rounded() : -1
            )
        }
        guard !points.isEmpty else { return }
        Task { @MainActor in await self.received(points) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // A passing failure (no fix yet) is not a refusal: the next update comes by itself.
    }

    private func authorizationChanged(_ status: CLAuthorizationStatus) {
        alwaysAllowed = status == .authorizedAlways
        guard !tripId.isEmpty else { return }
        switch status {
        case .denied, .restricted: state = .denied
        case .authorizedWhenInUse, .authorizedAlways: start()
        default: break
        }
    }

    // MARK: Recording and sending

    private static func nowMs() -> Int64 { Int64((Date().timeIntervalSince1970 * 1000).rounded()) }

    private func received(_ points: [BusTrackPoint]) async {
        guard !tripId.isEmpty else { return }
        if queue.tripId != tripId { queue = BusTrackQueue(tripId: tripId) }
        for point in points { queue.add(point) }
        if let last = points.last {
            latitude = last.lat
            longitude = last.lng
        }
        persist(force: false)
        guard Date().timeIntervalSince(lastFlush) >= flushEverySeconds else { return }
        await flush()
    }

    private func persist(force: Bool) {
        let now = Date()
        guard force || now.timeIntervalSince(lastSaved) >= saveEverySeconds else { return }
        lastSaved = now
        BusTrackStore.save(queue.isEmpty ? nil : queue)
    }

    /// What one request came to.
    private enum Outcome {
        case sent(live: Bool?)
        case offline
        case signedOut
        /// The server will not take points for this trip (closed long ago, not this bus, not this person).
        case refused
        /// The server found this batch unusable: it is dropped so it is not sent again for ever.
        case dropBatch
        /// A busy server or an unreadable answer: the same points go again at the next turn.
        case retry
    }

    private func send(tripId: String, batch: [BusTrackPoint]) async -> Outcome {
        let body = BusCall(op: "track", tripId: tripId, points: batch.map { $0.row })
        do {
            let answer = try await api.post(BusTracked.self, "/api/bus", body: body)
            return .sent(live: answer.live)
        } catch APIError.offline {
            return .offline
        } catch APIError.unauthorized {
            return .signedOut
        } catch APIError.refused(_) {
            return .refused
        } catch APIError.rejected(_, let problem) {
            if let problem = problem, ["trip_closed", "not_found", "not_crew", "not_allowed"].contains(problem) { return .refused }
            return .dropBatch
        } catch {
            return .retry
        }
    }

    /// Sends the oldest batch of the queue. While a backlog is left after a good answer (or the trip is over) it goes on with the next batch.
    private func flush() async {
        guard !inFlight, !queue.isEmpty else { return }
        let sendingTrip = queue.tripId
        let batch = queue.batch()
        guard let newest = batch.last?.at else { return }
        inFlight = true
        lastFlush = Date()
        let outcome = await send(tripId: sendingTrip, batch: batch)
        inFlight = false
        // The queue may have been replaced while the request was away (another trip, a sign-out).
        guard queue.tripId == sendingTrip else { return }
        let following = sendingTrip == tripId
        switch outcome {
        case .sent(let live):
            queue.removeSent(upTo: newest)
            if following {
                state = .sending
                lastSentAt = Date()
            }
            if live == false && following {
                // The server sees the trip closed (by someone else): stop recording; what is left below is still sent.
                refusedTrip = sendingTrip
                finish()
            }
            persist(force: queue.isEmpty)
            if !queue.isEmpty && (queue.count >= BusTrackQueue.maxBatch || tripId.isEmpty) { await flush() }
        case .offline:
            if following { state = .offline }
            persist(force: false)
        case .signedOut:
            forgetEverything()
        case .refused:
            queue.removeAll()
            persist(force: true)
            if following {
                refusedTrip = sendingTrip
                finish()
            }
        case .dropBatch:
            queue.removeSent(upTo: newest)
            persist(force: false)
        case .retry:
            break
        }
    }

    /// Sends what is left of a trip that is over, with the system's extra minutes if the app is in the background.
    private func drain() async {
        let task = UIApplication.shared.beginBackgroundTask(withName: "khotwa.bus.track")
        await flush()
        if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
    }

    /// A last try for the points of another trip; whatever cannot be sent is forgotten.
    private func sendOld(_ old: BusTrackQueue) async {
        var rest = old
        rest.dropStale(now: BusTracker.nowMs())
        while !rest.isEmpty {
            let batch = rest.batch()
            guard let newest = batch.last?.at else { return }
            let outcome = await send(tripId: rest.tripId, batch: batch)
            guard case .sent = outcome else { return }
            rest.removeSent(upTo: newest)
        }
    }
}

/// What the driver is told about the position being sent: nothing when it works quietly, and a line when the school cannot see the bus.
struct BusTrackerNotice: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.openURL) private var openURL
    @ObservedObject var tracker: BusTracker

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            status
            if tracker.state != .idle && tracker.state != .denied && !tracker.alwaysAllowed {
                AlertStrip(
                    text: lang.t("لكي يستمر تسجيل المسار إن أُغلق التطبيق، اختر «دائمًا» للموقع في الإعدادات. اضغط لفتحها.", "So the path keeps recording if the app is closed, choose «Always» for Location in Settings. Tap to open it."),
                    icon: "location.fill.viewfinder",
                    tone: .amber
                ) { openSettings() }
            }
        }
    }

    @ViewBuilder
    private var status: some View {
        switch tracker.state {
        case .denied:
            AlertStrip(
                text: lang.t("الموقع غير مسموح: المدرسة وأولياء الأمور لا يرون مكان الحافلة. اضغط لفتح الإعدادات.", "Location is not allowed: the school and the parents cannot see the bus. Tap to open Settings."),
                icon: "location.slash.fill",
                tone: .red
            ) { openSettings() }
        case .offline:
            AlertStrip(
                text: lang.t("تعذر إرسال موقع الحافلة لانقطاع الإشارة. النقاط محفوظة على الهاتف وتُرسل تلقائيًا عند عودتها.", "The bus's position could not be sent: no signal. The points are kept on the phone and sent by themselves when it is back."),
                icon: "wifi.slash",
                tone: .amber
            )
        case .sending:
            Label(lang.t("مسار الحافلة يُسجَّل ويصل إلى المدرسة الآن (نقطة كل ثانية)", "The bus's path is being recorded and reaches the school (a point a second)"), systemImage: "location.fill")
                .font(.footnote)
                .foregroundColor(.secondary)
        case .waiting:
            Label(lang.t("بانتظار موقع الهاتف…", "Waiting for the phone's position…"), systemImage: "location")
                .font(.footnote)
                .foregroundColor(.secondary)
        case .idle:
            EmptyView()
        }
    }

    /// The app's own page in Settings, where the permission is changed.
    private func openSettings() {
        if let url = URL(string: "app-settings:") { openURL(url) }
    }
}
