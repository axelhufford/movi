import MoviCore
import SwiftUI

/// What you want to watch. Titles leave when you rank them or remove them.
struct WatchlistView: View {
    let model: BrowseModel
    let browse: () -> Void
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var query = ""
    @State private var isSearching = false

    private var kind: MediaKind { model.kind }
    private var theme: Theme { .of(kind) }
    /// Newest first, so a title just added is in view. Stored oldest first, as on the website.
    private var titles: [Title] { store.watchlist(kind).reversed() }

    var body: some View {
        NavigationStack {
            Group {
                if query.isEmpty { list } else { SearchResults(query: query, model: model, purpose: .watchlist) { query = "" } }
            }
            .navigationTitle("Watchlist")
            .mainToolbar()
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for a \(kind.noun) to add")
            .autocorrectionDisabled()
            .titlePages()
            .noticeBar()
        }
    }

    private var list: some View {
        List {
            ProblemLabel().listRowBackground(theme.surface)
            if !titles.isEmpty {
                Text("\(kind == .movies ? "Movies" : "TV shows") you want to see. Once you’ve seen one, rank it.")
                    .font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background).listRowSeparator(.hidden)
            }
            ForEach(titles) { title in
                let row = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 12))
                row {
                    NavigationLink(value: TitleRef(title: title, kind: kind)) { TitleRow(title: title, theme: theme) }
                        .navigationLinkIndicatorVisibility(.hidden)
                    HStack(spacing: 12) {
                        // An action, not "Watched": that reads as having seen it.
                        Button { ranker.start(title) } label: { Text("Rank it").foregroundStyle(.white) }
                            .prominent(theme).font(.subheadline.bold())
                            .accessibilityLabel("Rank \(title.title)")
                        Menu {
                            Button("Remove from watchlist", systemImage: "bookmark.slash", role: .destructive) { remove(title) }
                        } label: {
                            Image(systemName: "ellipsis").foregroundStyle(theme.muted).frame(width: 28, height: 44).tapArea(8, 0)
                        }
                        .accessibilityLabel("More for \(title.title)")
                    }
                }
                .listRowBackground(theme.surface)
                .swipeActions(allowsFullSwipe: false) {
                    Button("Remove", systemImage: "trash") { remove(title) }.tint(.red)
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .overlay {
            if titles.isEmpty && store.loadError == nil && !isSearching {
                if let awaited = store.awaited { ListAwaited(what: "watchlist", awaited: awaited) } else { empty }
            }
        }
    }

    private func remove(_ title: Title) { withAnimation { ranker.toggleWatchlist(title, in: kind) } }

    private var empty: some View {
        ContentUnavailableView {
            Label("Nothing on your watchlist", systemImage: "bookmark")
        } description: {
            Text("Tap the bookmark on a \(kind.noun) you want to see.")
        } actions: {
            Button(action: browse) { Text("Find a \(kind.noun)").foregroundStyle(.white) }.prominent(theme)
        }
    }
}
