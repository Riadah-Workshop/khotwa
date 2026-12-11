import SwiftUI

/// «الحصر»: the class round, the absentees of a period, and the barcode scan, behind one switch.
struct AttendanceHome: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: StaffStore

    enum Part: String, CaseIterable, Identifiable {
        case round, absentees, scan
        var id: String { rawValue }
    }

    @State private var part = Part.round

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("", selection: $part) {
                    Text(lang.t("جولة الحصر", "Round")).tag(Part.round)
                    Text(lang.t("الغائبون", "Absentees")).tag(Part.absentees)
                    Text(lang.t("مسح الباركود", "Scan")).tag(Part.scan)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                if let message = store.loadError, store.data == nil {
                    LoadFailure(message: message) { Task { await store.load() } }
                } else {
                    switch part {
                    case .round: RoundScreen(store: store)
                    case .absentees: AbsenteesScreen(store: store)
                    case .scan: ScanScreen(store: store)
                    }
                }
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("الحصر", "Attendance"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
