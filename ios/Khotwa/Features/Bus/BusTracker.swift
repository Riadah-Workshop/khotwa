import CoreLocation
import SwiftUI

/// Tells the school where the bus is, while a trip is open (docs/SCHOOL-BUS.md, «Live position, pick-up places and absences»). The phone's position is sent
/// about every ten seconds to /api/bus (`op: "position"`); the server keeps the newest point of each open trip and a trail for 30 days, and drops a point that
/// is too soon, too vague or too old. It follows ONE trip at a time and stops when the server says the trip is closed, when the person leaves the app signed
/// out, or when the trip is no longer open on the crew's screen.
///
/// The screen may lock: with «While using the app» permission and the `location` background mode the phone keeps sending, and iOS shows the blue bar that
/// says so. Nothing is sent after the trip closes, and nothing is kept on the phone.
@MainActor
final class BusTracker: NSObject, ObservableObject, CLLocationManagerDelegate {
    enum State: Equatable {
        case idle
        /// Following a trip, no point sent yet (waiting for the phone's position or for the permission answer).
        case waiting
        case sending
        /// The person refused the permission (or it is switched off in Settings): the school cannot see the bus.
        case denied
        /// A point could not be sent for want of a signal; the next one will be.
        case offline
    }

    @Published private(set) var state: State = .idle
    @Published private(set) var lastSentAt: Date?
    /// Where the phone is (the last point it gave), for the «you are here» marker on the trip's map.
    @Published private(set) var latitude: Double?
    @Published private(set) var longitude: Double?
    private(set) var tripId = ""

    private let manager = CLLocationManager()
    private let api = APIClient.shared
    private var lastSent = Date.distantPast
    private var inFlight = false
    /// A trip the server refused a point for (closed, not this bus): not followed again until another trip is.
    private var refusedTrip = ""
    /// The server drops a point sooner than 4 seconds after the last, and the trail keeps one every 10 seconds.
    private let everySeconds: TimeInterval = 10

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = 10
        manager.activityType = .automotiveNavigation
        manager.pausesLocationUpdatesAutomatically = false
    }

    /// Follows this trip (or stops, with an empty id). Asking again for the trip already followed changes nothing.
    func follow(tripId id: String) {
        guard id != tripId else { return }
        if id.isEmpty {
            stop()
            return
        }
        if id == refusedTrip { return }
        tripId = id
        lastSent = Date.distantPast
        begin()
    }

    private func stop() {
        manager.stopUpdatingLocation()
        if manager.allowsBackgroundLocationUpdates { manager.allowsBackgroundLocationUpdates = false }
        manager.showsBackgroundLocationIndicator = false
        tripId = ""
        latitude = nil
        longitude = nil
        state = .idle
    }

    private func begin() {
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
        state = .waiting
        // Setting this without the `location` background mode in Info.plist would crash the app, so it is only set when the mode is declared.
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
        if modes.contains("location") {
            manager.allowsBackgroundLocationUpdates = true
            manager.showsBackgroundLocationIndicator = true
        }
        manager.startUpdatingLocation()
    }

    // MARK: Delegate (called by the system, on the thread the manager was made on)

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in self.authorizationChanged(status) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        let sample = Sample(
            lat: location.coordinate.latitude,
            lng: location.coordinate.longitude,
            speed: location.speed,
            heading: location.course,
            accuracy: location.horizontalAccuracy,
            at: location.timestamp
        )
        Task { @MainActor in await self.received(sample) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // A passing failure (no fix yet) is not a refusal: the next update comes by itself.
    }

    private struct Sample {
        let lat: Double
        let lng: Double
        let speed: Double
        let heading: Double
        let accuracy: Double
        let at: Date
    }

    private func authorizationChanged(_ status: CLAuthorizationStatus) {
        guard !tripId.isEmpty else { return }
        switch status {
        case .denied, .restricted: state = .denied
        case .authorizedWhenInUse, .authorizedAlways: start()
        default: break
        }
    }

    private func received(_ sample: Sample) async {
        guard !tripId.isEmpty else { return }
        latitude = sample.lat
        longitude = sample.lng
        guard !inFlight else { return }
        let now = Date()
        guard now.timeIntervalSince(lastSent) >= everySeconds else { return }
        // A negative speed, heading or accuracy means the phone does not know: those are left out, not sent as numbers.
        let body = BusCall(
            op: "position", tripId: tripId, lat: sample.lat, lng: sample.lng,
            speed: sample.speed >= 0 ? sample.speed : nil,
            heading: sample.heading >= 0 ? sample.heading : nil,
            accuracy: sample.accuracy >= 0 ? sample.accuracy : nil,
            at: DateText.iso(sample.at)
        )
        let sending = tripId
        inFlight = true
        lastSent = now
        defer { inFlight = false }
        do {
            _ = try await api.post(BusPosted.self, "/api/bus", body: body)
            guard sending == tripId else { return }
            state = .sending
            lastSentAt = now
        } catch APIError.offline {
            if sending == tripId { state = .offline }
        } catch APIError.unauthorized {
            stop()
        } catch APIError.rejected(_, let problem) {
            // Closed, or not this bus: the server will not take another point for it.
            if sending == tripId, problem == "trip_closed" || problem == "not_found" || problem == "not_crew" || problem == "not_allowed" {
                refusedTrip = sending
                stop()
            }
        } catch {
            // A busy server or an unreadable answer: the next point is sent in ten seconds.
        }
    }
}

/// What the driver is told about the position being sent: nothing when it works quietly, and a line when the school cannot see the bus.
struct BusTrackerNotice: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.openURL) private var openURL
    @ObservedObject var tracker: BusTracker

    var body: some View {
        switch tracker.state {
        case .denied:
            AlertStrip(
                text: lang.t("الموقع غير مسموح: المدرسة وأولياء الأمور لا يرون مكان الحافلة. اضغط لفتح الإعدادات.", "Location is not allowed: the school and the parents cannot see the bus. Tap to open Settings."),
                icon: "location.slash.fill",
                tone: .red
            ) { openSettings() }
        case .offline:
            AlertStrip(
                text: lang.t("تعذر إرسال موقع الحافلة لانقطاع الإشارة. يستأنف تلقائيًا.", "The bus's position could not be sent: no signal. It resumes by itself."),
                icon: "wifi.slash",
                tone: .amber
            )
        case .sending:
            Label(lang.t("موقع الحافلة يصل إلى المدرسة الآن", "The bus's position is reaching the school"), systemImage: "location.fill")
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
