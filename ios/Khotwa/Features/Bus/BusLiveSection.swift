import SwiftUI

/// The open trips of the school and where each bus is now (docs/SCHOOL-BUS.md, «Live position, pick-up places and absences»): for the transport operator
/// (/api/bus) and for Student Affairs (/api/bus-school). Read only. A bus whose phone has not sent a point for two minutes is shown as «not updating», and a
/// trip with no point yet says so, so the office learns the same minute that a driver's phone is not sending.
@MainActor
final class BusLiveStore: RemoteStore {
    @Published var live: [BusLiveTrip]?
    @Published var absences: BusSchoolAbsences?
    /// Where the open trips are read from.
    var path = "/api/bus"

    func load() async {
        if live == nil { loading = true }
        defer { loading = false }
        if let value = await run({ try await api.get(BusLiveAnswer.self, path, query: [URLQueryItem(name: "live", value: "1")]) }) {
            live = value.live
            loadError = nil
        }
    }

    /// The children who will not ride today and on the next school day (Student Affairs; the operator's come with his day).
    func loadAbsences() async {
        if let value = await run({ try await api.get(BusSchoolAbsences.self, path, query: [URLQueryItem(name: "absences", value: "1")]) }) {
            absences = value
        }
    }
}

struct BusLiveSection: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @StateObject private var store = BusLiveStore()
    let path: String
    var withAbsences = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: lang.t("أين الحافلات الآن", "Where the buses are now"))
            if let message = store.loadError, store.live == nil {
                LoadFailure(message: message) { Task { await store.load() } }
            } else if let live = store.live {
                if live.isEmpty {
                    EmptyState(icon: "bus", title: lang.t("لا توجد رحلات مفتوحة الآن", "No trip is open right now"))
                } else {
                    map(live)
                    ForEach(live) { trip in row(trip) }
                    Text(lang.t("يتجدد الموقع كل عشر ثوانٍ، وتُحذف النقطة الحالية عند إغلاق الرحلة.", "The position refreshes every ten seconds, and the current point is deleted when the trip closes."))
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            }
            if withAbsences, let absences = store.absences {
                BusAbsencesCard(today: absences.today, next: absences.next, rows: absences.absences)
            }
        }
        .task {
            store.attach(session: session, lang: lang)
            store.path = path
            while !Task.isCancelled {
                if scenePhase == .active {
                    await store.load()
                    if withAbsences { await store.loadAbsences() }
                }
                try? await Task.sleep(nanoseconds: 10_000_000_000)
            }
        }
    }

    @ViewBuilder private func map(_ live: [BusLiveTrip]) -> some View {
        let pins = live.compactMap { trip -> BusMapPin? in
            guard let position = trip.position else { return nil }
            return BusMapPin(id: trip.tripId, kind: position.stale ? .busStale : .bus, title: trip.busName, latitude: position.lat, longitude: position.lng)
        }
        if !pins.isEmpty { BusMapView(pins: pins, height: 300) }
    }

    private func row(_ trip: BusLiveTrip) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(trip.busName + " • " + trip.routeName).font(.subheadline.weight(.semibold))
                    Text(BusText.direction(trip.direction, lang) + " • " + lang.t("بدأت ", "started ") + BusText.clock(trip.startedAt)).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
                state(trip.position)
            }
            if let position = trip.position, let url = BusMapLinks.show(latitude: position.lat, longitude: position.lng) {
                Button { openURL(url) } label: { Label(lang.t("فتح الموقع في الخرائط", "Open in Maps"), systemImage: "map") }
                    .buttonStyle(SoftButtonStyle(tone: .blue))
            }
        }
        .card()
    }

    @ViewBuilder private func state(_ position: BusLivePosition?) -> some View {
        if let position = position {
            if position.stale {
                Pill(text: lang.t("لا يتحدّث • ", "Not updating • ") + BusText.ago(position.ageSec, lang), tone: .amber)
            } else if let speed = position.speedKmh {
                Pill(text: String(Int(speed.rounded())) + lang.t(" كم/س • ", " km/h • ") + BusText.ago(position.ageSec, lang), tone: .green)
            } else {
                Pill(text: BusText.ago(position.ageSec, lang), tone: .green)
            }
        } else {
            Pill(text: lang.t("لم يصل موقع بعد", "No point yet"), tone: .red)
        }
    }
}

/// The children who will not ride today and on the next school day because their parent sent an absence excuse: the name, the bus, the stop and the day,
/// never the kind of absence or the parent's words (those stay with Student Affairs).
struct BusAbsencesCard: View {
    @EnvironmentObject private var lang: LanguageStore
    let today: String
    let next: String
    let rows: [BusAbsenceRow]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            group(day: today, title: lang.t("لن يركبوا اليوم", "Not riding today"))
            if next != today {
                group(day: next, title: lang.t("لن يركبوا في يوم الدراسة التالي (", "Not riding on the next school day (") + next + ")")
            }
        }
    }

    @ViewBuilder private func group(day: String, title: String) -> some View {
        let here = rows.filter { $0.days.contains(day) }
        if !here.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionHeader(title: title, detail: String(here.count))
                Text(lang.t("أرسل أولياء أمورهم عذر غياب. يُسجَّلون «لا يركبون» تلقائيًا عند بدء الرحلة.", "Their parents sent an absence excuse. They are marked «not riding» when the trip starts."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
                ForEach(here) { row in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.name).font(.subheadline.weight(.semibold))
                        Text(row.busName + " • " + row.routeName + " • " + BusText.direction(row.direction, lang) + " • " + row.stopName).font(.footnote).foregroundColor(.secondary)
                    }
                    if row.id != here.last?.id { Divider() }
                }
            }
            .card()
        }
    }
}
