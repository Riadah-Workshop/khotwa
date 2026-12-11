import SwiftUI

/// One choice in a ChipBar; a badge above zero is shown as a red count.
struct ChipItem<ID: Hashable>: Identifiable {
    let id: ID
    let label: String
    var badge = 0
}

/// A row of choices that scrolls sideways: the chosen one is filled. Used where a segmented control would be too tight for Arabic words.
struct ChipBar<ID: Hashable>: View {
    let items: [ChipItem<ID>]
    @Binding var selection: ID

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items) { item in
                    Button { selection = item.id } label: { chip(item) }
                        .buttonStyle(ChipButtonStyle(selected: selection == item.id))
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
    }

    private func chip(_ item: ChipItem<ID>) -> some View {
        HStack(spacing: 6) {
            Text(item.label)
            if item.badge > 0 {
                Text(String(item.badge))
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Tone.red.ink)
                    .clipShape(Capsule())
            }
        }
    }
}

struct ChipButtonStyle: ButtonStyle {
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
