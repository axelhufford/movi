import Foundation
import MoviCore
import Observation

/// The lists to choose movies (or shows) from: TMDB's when there is a connection,
/// otherwise the same lists from the titles bundled with the app.
@Observable
final class BrowseModel {
    struct Shelf {
        var titles: [Title]
        /// The next TMDB page, or nil when there are no more to get.
        var nextPage: Int?
    }

    let kind: MediaKind
    let lists: [BrowseList]
    /// A list with no shelf yet is still loading.
    private(set) var shelves: [BrowseList.ID: Shelf] = [:]
    private(set) var isOffline = false

    @ObservationIgnored private let source: any TitleSource
    @ObservationIgnored private var loading: Task<Void, Never>?
    @ObservationIgnored private var loadedAt: Date?
    @ObservationIgnored private var favorites: [Int]?
    @ObservationIgnored private var loadingMore: Set<BrowseList.ID> = []

    /// Enough unranked titles for a row to be worth scrolling.
    private nonisolated static let enough = 20
    private nonisolated static let mostPages = 6

    init(kind: MediaKind, source: any TitleSource = TMDB(), year: Int = Calendar(identifier: .gregorian).component(.year, from: .now)) {
        self.kind = kind
        self.source = source
        lists = BrowseList.all(isTV: kind == .tv, year: year)
    }

    /// Titles still to rank. Ranking one takes it out of the lists.
    func titles(in list: BrowseList, without ranked: Set<TitleID>) -> [Title]? {
        shelves[list.id]?.titles.filter { !ranked.contains($0.id) }
    }

    /// Gets lists that are missing or an hour old, and new suggestions when the top
    /// of the ranking has changed.
    func load(ranked: [Title], force: Bool = false) async {
        var hasWaited = false
        while let loading {
            hasWaited = true
            await loading.value
        }
        let isFresh = loadedAt.map { $0.timeIntervalSinceNow > -3600 } ?? false
        let favorites = BrowseList.favorites(ranked)
        let wanted = lists.filter { list in
            // After waiting, only what the last load didn't cover.
            force || (!isFresh && !hasWaited) || (list.source == .forYou && favorites != self.favorites)
        }
        guard !wanted.isEmpty else { return }
        // Its own task, so leaving the screen doesn't look like losing the connection.
        let task = Task {
            await fetch(wanted, ranked: ranked, favorites: favorites, everything: wanted.count == lists.count)
            loading = nil
        }
        loading = task
        await task.value
    }

    private func fetch(_ wanted: [BrowseList], ranked: [Title], favorites: [Int], everything: Bool) async {
        let rankedIDs = Set(ranked.map(\.id))
        var reached = false, failed = false
        await withTaskGroup(of: (BrowseList, Shelf?).self) { group in
            for list in wanted {
                group.addTask { [source] in (list, try? await Self.shelf(list, favorites: favorites, ranked: rankedIDs, from: source)) }
            }
            for await (list, shelf) in group {
                if let shelf {
                    shelves[list.id] = shelf
                    // Suggestions need no request until there is a ranking.
                    if !(list.source == .forYou && favorites.isEmpty) { reached = true }
                } else {
                    failed = true
                    // Anything already showing is better than the bundled list.
                    if shelves[list.id] == nil {
                        shelves[list.id] = Shelf(titles: Array(await Catalog.bundled(list, ranked: ranked).filter { !rankedIDs.contains($0.id) }.prefix(200)))
                    }
                }
            }
        }
        if reached || failed { isOffline = !reached }
        if everything { loadedAt = failed ? nil : .now }
        self.favorites = failed ? nil : favorites
    }

    private nonisolated static func shelf(_ list: BrowseList, favorites: [Int], ranked: Set<TitleID>, from source: any TitleSource) async throws -> Shelf {
        guard let endpoint = list.endpoint else { return try await suggestions(list, favorites: favorites, ranked: ranked, from: source) }
        var titles: [Title] = [], page = 1
        // Someone who has ranked hundreds needs more pages to find ones they haven't.
        while true {
            let next = try await source.page(endpoint, page, isTV: list.isTV)
            titles = BrowseList.mixed([titles + next.titles])
            page += 1
            if page > next.totalPages { return Shelf(titles: titles) }
            let unranked = titles.count { !ranked.contains($0.id) }
            if unranked >= enough || page > mostPages { return Shelf(titles: titles, nextPage: page) }
        }
    }

    private nonisolated static func suggestions(_ list: BrowseList, favorites: [Int], ranked: Set<TitleID>, from source: any TitleSource) async throws -> Shelf {
        let found = try await withThrowingTaskGroup(of: (Int, [Title]).self) { group in
            for (index, id) in favorites.enumerated() {
                group.addTask { (index, try await source.page(.recommended(for: id, isTV: list.isTV), 1, isTV: list.isTV).titles) }
            }
            var found = Array(repeating: [Title](), count: favorites.count)
            for try await (index, titles) in group { found[index] = titles }
            return found
        }
        return Shelf(titles: BrowseList.mixed(found).filter { !ranked.contains($0.id) })
    }

    /// Adds to a list someone has scrolled to the end of.
    func loadMore(_ list: BrowseList, ranked: Set<TitleID>) async {
        guard let endpoint = list.endpoint, shelves[list.id]?.nextPage != nil, loadingMore.insert(list.id).inserted else { return }
        defer { loadingMore.remove(list.id) }
        let task = Task {
            for _ in 0..<Self.mostPages {
                guard let page = shelves[list.id]?.nextPage,
                      let next = try? await source.page(endpoint, page, isTV: list.isTV),
                      // The list may have been replaced meanwhile.
                      var shelf = shelves[list.id], shelf.nextPage == page else { return }
                let before = shelf.titles.count { !ranked.contains($0.id) }
                shelf.titles = BrowseList.mixed([shelf.titles + next.titles])
                shelf.nextPage = page < next.totalPages ? page + 1 : nil
                shelves[list.id] = shelf
                if shelf.titles.count(where: { !ranked.contains($0.id) }) > before { return }
            }
        }
        await task.value
    }

    /// A title in full, from its id: from TMDB, or the ones bundled with the app.
    func details(_ id: TitleID) async -> Title? {
        guard case .tmdb(let number) = id else { return nil }
        if let info = try? await source.details(number, isTV: kind == .tv) { return info.title }
        return Catalog.titles(kind).first { $0.id == id }
    }

    /// Nil when TMDB couldn't be reached, which isn't the same as finding nothing.
    func search(_ text: String) async -> [Title]? {
        try? await source.page(.search(text, isTV: kind == .tv), 1, isTV: kind == .tv).titles
    }
}
