import MoviCore
import SwiftUI

/// Whether a newer Movirank is on the App Store. iOS doesn't tell people itself, and
/// some turn automatic updates off, so the app mentions it once per version until
/// it's dismissed. It never stops anyone using the version they have.
@MainActor @Observable
final class UpdateCheck {
    private(set) var update: AppUpdate?
    private var dismissed: String?
    @ObservationIgnored private var lastCheck: Date?
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        dismissed = defaults.string(forKey: "dismissedUpdate")
    }

    /// The update to mention, unless it was dismissed.
    var shown: AppUpdate? { update.flatMap { $0.version == dismissed ? nil : $0 } }

    func dismiss() {
        guard let version = update?.version else { return }
        dismissed = version
        defaults.set(version, forKey: "dismissedUpdate")
    }

    /// Asks Apple at most every few hours, once it has answered. Any failure just means nothing to say.
    func check() async {
        if let lastCheck, Date.now.timeIntervalSince(lastCheck) < 6 * 3600 { return }
        lastCheck = .now
        let current = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        let system = UIDevice.current.systemVersion
        guard let data = await lookup() else {
            // Tried again the next time the app is opened.
            lastCheck = nil
            return
        }
        update = AppUpdate(lookup: data, current: current, system: system)
    }

    private func lookup() async -> Data? {
        #if DEBUG
        // To see the banner in the simulator: MOVI_STORE_VERSION=9.9
        if let version = ProcessInfo.processInfo.environment["MOVI_STORE_VERSION"] {
            return try? JSONSerialization.data(withJSONObject: ["results": [["version": version]]])
        }
        #endif
        // The storefront matters: Apple answers only for where the app is sold.
        let country = Locale.current.region?.identifier.lowercased() ?? "us"
        guard let url = URL(string: "https://itunes.apple.com/lookup?id=6841715070&country=\(country)") else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }
}

/// "A new version is out", under the switch at the top, with Update and a close button.
struct UpdateBanner: View {
    let theme: Theme
    @Environment(UpdateCheck.self) private var updates
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let update = updates.shown {
            HStack(spacing: 10) {
                Image(systemName: "arrow.down.app.fill").font(.title3).foregroundStyle(theme.accent)
                    .accessibilityHidden(true)
                Text("Movirank \(update.version) is out.")
                    .font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
                Button { openURL(update.url) } label: { Text("Update").foregroundStyle(.white) }
                    .prominent(theme).font(.subheadline.bold()).buttonBorderShape(.capsule)
                    .accessibilityLabel("Update Movirank on the App Store")
                Button { withAnimation { updates.dismiss() } } label: {
                    Label("Not now", systemImage: "xmark").labelStyle(.iconOnly).font(.subheadline.bold()).foregroundStyle(theme.muted)
                        .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
                }
            }
            .padding(.leading, 12).padding(.vertical, 4)
            .background(theme.surface, in: .rect(cornerRadius: 14))
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}
