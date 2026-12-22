import SwiftUI

/// What a parent sees of the school bus (GET /api/parent/bus): where the child rides, today's boardings and leavings in order, and his bus card.
@MainActor
final class ParentBusStore: RemoteStore {
    @Published var answer: ParentBusAnswer?

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(ParentBusAnswer.self, "/api/parent/bus") }) { answer = value }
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
    let child: Child
    @StateObject private var store = ParentBusStore()
    @State private var showCard = false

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
        SectionHeader(title: lang.t("تسجيلات اليوم", "Today's records"))
        if record.bus.today.lines.isEmpty {
            Text(lang.t("لا تسجيلات اليوم بعد", "Nothing recorded yet today")).font(.footnote).foregroundColor(.secondary)
        }
        ForEach(Array(record.bus.today.lines.enumerated()), id: \.offset) { entry in
            HStack {
                Text(BusText.line(kind: entry.element.kind, name: record.name, stop: entry.element.stopName, lang)).font(.subheadline)
                Spacer()
                Text(BusText.clock(entry.element.at)).font(.subheadline.weight(.semibold)).monospacedDigit()
            }
            .card()
        }
        SectionHeader(title: lang.t("مساراته", "His routes"))
        ForEach(Array(record.bus.assignments.enumerated()), id: \.offset) { entry in
            assignment(entry.element)
        }
        if !record.cardCode.isEmpty { cardBlock(record) }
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
