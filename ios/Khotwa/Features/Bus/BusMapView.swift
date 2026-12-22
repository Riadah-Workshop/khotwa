import CoreLocation
import MapKit
import SwiftUI

/// One thing on a school bus map: the bus, a stop, or the place a child is picked up.
struct BusMapPin: Identifiable {
    enum Kind { case bus, busStale, stop, home }

    let id: String
    let kind: Kind
    let title: String
    let latitude: Double
    let longitude: Double

    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: latitude, longitude: longitude) }
}

/// The arithmetic of the map, with no screen: which part of the earth shows the pins, and whether a point is inside it.
enum BusMapMath {
    /// Riyadh, for a map with nothing on it yet.
    static let fallback = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: 24.7136, longitude: 46.6753),
        span: MKCoordinateSpan(latitudeDelta: 0.2, longitudeDelta: 0.2)
    )

    /// A region that shows every pin with some room around them (a few streets at least, so one pin is not shown from the sky).
    static func region(for pins: [BusMapPin]) -> MKCoordinateRegion {
        guard let first = pins.first else { return fallback }
        var minLat = first.latitude
        var maxLat = first.latitude
        var minLng = first.longitude
        var maxLng = first.longitude
        for pin in pins {
            minLat = min(minLat, pin.latitude)
            maxLat = max(maxLat, pin.latitude)
            minLng = min(minLng, pin.longitude)
            maxLng = max(maxLng, pin.longitude)
        }
        let center = CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2)
        let span = MKCoordinateSpan(
            latitudeDelta: max((maxLat - minLat) * 1.5, 0.006),
            longitudeDelta: max((maxLng - minLng) * 1.5, 0.006)
        )
        return MKCoordinateRegion(center: center, span: span)
    }

    /// True when the point is inside the part of the earth the region shows.
    static func contains(_ region: MKCoordinateRegion, latitude: Double, longitude: Double) -> Bool {
        abs(latitude - region.center.latitude) <= region.span.latitudeDelta / 2
            && abs(longitude - region.center.longitude) <= region.span.longitudeDelta / 2
    }
}

/// The addresses that open the phone's own maps app (a screen opens them with `openURL`): the way to a child's pick-up place, or where the bus is.
enum BusMapLinks {
    static func directions(latitude: Double, longitude: Double) -> URL? {
        URL(string: "http://maps.apple.com/?daddr=\(latitude),\(longitude)&dirflg=d")
    }

    static func show(latitude: Double, longitude: Double) -> URL? {
        URL(string: "http://maps.apple.com/?ll=\(latitude),\(longitude)&q=\(latitude),\(longitude)")
    }
}

/// A map of the pins. It shows all of them when it opens and again when the set of pins changes; when a bus drives out of the picture it is brought back,
/// so a parent watching the bus keeps seeing it. The person may move and zoom it freely in between.
struct BusMapView: View {
    @EnvironmentObject private var lang: LanguageStore
    let pins: [BusMapPin]
    var height: CGFloat = 260
    @State private var region: MKCoordinateRegion

    init(pins: [BusMapPin], height: CGFloat = 260) {
        self.pins = pins
        self.height = height
        _region = State(initialValue: BusMapMath.region(for: pins))
    }

    /// Changes when a pin is added or taken away.
    private var shapeKey: String { pins.map { $0.id }.joined(separator: ",") }

    /// Changes when a bus moves.
    private var movementKey: String {
        pins.filter { $0.kind == .bus || $0.kind == .busStale }.map { String(format: "%.5f,%.5f", $0.latitude, $0.longitude) }.joined(separator: ";")
    }

    private var busOutside: Bool {
        pins.contains { ($0.kind == .bus || $0.kind == .busStale) && !BusMapMath.contains(region, latitude: $0.latitude, longitude: $0.longitude) }
    }

    var body: some View {
        Map(coordinateRegion: $region, annotationItems: pins) { pin in
            MapAnnotation(coordinate: pin.coordinate) { marker(pin) }
        }
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(alignment: .topTrailing) {
            Button { region = BusMapMath.region(for: pins) } label: {
                Image(systemName: "scope").padding(8).background(.thinMaterial).clipShape(Circle())
            }
            .padding(8)
            .accessibilityLabel(lang.t("عرض الكل", "Show everything"))
        }
        .onChange(of: shapeKey) { _ in region = BusMapMath.region(for: pins) }
        .onChange(of: movementKey) { _ in
            if busOutside { region = BusMapMath.region(for: pins) }
        }
    }

