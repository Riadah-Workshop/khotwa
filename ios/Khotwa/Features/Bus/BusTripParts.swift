import SwiftUI

// The pieces of the trip screen: the reason form, the search by name, one child's row, one row of the log.

/// A form that asks for a reason before a step is sent (a hand entry, a «not riding», a taken-back row).
struct BusReasonTarget: Identifiable {
    let id = UUID()
    let title: String
    let detail: String
    let codes: [String]
    let confirm: String
    let submit: (String, String) async -> Bool
}

struct BusReasonSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: BusStore
    let target: BusReasonTarget
    @State private var code = ""
    @State private var note = ""
    @State private var sending = false

    var body: some View {
        NavigationStack {
            Form {
                Section(header: Text(target.detail)) {
                    ForEach(target.codes, id: \.self) { item in
                        Button { code = item } label: {
                            HStack {
                                Text(BusReasons.label(item, lang)).foregroundColor(.primary)
                                Spacer()
                                if code == item { Image(systemName: "checkmark").foregroundColor(Tone.green.ink) }
                            }
                        }
                    }
                }
                if !code.isEmpty {
                    Section(header: Text(code == "other" ? lang.t("اكتب السبب (٣ أحرف على الأقل)", "Write the reason (3 letters at least)") : lang.t("ملاحظة (اختياري)", "Note (optional)"))) {
                        TextField(lang.t("ملاحظة", "Note"), text: $note)
                    }
                }
                if let error = store.stepError {
                    Section { Text(error).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(target.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(target.confirm) { send() }
                        .disabled(sending || !BusReasons.ready(code: code, note: note, among: target.codes))
                }
            }
            .onAppear { store.stepError = nil }
        }
    }

    private func send() {
        sending = true
        let chosen = code
        let text = String(note.trimmed.prefix(BusReasons.noteMax))
        Task {
            let done = await target.submit(chosen, text)
            sending = false
            if done { dismiss() }
        }
    }
}

/// A child who is not on the list and has no card: found by name, then entered by hand with a reason.
struct BusFindSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: BusStore
    let choose: (BusStudent) -> Void
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List {
                Section(footer: Text(lang.t("يبحث الاسم داخل الرحلة المفتوحة فقط، بثلاثة أحرف على الأقل.", "The name is searched inside the open trip only, with three letters at least."))) {
                    TextField(lang.t("اسم الطالب", "Child's name"), text: $query)
                        .autocorrectionDisabled()
                }
                if let error = store.stepError {
                    Section { Text(error).foregroundColor(Tone.red.ink) }
                }
                if store.searching {
                    Section { ProgressView().frame(maxWidth: .infinity) }
                } else if !store.found.isEmpty {
                    Section {
                        ForEach(store.found) { student in
                            Button {
                                dismiss()
                                choose(student)
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(student.name).foregroundColor(.primary)
                                    Text(student.grade + " • " + student.classroom).font(.footnote).foregroundColor(.secondary)
                                }
                            }
                        }
                    }
                } else if query.trimmed.count >= 3 {
                    Section { Text(lang.t("لا يوجد طالب بهذا الاسم", "No child has that name")).foregroundColor(.secondary) }
                }
            }
            .navigationTitle(lang.t("إضافة طالب بالاسم", "Add a child by name"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(lang.t("إغلاق", "Close")) { dismiss() } } }
            .onAppear {
                store.stepError = nil
                store.found = []
            }
            .onChange(of: query) { value in
                Task {
                    try? await Task.sleep(nanoseconds: 350_000_000)
                    if value == query { await store.find(value) }
                }
            }
        }
    }
}

/// One child on the trip: the name, the class, where he stands now and since when.
struct BusRiderRow: View {
    @EnvironmentObject private var lang: LanguageStore
    let rider: BusTripRider
    var tappable = false
    /// The parent put this child's pick-up place on the map (shown for a child still to be picked up).
    var hasPlace = false

    var body: some View {
        HStack(spacing: 12) {
            Avatar(name: rider.name, size: 38)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(rider.name).font(.subheadline.weight(.semibold))
                    if hasPlace {
                        Image(systemName: "mappin.circle.fill").font(.footnote).foregroundColor(Tone.violet.ink)
                            .accessibilityLabel(lang.t("مكان الصعود محدد", "Pick-up place set"))
                    }
                }
                Text(rider.grade + " • " + rider.classroom).font(.footnote).foregroundColor(.secondary)
            }
            Spacer(minLength: 6)
            VStack(alignment: .trailing, spacing: 3) {
                Pill(text: BusText.status(rider.status, lang), tone: BusText.tone(rider.status))
                if !rider.lastAt.isEmpty && rider.status != "pending" {
                    Text(BusText.clock(rider.lastAt)).font(.caption).foregroundColor(.secondary).monospacedDigit()
                }
            }
            if tappable { Image(systemName: "ellipsis.circle").foregroundColor(.secondary) }
        }
        .contentShape(Rectangle())
    }
}

/// One row of the trip's log, with «take back» while the trip is open.
struct BusLogLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let row: BusLogRow
    var canTakeBack = false
    let takeBack: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(BusText.line(kind: row.kind, name: row.studentName, stop: row.stopName, lang))
                    .font(.subheadline)
                    .strikethrough(row.voided)
                    .foregroundColor(row.voided ? .secondary : .primary)
                Spacer()
                Text(BusText.clock(row.at)).font(.caption).foregroundColor(.secondary).monospacedDigit()
            }
            HStack(spacing: 8) {
                if row.method == "manual" { Pill(text: lang.t("يدوي", "By hand"), tone: .amber) }
                if row.voided { Pill(text: lang.t("أُلغي", "Taken back"), tone: .red) }
                if row.flags.contains("late_upload") { Pill(text: lang.t("أُرسل متأخرًا", "Sent late"), tone: .slate) }
                if !row.reason.isEmpty { Text(BusText.reason(row.reason, lang)).font(.caption).foregroundColor(.secondary) }
                Spacer()
                if canTakeBack && !row.voided && row.kind != "void" {
                    Button(lang.t("تراجع", "Take back"), action: takeBack).font(.caption.weight(.semibold))
                }
            }
        }
        .padding(.vertical, 2)
    }
}

/// The open trip on a map: the stops that have a place, the places of the children still to be picked up (as their parents put them), and where the phone is.
struct BusTripMap: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var tracker: BusTracker
    let trip: BusTrip
    let homes: [String: BusPlace]

    private var pins: [BusMapPin] {
        var out: [BusMapPin] = []
        for stop in trip.stops {
            if let lat = stop.lat, let lng = stop.lng {
                out.append(BusMapPin(id: "stop-" + stop.id, kind: .stop, title: stop.name, latitude: lat, longitude: lng))
            }
        }
        for rider in trip.riders where rider.status == "pending" {
            if let place = homes[rider.studentId] {
                out.append(BusMapPin(id: "home-" + rider.studentId, kind: .home, title: rider.name, latitude: place.lat, longitude: place.lng))
            }
        }
        if let lat = tracker.latitude, let lng = tracker.longitude {
            out.append(BusMapPin(id: "me", kind: .bus, title: lang.t("أنت هنا", "You are here"), latitude: lat, longitude: lng))
        }
        return out
    }

    var body: some View {
        if !pins.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                SectionHeader(title: lang.t("الخريطة", "Map"))
                BusMapView(pins: pins)
                Text(lang.t("المحطات، وأماكن الطلاب الذين لم يصعدوا بعد كما حدّدها أولياء أمورهم، وموقعك.", "The stops, the places of the children not yet picked up as their parents set them, and where you are."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            }
            .card()
        }
    }
}
