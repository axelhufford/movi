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
    private var titles: [Title] { store.watchlist(kind) }

    var body: some View {
        NavigationStack {
            Group {
                if query.isEmpty { list } else { SearchResults(query: query, model: model, purpose: .watchlist) }
            }
            .navigationTitle("Watchlist")
            .mainToolbar()
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for a \(kind.noun) to add")
            .autocorrectionDisabled()
            .noticeBar()
        }
    }

    private var list: some View {
        List {
            ProblemLabel().listRowBackground(theme.surface)
            ForEach(titles) { title in
                let row = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 12))
                row {
                    TitleRow(title: title, theme: theme)
                    Button("Watched") { ranker.start(title) }
                        .buttonStyle(.bordered).font(.subheadline.bold())
                        .accessibilityLabel("Watched \(title.title), rank it")
                }
                .listRowBackground(theme.surface)
                .swipeActions(allowsFullSwipe: false) {
                    Button("Remove", systemImage: "trash") { ranker.toggleWatchlist(title) }.tint(.red)
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .overlay { if titles.isEmpty && store.loadError == nil && !isSearching { empty } }
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("Nothing on your watchlist", systemImage: "bookmark")
        } description: {
            Text("Tap the bookmark on a \(kind.noun) you want to see.")
        } actions: {
            Button("Find a \(kind.noun)", action: browse).buttonStyle(.borderedProminent)
        }
    }
}