    private func marker(_ pin: BusMapPin) -> some View {
        VStack(spacing: 2) {
            ZStack {
                Circle().fill(color(pin.kind)).frame(width: 30, height: 30)
                Image(systemName: symbol(pin.kind)).font(.system(size: 14, weight: .bold)).foregroundColor(.white)
            }
            .shadow(radius: 2)
            if !pin.title.isEmpty {
                Text(pin.title)
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.black)
                    .padding(.horizontal, 5)
                    .background(Color.white.opacity(0.85))
                    .clipShape(Capsule())
            }
        }
    }

    private func color(_ kind: BusMapPin.Kind) -> Color {
        switch kind {
        case .bus: return Tone.green.ink
        case .busStale: return Tone.slate.ink
        case .stop: return Tone.amber.ink
        case .home: return Tone.violet.ink
        }
    }

    private func symbol(_ kind: BusMapPin.Kind) -> String {
        switch kind {
        case .bus, .busStale: return "bus.fill"
        case .stop: return "mappin"
        case .home: return "house.fill"
        }
    }
}

/// Finds the phone's place once, when the person presses «use my position» (it asks the permission the first time).
@MainActor
final class BusPlaceFinder: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var latitude: Double?
    @Published private(set) var longitude: Double?
    @Published private(set) var denied = false
    /// Counts the places found, so a screen can tell a new one from the one it already used.
    @Published private(set) var found = 0

    private let manager = CLLocationManager()
    private var wanted = false

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    func ask() {
        wanted = true
        denied = false
        switch manager.authorizationStatus {
        case .denied, .restricted: denied = true
        case .notDetermined: manager.requestWhenInUseAuthorization()
        default: manager.requestLocation()
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in self.authorizationChanged(status) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        let lat = location.coordinate.latitude
        let lng = location.coordinate.longitude
        Task { @MainActor in self.arrived(lat, lng) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.failed() }
    }

    private func authorizationChanged(_ status: CLAuthorizationStatus) {
        guard wanted else { return }
        switch status {
        case .denied, .restricted: denied = true
        case .authorizedWhenInUse, .authorizedAlways: manager.requestLocation()
        default: break
        }
    }

    private func arrived(_ lat: Double, _ lng: Double) {
        wanted = false
        latitude = lat
        longitude = lng
        found += 1
    }

    private func failed() {
        wanted = false
    }
}

/// Chooses a place by moving the map under a pin in its middle (the parent's way to say where his child is picked up). «Use my position» moves the map to
/// the phone's place. The place is read from the middle of the map; `onChange` is told whenever it moves.
struct BusPlacePicker: View {
    @EnvironmentObject private var lang: LanguageStore
    @StateObject private var finder = BusPlaceFinder()
    @State private var region: MKCoordinateRegion
    let onChange: (Double, Double) -> Void
    /// A place is reported as soon as the map opens only when it opens on a place that was chosen before; otherwise nothing is chosen until the map is moved.
    private let startedOnPlace: Bool

    init(start: BusPlace?, onChange: @escaping (Double, Double) -> Void) {
        self.onChange = onChange
        self.startedOnPlace = start != nil
        if let start = start {
            _region = State(initialValue: MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: start.lat, longitude: start.lng),
                span: MKCoordinateSpan(latitudeDelta: 0.004, longitudeDelta: 0.004)
            ))
        } else {
            _region = State(initialValue: BusMapMath.fallback)
        }
    }

    private var centerKey: String { String(format: "%.6f,%.6f", region.center.latitude, region.center.longitude) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack {
                Map(coordinateRegion: $region)
                // The pin's tip is the middle of the map; the symbol is lifted by half its height so the tip lands there.
                Image(systemName: "mappin.circle.fill")
                    .font(.system(size: 34))
                    .foregroundColor(Tone.violet.ink)
                    .shadow(radius: 2)
                    .offset(y: -17)
                    .allowsHitTesting(false)
            }
            .frame(height: 320)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            Button { finder.ask() } label: { Label(lang.t("استخدم موقعي الحالي", "Use my position now"), systemImage: "location.fill") }
                .buttonStyle(SoftButtonStyle(tone: .teal))
            if finder.denied {
                Text(lang.t("الموقع غير مسموح لهذا التطبيق. حرّك الخريطة لتحديد المكان، أو اسمح بالموقع من الإعدادات.", "Location is not allowed for this app. Move the map to choose the place, or allow location in Settings."))
                    .font(.footnote)
                    .foregroundColor(Tone.amber.ink)
            }
            Text(lang.t("حرّك الخريطة حتى يقع الدبوس على باب البيت أو مكان صعود الحافلة.", "Move the map until the pin is on the house door or where the bus should stop."))
                .font(.footnote)
                .foregroundColor(.secondary)
        }
        .onAppear { if startedOnPlace { onChange(region.center.latitude, region.center.longitude) } }
        .onChange(of: centerKey) { _ in onChange(region.center.latitude, region.center.longitude) }
        .onChange(of: finder.found) { _ in
            if let lat = finder.latitude, let lng = finder.longitude {
                region = MKCoordinateRegion(
                    center: CLLocationCoordinate2D(latitude: lat, longitude: lng),
                    span: MKCoordinateSpan(latitudeDelta: 0.004, longitudeDelta: 0.004)
                )
            }
        }
    }
}
