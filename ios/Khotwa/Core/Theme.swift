import SwiftUI
import UIKit

extension Color {
    /// A colour with its own light and dark values.
    init(light: UInt32, dark: UInt32) {
        self = Color(UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(
                red: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: 1
            )
        })
    }
}

/// The school platform's seven tones (docs/DESIGN.md): green = good/main, amber = needs attention, red = absent/problem,
/// blue = information, violet = settings, teal = people, slate = neutral.
enum Tone: CaseIterable {
    case green, teal, blue, violet, amber, red, slate

    var ink: Color {
        switch self {
        case .green: return Color(light: 0x13775A, dark: 0x5ED3A8)
        case .teal: return Color(light: 0x0F7A83, dark: 0x5CCFD8)
        case .blue: return Color(light: 0x2563A8, dark: 0x7AB0F0)
        case .violet: return Color(light: 0x6B46C1, dark: 0xB59CF2)
        case .amber: return Color(light: 0xA95A05, dark: 0xF0B35A)
        case .red: return Color(light: 0xC53030, dark: 0xFF8A8A)
        case .slate: return Color(light: 0x475569, dark: 0xA9B7C6)
        }
    }

    var soft: Color { ink.opacity(0.14) }
}

enum Brand {
    /// The solid green of buttons and the sign-in header. White text on it keeps its contrast in both appearances.
    static let solid = Color(red: 0x13 / 255, green: 0x77 / 255, blue: 0x5A / 255)
    static let deep = Color(red: 0x17 / 255, green: 0x4F / 255, blue: 0x42 / 255)
    static let page = Color(.systemGroupedBackground)
    static let card = Color(.secondarySystemGroupedBackground)
    static let radius: CGFloat = 18
}

struct CardStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Brand.card)
            .clipShape(RoundedRectangle(cornerRadius: Brand.radius, style: .continuous))
    }
}

extension View {
    func card() -> some View { modifier(CardStyle()) }
}

struct PrimaryButtonStyle: ButtonStyle {
    var tone: Tone? = nil
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundColor(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background((tone == nil ? Brand.solid : tone!.ink).opacity(isEnabled ? (configuration.isPressed ? 0.8 : 1) : 0.4))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

struct SoftButtonStyle: ButtonStyle {
    var tone: Tone = .green

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundColor(tone.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(tone.soft.opacity(configuration.isPressed ? 0.6 : 1))
            .clipShape(Capsule())
    }
}

/// A short coloured label: «حاضر», «بانتظار الرد».
struct Pill: View {
    let text: String
    var tone: Tone = .slate
    var icon: String? = nil

    var body: some View {
        HStack(spacing: 4) {
            if let icon = icon { Image(systemName: icon).font(.caption2.weight(.bold)) }
            Text(text).font(.caption.weight(.semibold))
        }
        .foregroundColor(tone.ink)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(tone.soft)
        .clipShape(Capsule())
    }
}

/// A coloured figure with its caption.
struct StatTile: View {
    let value: String
    let label: String
    var tone: Tone = .green
    var icon: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let icon = icon {
                Image(systemName: icon).font(.subheadline.weight(.semibold)).foregroundColor(tone.ink)
            }
            Text(value).font(.system(.title, design: .rounded).weight(.bold)).foregroundColor(tone.ink)
            Text(label).font(.footnote).foregroundColor(.secondary).lineLimit(2)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone.soft)
        .clipShape(RoundedRectangle(cornerRadius: Brand.radius, style: .continuous))
    }
}

struct SectionHeader: View {
    let title: String
    var detail: String? = nil

    var body: some View {
        HStack {
            Text(title).font(.headline)
            Spacer()
            if let detail = detail { Text(detail).font(.footnote).foregroundColor(.secondary) }
        }
        .padding(.top, 4)
    }
}

struct EmptyState: View {
    let icon: String
    let title: String
    var message: String? = nil

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: icon).font(.system(size: 38)).foregroundColor(.secondary)
            Text(title).font(.headline).multilineTextAlignment(.center)
            if let message = message {
                Text(message).font(.subheadline).foregroundColor(.secondary).multilineTextAlignment(.center)
            }
        }
        .padding(28)
        .frame(maxWidth: .infinity)
    }
}

struct LoadFailure: View {
    @EnvironmentObject private var lang: LanguageStore
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            EmptyState(icon: "wifi.exclamationmark", title: message)
            Button(lang.t("إعادة المحاولة", "Try again"), action: retry).buttonStyle(SoftButtonStyle())
        }
        .padding(.vertical, 30)
    }
}

/// A thin horizontal bar with its figure: used for attendance and grade shares. Drawn from the leading side, so Arabic runs right to left.
struct ShareBar: View {
    let label: String
    let value: Int
    let total: Int
    var tone: Tone = .green

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(label).font(.subheadline)
                Spacer()
                Text("\(value)").font(.subheadline.weight(.semibold)).monospacedDigit()
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(tone.soft)
                    Capsule().fill(tone.ink).frame(width: max(CGFloat(value > 0 ? 6 : 0), proxy.size.width * CGFloat(total > 0 ? Double(value) / Double(total) : 0)))
                }
            }
            .frame(height: 8)
        }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
