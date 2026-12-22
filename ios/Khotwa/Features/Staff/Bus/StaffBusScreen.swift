import SwiftUI

/// What Student Affairs sees of the school's buses (GET /api/bus-school): the day's trips, the alerts nobody has handled, one trip in full, and what the bus
/// kept about one child. Nothing here changes the records: a correction is a row taken back by the crew during the trip.
@MainActor
final class StaffBusStore: RemoteStore {
    @Published var day: BusSchoolDay?
    @Published var history: BusHistory?
    @Published var working = false

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(BusSchoolDay.self, "/api/bus-school") }) { day = value }
    }

    func loadHistory(_ studentId: String) async {
        history = nil
        if let value = await run(asAction: true, { try await api.get(BusHistory.self, "/api/bus-school", query: [URLQueryItem(name: "student", value: studentId)]) }) { history = value }
    }

    func resolve(_ alert: BusAlert, resolution: String) async -> Bool {
        guard !working else { return false }
        working = true
        defer { working = false }
        let body = BusCall(op: "resolve-alert", alertId: alert.id, resolution: resolution.trimmed)
        guard await run(asAction: true, { try await api.post(BusDone.self, "/api/bus-school", body: body) }) != nil else { return false }
        if let value = await run({ try await api.get(BusSchoolDay.self, "/api/bus-school") }) { day = value }
        loadError = nil
        return true
    }
}

/// «النقل المدرسي» under «المزيد».
struct StaffBusScreen: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    @StateObject private var store = StaffBusStore()
    @StateObject private var tripStore = BusStore()
    @State private var showTrip = false
    @State private var resolving: BusAlert?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let message = store.loadError, store.day == nil {
                    LoadFailure(message: message) { Task { await store.load() } }
                } else if let day = store.day {
                    content(day)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("النقل المدرسي", "School bus"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.load() }
        .task {
            store.attach(session: session, lang: lang)
            tripStore.attach(session: session, lang: lang)
            tripStore.basePath = "/api/bus-school"
            await store.load()
        }
        .navigationDestination(isPresented: $showTrip) { StaffBusTrip(store: store, tripStore: tripStore) }
        .onChange(of: showTrip) { open in
            if !open { tripStore.leaveTrip() }
        }
        .sheet(item: $resolving) { alert in
            BusResolveSheet(alert: alert) { text in await store.resolve(alert, resolution: text) }
                .environmentObject(lang)
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && !showTrip }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: { Text(store.actionError ?? "") }
    }

    @ViewBuilder private func content(_ day: BusSchoolDay) -> some View {
        BusLiveSection(path: "/api/bus-school", withAbsences: true)
        if !day.alerts.isEmpty {
            SectionHeader(title: lang.t("تنبيهات مفتوحة", "Open alerts"), detail: String(day.alerts.count))
            ForEach(day.alerts) { alert in
                BusAlertCard(alert: alert, openTrip: { open(alert.tripId) }, resolve: { resolving = alert })
            }
        }
        SectionHeader(title: lang.t("رحلات اليوم", "Today's trips"), detail: String(day.trips.count))
        if day.trips.isEmpty {
            EmptyState(icon: "bus", title: lang.t("لا رحلات اليوم بعد", "No trips yet today"))
        }
        ForEach(day.trips) { line in tripCard(line) }
    }

    private func open(_ id: String) {
        Task {
            await tripStore.openTrip(id)
            if tripStore.trip != nil { showTrip = true }
        }
    }

    private func tripCard(_ line: BusTripLine) -> some View {
        Button { open(line.id) } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(line.busName).font(.headline).foregroundColor(.primary)
                        Text(BusText.direction(line.direction, lang) + " • " + line.routeName).font(.footnote).foregroundColor(.secondary)
                    }
                    Spacer()
                    Pill(text: line.isOpen ? lang.t("جارية", "Running") : lang.t("أُغلقت ", "Closed ") + BusText.clock(line.closedAt), tone: line.isOpen ? .green : .slate)
                }
                HStack(spacing: 8) {
                    StatTile(value: String(line.onBus), label: lang.t("في الحافلة", "On the bus"), tone: .green)
                    StatTile(value: String(line.pending), label: lang.t("لم يصعدوا", "Not on yet"), tone: .slate)
                    StatTile(value: String(line.skipped), label: lang.t("لا يركبون", "Not riding"), tone: .amber)
                }
                if !line.problems.isEmpty {
                    Text(line.problems.map { BusText.closeProblem($0, lang) }.joined(separator: lang.t("، ", ", "))).font(.footnote).foregroundColor(Tone.amber.ink)
                }
                Text(lang.t("بدأها ", "Started by ") + line.startedByName + " • " + BusText.clock(line.startedAt)).font(.caption).foregroundColor(.secondary)
            }
            .card()
        }
        .buttonStyle(.plain)
    }
}

/// One trip, read only, with a child's history one tap away.
private struct StaffBusTrip: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffBusStore
    @ObservedObject var tripStore: BusStore
    @State private var inspected: BusTripRider?

    var body: some View {
        BusTripScreen(store: tripStore, canRun: false, inspect: { inspected = $0 })
            .sheet(item: $inspected) { rider in
                StaffBusHistory(store: store, studentId: rider.studentId, name: rider.name).environmentObject(lang)
            }
    }
}

/// What the bus kept about one child, newest first: the answer when a parent asks «was he on the bus?».
struct StaffBusHistory: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: StaffBusStore
    let studentId: String
    let name: String

    var body: some View {
        NavigationStack {
            List {
                if let history = store.history, history.student.id == studentId {
                    if history.history.isEmpty {
                        Text(lang.t("لا تسجيلات للحافلة لهذا الطالب", "The bus has no records for this child")).foregroundColor(.secondary)
                    }
                    ForEach(history.history) { row in line(row) }
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle(name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .task { await store.loadHistory(studentId) }
        }
    }

    private func line(_ row: BusHistoryRow) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(BusText.line(kind: row.kind, name: name, stop: row.stopName, lang)).strikethrough(row.voided)
                Spacer()
                Text(row.day + " " + BusText.clock(row.at)).font(.caption).foregroundColor(.secondary).monospacedDigit()
            }
            Text(row.busName + " • " + row.routeName).font(.footnote).foregroundColor(.secondary)
            HStack(spacing: 6) {
                if row.method == "manual" { Pill(text: lang.t("يدوي", "By hand"), tone: .amber) }
                if row.voided { Pill(text: lang.t("أُلغي", "Taken back"), tone: .red) }
                if !row.reason.isEmpty { Text(BusText.reason(row.reason, lang)).font(.caption).foregroundColor(.secondary) }
            }
            Text(row.actorName).font(.caption).foregroundColor(.secondary)
        }
        .padding(.vertical, 2)
    }
}
