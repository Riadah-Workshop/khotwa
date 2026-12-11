import SwiftUI

/// «الحصر»: the class round, the absentees of a period, the barcode scan and the repeated-absence follow-up, behind one row of choices.
struct AttendanceHome: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore
    let recorder: String

    enum Part: String, CaseIterable, Identifiable {
        case round, absentees, scan, follow
        var id: String { rawValue }
    }

    @State private var part = Part.round

    private func label(_ value: Part) -> String {
        switch value {
        case .round: return lang.t("جولة الحصر", "Round")
        case .absentees: return lang.t("الغائبون", "Absentees")
        case .scan: return lang.t("مسح الباركود", "Scan")
        case .follow: return lang.t("متابعة الغياب", "Follow-up")
        }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                choices
                if let message = store.loadError, store.data == nil {
                    LoadFailure(message: message) { Task { await store.load() } }
                } else {
                    content
                }
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الحصر", "Attendance"))
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in
                StudentDetailView(store: store, studentID: id, recorder: recorder)
            }
        }
    }

    private var choices: some View {
        let items: [ChipItem<Part>] = Part.allCases.map { ChipItem(id: $0, label: label($0)) }
        return ChipBar(items: items, selection: $part)
    }

    @ViewBuilder
    private var content: some View {
        switch part {
        case .round: RoundScreen(store: store)
        case .absentees: AbsenteesScreen(store: store)
        case .scan: ScanScreen(store: store)
        case .follow: FollowCentreScreen(store: store)
        }
    }
}
