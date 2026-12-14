import SwiftUI

/// A round badge with the first letter of a name.
struct Avatar: View {
    let name: String
    var tone: Tone = .teal
    var size: CGFloat = 44
    var onDark = false

    var body: some View {
        Text(String(name.trimmed.prefix(1)))
            .font(.system(size: size * 0.42, weight: .bold, design: .rounded))
            .foregroundColor(onDark ? .white : tone.ink)
            .frame(width: size, height: size)
            .background(onDark ? Color.white.opacity(0.22) : tone.soft)
            .clipShape(Circle())
    }
}

enum ChildTone {
    static let cycle: [Tone] = [.teal, .blue, .violet, .amber, .green]
    static func tone(_ index: Int) -> Tone { cycle[abs(index) % cycle.count] }
}

/// A row of the parent's children: tap one and every tab shows that child. Hidden when there is only one.
struct ChildSwitcher: View {
    @ObservedObject var store: ParentStore

    var body: some View {
        if store.children.count > 1 {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(Array(store.children.enumerated()), id: \.element.listID) { index, child in
                        let chosen = store.selected?.listID == child.listID
                        Button {
                            store.select(child)
                        } label: {
                            HStack(spacing: 8) {
                                Avatar(name: child.name, tone: ChildTone.tone(index), size: 30, onDark: chosen)
                                Text(firstName(child.name)).font(.subheadline.weight(.semibold)).lineLimit(1)
                            }
                            .padding(.leading, 6)
                            .padding(.trailing, 14)
                            .padding(.vertical, 6)
                            .foregroundColor(chosen ? .white : .primary)
                            .background(chosen ? Brand.solid : Brand.card)
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(chosen ? .isSelected : [])
                    }
                }
                .padding(.horizontal, 2)
                .padding(.vertical, 2)
            }
        }
    }

    private func firstName(_ full: String) -> String {
        full.trimmed.split(separator: " ").first.map(String.init) ?? full
    }
}

/// The green hero of a screen: a title, a big line under it, and room for a few facts.
struct HeroPanel<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) { self.content = content() }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .foregroundColor(.white)
            .background(
                LinearGradient(colors: [Brand.solid, Brand.deep], startPoint: .topLeading, endPoint: .bottomTrailing)
            )
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .shadow(color: Brand.deep.opacity(0.25), radius: 14, x: 0, y: 8)
    }
}

/// A square shortcut on the home screen.
struct QuickTile: View {
    let title: String
    let icon: String
    var tone: Tone = .green
    var badge: Int = 0
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: icon)
                        .font(.title3.weight(.semibold))
                        .foregroundColor(tone.ink)
                        .frame(width: 46, height: 46)
                        .background(tone.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    if badge > 0 {
                        Text(badge > 99 ? "99+" : "\(badge)")
                            .font(.caption2.weight(.bold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Tone.red.ink)
                            .clipShape(Capsule())
                            .offset(x: 8, y: -6)
                    }
                }
                Text(title).font(.subheadline.weight(.semibold)).foregroundColor(.primary).multilineTextAlignment(.leading)
            }
            .card()
        }
        .buttonStyle(.plain)
    }
}

/// A one-line notice with an arrow: «you have 3 unread messages».
struct AlertStrip: View {
    let text: String
    let icon: String
    var tone: Tone = .blue
    var action: (() -> Void)? = nil

    var body: some View {
        let label = HStack(spacing: 10) {
            Image(systemName: icon).foregroundColor(tone.ink)
            Text(text).font(.subheadline.weight(.medium)).foregroundColor(.primary).multilineTextAlignment(.leading)
            Spacer(minLength: 4)
            if action != nil { Image(systemName: "chevron.forward").font(.footnote.weight(.semibold)).foregroundColor(.secondary) }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone.soft)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        if let action = action {
            Button(action: action) { label }.buttonStyle(.plain)
        } else {
            label
        }
    }
}

/// A parent signed in with the temporary password the school handed over: the password change, and nothing else, until a new one is chosen.
/// The server ends the session when it changes, so the parent signs in again and opens the usual home (ParentHome).
struct ParentPasswordFirst: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @StateObject private var store = ParentStore()

    var body: some View {
        ForcedPasswordView(account: account, note: lang.t("كلمة المرور التي سلّمتها المدرسة مؤقتة. اختر كلمة مرور خاصة بك لمتابعة أبنائك.", "The password the school gave you is temporary. Choose your own to follow your children.")) { old, new in
            store.actionError = nil
            if await store.changePassword(old: old, new: new) { return nil }
            return store.actionError ?? lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")
        }
        .task { store.attach(session: session, lang: lang) }
    }
}

/// «حسابي» of a parent: the common account screen plus the password.
struct ParentAccountView: View {
    @EnvironmentObject private var lang: LanguageStore
    let account: Account
    @ObservedObject var store: ParentStore

    var body: some View {
        AccountView(account: account) { old, new in
            store.actionError = nil
            if await store.changePassword(old: old, new: new) { return nil }
            return store.actionError ?? lang.t("تعذر تغيير كلمة المرور.", "The password could not be changed.")
        }
    }
}
