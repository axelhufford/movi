import SwiftUI

/// Something that couldn't load, with a way to try again.
struct LoadFailed: View {
    var title = "Couldn’t load"
    let retry: () async -> Void
    @State private var isBusy = false

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: "wifi.slash")
        } description: {
            Text("Check your connection and try again.")
        } actions: {
            Button {
                isBusy = true
                Task { await retry(); isBusy = false }
            } label: { Text("Try again").foregroundStyle(.white) }
                .prominent().disabled(isBusy)
        }
    }
}

/// In place of a list that's empty because the account's lists haven't come yet.
struct ListAwaited: View {
    let what: String
    let awaited: LibraryStore.Awaited

    var body: some View {
        switch awaited {
        case .loading: ProgressView("Loading your \(what)…")
        case .unreached:
            ContentUnavailableView("Couldn’t load your \(what)", systemImage: "wifi.slash",
                                   description: Text("Check your connection. It will show here as soon as it arrives."))
        }
    }
}

extension View {
    /// The filled button, in a color its white words stand out on.
    func prominent(_ theme: Theme? = nil) -> some View { modifier(Prominent(theme: theme)) }

    /// Reaches past what's drawn, so a small button is as easy to tap as a big one.
    func tapArea(_ horizontal: CGFloat, _ vertical: CGFloat) -> some View {
        contentShape(Reach(x: horizontal, y: vertical))
    }

    /// Reads words out when they appear, for someone who can't see them come up.
    func announces(_ words: String?) -> some View {
        onChange(of: words) { _, words in if let words { announce(words) } }
    }
}

extension View {
    /// Keeps a link or notification waiting while this is open, so nothing half-written is lost.
    func keepsOpen() -> some View { modifier(KeepsOpen()) }
}

private struct KeepsOpen: ViewModifier {
    @Environment(Ranker.self) private var ranker
    func body(content: Content) -> some View {
        content.onAppear { ranker.writing += 1 }.onDisappear { ranker.writing -= 1 }
    }
}

private nonisolated struct Reach: Shape {
    let x, y: CGFloat
    func path(in rect: CGRect) -> Path { Path(rect.insetBy(dx: -x, dy: -y)) }
}

private struct Prominent: ViewModifier {
    let theme: Theme?
    @Environment(Ranker.self) private var ranker

    func body(content: Content) -> some View {
        content.buttonStyle(.borderedProminent).tint((theme ?? .of(ranker.kind)).fill)
    }
}

/// Said over whatever VoiceOver is reading, which is often the screen that just opened.
@MainActor func announce(_ words: String) {
    var words = AttributedString(words)
    words.accessibilitySpeechAnnouncementPriority = .high
    AccessibilityNotification.Announcement(words).post()
}
