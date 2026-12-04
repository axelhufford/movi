import GoogleSignIn
import MoviCore
import SwiftUI

@main
struct MoviApp: App {
    @State private var account = Account()
    @State private var link: WidgetLink?
    @State private var webLink: WebLink?
    @State private var updates = UpdateCheck()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(store: account.store, link: $link, webLink: $webLink)
                .environment(account)
                .environment(account.store)
                .environment(account.social)
                .environment(updates)
                .task { await updates.check() }
                .onOpenURL { url in
                    // Universal links to movirank.com arrive here too.
                    if let opened = WidgetLink(url) { link = opened }
                    else if let opened = WebLink(url) { webLink = opened }
                    else { GIDSignIn.sharedInstance.handle(url) }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase != .inactive else { return }
            save()
            if phase == .active { Task { await updates.check() } }
        }
    }

    /// Saves at once when the app comes back or goes away.
    private func save() {
        let time = BackgroundTime()
        Task {
            await account.settle()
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
