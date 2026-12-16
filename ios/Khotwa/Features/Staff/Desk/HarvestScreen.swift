import SwiftUI

/// «حصاد اليوم والأسبوع»: what the team documented, with each record behind the number: cases, handled messages, closed follow-ups, completed
/// classes, confirmed notices, closed absence follow-ups, and activities carried out. The week starts on Sunday.
struct HarvestScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var staff: StaffStore
    @ObservedObject var desk: DeskStore
    let recorder: String

    @State private var week = false
    @State private var kind = "all"
    @State private var limit = 30

    private var known: Bool { desk.messages != nil && !desk.messagesFailed }

    private var result: HarvestResult? {
        guard let data = staff.data else { return nil }
        let span = Harvest.range(week: week)
        return Harvest.build(data, trips: desk.trips, messages: known ? (desk.messages?.messages ?? []) : [], events: known ? (desk.messages?.events ?? []) : [], from: span.from, to: span.to, ui: DeskWords.ui(lang))
    }

    var body: some View {
        Group {
            if let result = result {
                content(result)
            } else if let message = staff.loadError {
                ScrollView { LoadFailure(message: message) { Task { await staff.load() } }.padding(18) }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("حصاد اليوم والأسبوع", "Today's and this week's harvest"))
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if staff.data == nil { await staff.load() }
            await desk.reload()
        }
        .refreshable {
            await staff.load()
            await desk.reload()
        }
    }

    private func content(_ result: HarvestResult) -> some View {
        let shown = result.evidence.filter { kind == "all" || $0.kind.rawValue == kind }
        return List {
            Section {
                Picker("", selection: $week) {
                    Text(lang.t("اليوم", "Today")).tag(false)
                    Text(lang.t("هذا الأسبوع", "This week")).tag(true)
                }
                .pickerStyle(.segmented)
                StatTile(value: String(result.total), label: lang.t("سجلات موثّقة", "Documented records"), tone: .green, icon: "rosette")
                    .listRowInsets(EdgeInsets())
            } footer: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(result.from == result.to ? DateText.medium(result.from, lang.language) : DateText.medium(result.from, lang.language) + " – " + DateText.medium(result.to, lang.language))
                    if !known && desk.messages == nil && desk.loadError != nil { Text(lang.t("تعذر قراءة رسائل أولياء الأمور، فلا تُحسب الرسائل المعالجة.", "The parents' messages could not be read, so handled messages are not counted.")).foregroundColor(Tone.amber.ink) }
                }
            }
            Section(lang.t("حسب النوع", "By kind")) {
                ForEach(HarvestKind.allCases) { item in
                    HStack {
                        Label(item.name(lang), systemImage: "circle.fill").labelStyle(KindLabelStyle(tone: item.tone))
                        Spacer()
                        Text(String(result.count(item))).font(.subheadline.weight(.semibold))
                    }
                }
            }
            Section {
                ChipBar(items: chips(result), selection: $kind)
                    .listRowInsets(EdgeInsets())
                if shown.isEmpty {
                    EmptyState(icon: "tray", title: lang.t("لا سجلات في هذه الفترة", "No records in this period"), message: lang.t("ما يُوثَّق في خطوة يظهر هنا.", "What is documented in Khotwa shows here."))
                        .listRowBackground(Color.clear)
                }
                ForEach(shown.prefix(limit)) { item in
                    if let id = item.studentId {
                        NavigationLink {
                            StudentDetailView(store: staff, studentID: id, recorder: recorder)
                        } label: { row(item) }
                    } else {
                        row(item)
                    }
                }
                if shown.count > limit { Button(lang.t("عرض المزيد", "Show more")) { limit += 30 } }
            }
        }
        .listStyle(.insetGrouped)
        .onChange(of: week) { _ in limit = 30 }
        .onChange(of: kind) { _ in limit = 30 }
    }

    private func chips(_ result: HarvestResult) -> [ChipItem<String>] {
        var items: [ChipItem<String>] = [ChipItem(id: "all", label: lang.t("الكل", "All") + " (\(result.total))")]
        for item in HarvestKind.allCases { items.append(ChipItem(id: item.rawValue, label: item.name(lang) + " (\(result.count(item)))")) }
        return items
    }

    private func row(_ item: HarvestEvidence) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text(studentName(item) ?? item.label).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: item.kind.name(lang), tone: item.kind.tone)
            }
            if studentName(item) != nil { Text(item.label).font(.footnote).foregroundColor(.secondary) }
            Text((item.actor.isEmpty ? "" : item.actor + " • ") + DateText.stamp(fromISO: item.at, lang.language)).font(.caption).foregroundColor(.secondary)
        }
        .padding(.vertical, 2)
    }

    private func studentName(_ item: HarvestEvidence) -> String? {
        guard let id = item.studentId else { return nil }
        return staff.student(id)?.name
    }
}

/// A small coloured dot in front of a name.
private struct KindLabelStyle: LabelStyle {
    let tone: Tone

    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            configuration.icon.font(.system(size: 8)).foregroundColor(tone.ink)
            configuration.title.font(.subheadline)
        }
    }
}
