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
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Part.allCases) { value in
                    Button(label(value)) { part = value }
                        .buttonStyle(PartButtonStyle(selected: part == value))
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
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

/// One of the choices above the attendance screens: filled when chosen.
private struct PartButtonStyle: ButtonStyle {
    let selected: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundColor(selected ? Color.white : Color.primary)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(selected ? Brand.solid : Brand.card)
            .clipShape(Capsule())
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}
