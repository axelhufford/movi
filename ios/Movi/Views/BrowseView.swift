import MoviCore
import SwiftUI

/// Lists of titles to choose from, and search.
struct BrowseView: View {
    let model: BrowseModel
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var query = ""
    @State private var isSearching = false

    private var theme: Theme { .of(model.kind) }
    private var ranked: [Title] { store.ranked(model.kind) }
    private var rankedIDs: Set<TitleID> { Set(ranked.map(\.id)) }

    var body: some View {
        NavigationStack {
            Group {
                if query.isEmpty { shelves } else { SearchResults(query: query, model: model, purpose: .rank) }
            }
            .navigationTitle(model.kind.rawValue)
            .mainToolbar()
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for a \(model.kind.noun) to rank")
            .autocorrectionDisabled()
            .navigationDestination(for: BrowseList.self) { BrowseGrid(list: $0, model: model) }
            .titlePages()
            .noticeBar()
        }
        .task(id: BrowseList.favorites(ranked)) { await model.load(ranked: ranked) }
        .onChange(of: ranker.finished) {
            query = ""
            isSearching = false
        }
    }

    private var shelves: some View {
        let without = rankedIDs
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                ProblemLabel().padding(.horizontal)
                if model.isOffline {
                    Label("You’re offline. These are the titles saved in the app.", systemImage: "wifi.slash")
                        .font(.footnote).foregroundStyle(theme.muted).padding(.horizontal)
                }
                ForEach(model.lists) { list in
                    let titles = model.titles(in: list, without: without)
                    if titles?.isEmpty != true, list.source != .forYou || ranked.count >= BrowseList.enoughToSuggest {
                        shelf(list, titles)
                    }
                }
                TMDBLogo().padding(.horizontal)
            }
            .padding(.vertical)
        }
        .refreshable { await model.load(ranked: ranked, force: true) }
    }

    private func shelf(_ list: BrowseList, _ titles: [Title]?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(list.name).font(.system(.title3, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
                Spacer()
                if titles != nil {
                    NavigationLink(value: list) { Text("See all").tapArea(8, 12) }
                        .font(.subheadline.bold()).foregroundStyle(theme.accentText)
                        .accessibilityLabel("See all, \(list.name)")
                }
            }
            .padding(.horizontal)
            if let titles {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(alignment: .top, spacing: 12) {
                        ForEach(titles.prefix(30)) { PosterCard(title: $0, kind: model.kind).frame(width: 112) }
                    }
                    .padding(.horizontal)
                }
            } else {
                loading
            }
        }
    }

    /// As tall as the row it stands in for, so nothing below moves when that arrives.
    private var loading: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 12) {
                ForEach(0..<6, id: \.self) { index in
                    PosterCard(title: Title(id: .custom("loading \(index)")), kind: model.kind).hidden()
                        .overlay(alignment: .top) { RoundedRectangle(cornerRadius: 8).fill(.quaternary).aspectRatio(2 / 3, contentMode: .fit) }
                        .frame(width: 112)
                }
            }
            .padding(.horizontal)
        }
        .scrollDisabled(true)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
    }
}

/// All of one list, getting more as it scrolls.
private struct BrowseGrid: View {
    let list: BrowseList
    let model: BrowseModel
    @Environment(LibraryStore.self) private var store
    @State private var isLoading = false
    /// Asking for more got nothing.
    @State private var isStuck = false

    var body: some View {
        let theme = Theme.of(model.kind)
        let ranked = Set(store.ranked(model.kind).map(\.id))
        let titles = model.titles(in: list, without: ranked) ?? []
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 12, alignment: .top)], spacing: 18) {
                ForEach(titles) { PosterCard(title: $0, kind: model.kind) }
            }
            .padding()
            if model.shelves[list.id]?.nextPage != nil {
                if isStuck {
                    VStack(spacing: 10) {
                        Text("Couldn’t load more. Check your connection and try again.").font(.subheadline).foregroundStyle(theme.muted).multilineTextAlignment(.center)
                        Button("Try again") { isStuck = false }.buttonStyle(.bordered)
                    }
                    .padding()
                } else {
                    // Asks again for every title added, until there are no more.
                    LazyVStack {
                        ProgressView().padding().task(id: titles.count) { loadMore(ranked) }
                    }
                }
            }
        }
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .navigationTitle(list.name)
        .navigationBarTitleDisplayMode(.inline)
        .noticeBar()
    }

    /// Goes on when the spinner scrolls away, so coming back to it isn't taken for a failure.
    private func loadMore(_ ranked: Set<TitleID>) {
        guard !isLoading else { return }
        isLoading = true
        Task {
            let shown = model.titles(in: list, without: ranked)?.count
            var page = model.shelves[list.id]?.nextPage
            while let asked = page {
                await model.loadMore(list, ranked: ranked)
                page = model.shelves[list.id]?.nextPage
                isStuck = page == asked
                // Pages of nothing but ranked titles add none to show, so on to the next.
                if isStuck || model.titles(in: list, without: ranked)?.count != shown { break }
            }
            isLoading = false
        }
    }
}

/// A poster that opens the title's page, with a bookmark for the watchlist and a
/// button to rank it at once.
private struct PosterCard: View {
    let title: Title
    let kind: MediaKind
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker

    var body: some View {
        let theme = Theme.of(kind)
        let isOnWatchlist = store.watchlist(kind).contains { $0.id == title.id }
        VStack(alignment: .leading, spacing: 0) {
            NavigationLink(value: TitleRef(title: title, kind: kind)) {
                VStack(alignment: .leading, spacing: 4) {
                    Poster(title: title)
                    // Room for two lines, so titles in a row line up.
                    ZStack(alignment: .topLeading) {
                        name("0\n0").hidden()
                        name(title.title).lineLimit(2).multilineTextAlignment(.leading)
                    }
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel("\(title.title), \(title.year)\(isOnWatchlist ? ", on your watchlist" : "")")
            .accessibilityAction(named: "Rank") { ranker.start(title, in: kind) }
            .accessibilityAction(named: isOnWatchlist ? "Remove from watchlist" : "Add to watchlist") { ranker.toggleWatchlist(title, in: kind) }
            HStack(spacing: 4) {
                Text(title.year).font(.caption2).foregroundStyle(theme.muted)
                Spacer(minLength: 0)
                Button { ranker.start(title, in: kind) } label: {
                    Text("Rank").font(.caption.bold()).foregroundStyle(theme.accentText).fixedSize()
                        .padding(.horizontal, 10).padding(.vertical, 4).background(theme.accent.opacity(0.14), in: .capsule)
                        .padding(.vertical, 6).tapArea(4, 4)
                }
                .accessibilityHidden(true) // the poster's own action does this
            }
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        }
        // Or a row as tall as its first card squeezes the posters of the others.
        .fixedSize(horizontal: false, vertical: true)
        .buttonStyle(.plain)
        .overlay(alignment: .topTrailing) {
            Button { ranker.toggleWatchlist(title, in: kind) } label: {
                Image(systemName: isOnWatchlist ? "bookmark.fill" : "bookmark")
                    .font(.footnote.bold()).foregroundStyle(isOnWatchlist ? .yellow : .white)
                    .frame(width: 28, height: 28).background(.black.opacity(0.55), in: .circle)
                    .padding(6)
                    .tapArea(2, 2)
            }
            .buttonStyle(.plain)
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            .accessibilityHidden(true) // the poster's own action does this
        }
    }

    private func name(_ text: String) -> Text { Text(text).font(.system(.caption, design: .serif, weight: .semibold)) }
}
