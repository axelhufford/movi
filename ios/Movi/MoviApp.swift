import SwiftUI

@main
struct MoviApp: App {
    @State private var store = LibraryStore()

    var body: some Scene {
        WindowGroup {
            RankView().environment(store)
        }
    }
}
