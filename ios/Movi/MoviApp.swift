import GoogleSignIn
import SwiftUI

@main
struct MoviApp: App {
    @State private var account = Account()
    @State private var link: WidgetLink?
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(store: account.store, link: $link)
                .environment(account)
                .environment(account.store)
                .environment(account.social)
                .onOpenURL { url in
                    if let opened = WidgetLink(url) { link = opened } else { GIDSignIn.sharedInstance.handle(url) }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase != .inactive else { return }
            save()
        }
    }

    /// Saves at once when the app comes back or goes away.
    private func save() {
        let time = BackgroundTime()
        Task {
            await account.store.flush()
            time.end()
        }
    }
}

/// A little longer to finish a save after the app is put away.
private final class BackgroundTime {
    private var id = UIBackgroundTaskIdentifier.invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask { [weak self] in MainActor.assumeIsolated { self?.end() } }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
