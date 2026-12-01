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
                if query.isEmpty { shelves } else { SearchResults(query: query, model: model) }
            }
            .navigationTitle(model.kind.rawValue)
            .mainToolbar()
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for a \(model.kind.noun) to rank")
            .autocorrectionDisabled()
            .navigationDestination(for: BrowseList.self) { BrowseGrid(list: $0, model: model) }
            .rankedNotice()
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
                    Label("You're offline. These are the titles saved in the app.", systemImage: "wifi.slash")
                        .font(.footnote).foregroundStyle(theme.muted).padding(.horizontal)
                }
                ForEach(model.lists) { list in
                    let titles = model.titles(in: list, without: without)
                    if titles?.isEmpty != true, list.source != .forYou || ranked.count >= BrowseList.enoughToSuggest {
                        shelf(list, titles)
                    }
                }
                Text("Lists and posters are from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.")
                    .font(.caption2).foregroundStyle(theme.muted).padding(.horizontal)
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
                NavigationLink("See All", value: list)
                    .font(.subheadline.bold()).foregroundStyle(theme.accentText)
                    .disabled(titles == nil)
                    .accessibilityLabel("See all, \(list.name)")
            }
            .padding(.horizontal)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 12) {
                    if let titles {
                        ForEach(titles.prefix(30)) { PosterCard(title: $0, kind: model.kind).frame(width: 112) }
                    } else {
                        ForEach(0..<6, id: \.self) { _ in RoundedRectangle(cornerRadius: 8).fill(.quaternary).frame(width: 112, height: 168) }
                            .accessibilityHidden(true)
                    }
                }
                .padding(.horizontal)
            }
        }
    }
}

/// All of one list, getting more as it scrolls.
private struct BrowseGrid: View {
    let list: BrowseList
    let model: BrowseModel
    @Environment(LibraryStore.self) private var store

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
                // Asks again for every title added, until there are no more.
                LazyVStack { ProgressView().padding().task(id: titles.count) { await model.loadMore(list, ranked: ranked) } }
            }
        }
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .navigationTitle(list.name)
        .navigationBarTitleDisplayMode(.inline)
        .rankedNotice()
    }
}

/// A poster to tap to rank.
private struct PosterCard: View {
    let title: Title
    let kind: MediaKind
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker

    var body: some View {
        let theme = Theme.of(kind)
        let isOnWatchlist = store.library[keyPath: kind.watchlist.titles].contains { $0.id == title.id }
        Button { ranker.start(title) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Poster(title: title)
                    .overlay(alignment: .topTrailing) {
                        if isOnWatchlist {
                            Image(systemName: "bookmark.fill").font(.caption).foregroundStyle(.white)
                                .padding(6).background(.black.opacity(0.6), in: .circle).padding(6)
                        }
                    }
                // Room for two lines, so titles in a row line up, with the year right below.
                ZStack(alignment: .topLeading) {
                    VStack(alignment: .leading, spacing: 4) { name("0\n0"); year("0") }.hidden()
                    VStack(alignment: .leading, spacing: 4) {
                        name(title.title).lineLimit(2).multilineTextAlignment(.leading)
                        year(title.year).foregroundStyle(theme.muted)
                    }
                }
            }
            // Or a row as tall as its first card squeezes the posters of the others.
            .fixedSize(horizontal: false, vertical: true)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("Rank \(title.title), \(title.year)\(isOnWatchlist ? ", on your watchlist" : "")")
        .accessibilityAction { ranker.start(title) }
    }

    private func name(_ text: String) -> Text { Text(text).font(.system(.caption, design: .serif, weight: .semibold)) }
    private func year(_ text: String) -> Text { Text(text).font(.caption2) }
}

/// The titles in the app at once, then any others TMDB has.
private struct SearchResults: View {
    let query: String
    let model: BrowseModel
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var online: (query: String, titles: [Title]) = ("", [])

    var body: some View {
        let theme = Theme.of(model.kind)
        let text = query.trimmingCharacters(in: .whitespaces)
        let found = BrowseList.mixed([Catalog.search(query, in: model.kind) + (online.query == text ? online.titles : [])])
        let ranked = Set(store.ranked(model.kind).map(\.id))
        List(found) { title in
            Button { ranker.start(title) } label: {
                HStack(spacing: 12) {
                    TitleRow(title: title, theme: theme)
                    Text(ranked.contains(title.id) ? "Re-rank" : "Rank").font(.subheadline.bold()).foregroundStyle(theme.accentText)
                }
            }
            .listRowBackground(theme.surface)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .overlay { if found.isEmpty && online.query == text && text.count >= 2 { ContentUnavailableView.search(text: text) } }
        .task(id: text) {
            // Waits for a pause in typing.
            guard text.count >= 2, (try? await Task.sleep(for: .milliseconds(350))) != nil else { return }
            let titles = await model.search(text)
            if !Task.isCancelled { online = (text, titles) }
        }
    }
}
