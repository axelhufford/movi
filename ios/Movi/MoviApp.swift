import GoogleSignIn
import MoviCore
import SwiftUI

@main
struct MoviApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var account = Account()
    @State private var link: WidgetLink?
    @State private var webLink: WebLink?
    @State private var updates = UpdateCheck()
    @State private var genres = GenreBook()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(store: account.store, link: $link, webLink: $webLink)
                .environment(account)
                .environment(account.store)
                .environment(account.social)
                .environment(account.push)
                .environment(updates)
                .environment(genres)
                .task { await updates.check() }
                // A tapped notification opens what it's about, as a link would. It may have
                // been what started the app, and come before this was watching.
                .onChange(of: account.push.opened, initial: true) { _, url in
                    guard let url else { return }
                    account.push.opened = nil
                    if let opened = WebLink(url) { webLink = opened }
                }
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
            if phase == .active {
                Task { await updates.check() }
                Task { await account.push.refresh() }
            }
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
