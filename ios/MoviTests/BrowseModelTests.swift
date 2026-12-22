import Foundation
import MoviCore
import Testing
@testable import Movi

/// Answers like TMDB, with five titles to a page, and perhaps one more without a poster.
private actor FakeSource: TitleSource {
    private(set) var asked: [String] = []
    private var isDown = false
    private let pages: Int
    private let hasBare: Bool

    init(pages: Int = 3, hasBare: Bool = false) {
        self.pages = pages
        self.hasBare = hasBare
    }
    func go(down: Bool) { isDown = down }
    func failIfDown() throws { if isDown { throw URLError(.notConnectedToInternet) } }
    func count(_ path: String) -> Int { asked.count { $0.hasPrefix(path) } }

    func page(_ endpoint: TMDBEndpoint, _ page: Int, isTV: Bool) throws -> TMDBPage {
        asked.append("\(endpoint.path)#\(page)")
        if isDown { throw URLError(.notConnectedToInternet) }
        let bare = hasBare ? [Title(id: .tmdb(page * 100 + 99), title: "Bare")] : []
        return TMDBPage(titles: bare + (0..<5).map { Title(id: .tmdb(page * 100 + $0), title: "T", poster: "/p") }, totalPages: pages)
    }
}

extension FakeSource {
    func details(_ id: Int, isTV: Bool) throws -> TitleInfo {
        try failIfDown()
        return TitleInfo(title: Title(id: .tmdb(id), title: "Full", year: "1999", genre: "Drama", poster: "/p", rating: 7))
    }
}

@MainActor
struct BrowseModelTests {
    private let source = FakeSource()
    private func list(_ model: BrowseModel, _ name: String) -> BrowseList { model.lists.first { $0.name == name }! }
    private func ranked(_ ids: [Int]) -> [Title] { ids.map { Title(id: .tmdb($0), title: "R", genre: "Drama") } }

    @Test func everyListFillsAndRankedTitlesLeave() async {
        let model = BrowseModel(kind: .movies, source: source)
        await model.load(ranked: ranked([100, 101]))
        #expect(model.shelves.count == model.lists.count)
        #expect(!model.isOffline)
        let popular = model.titles(in: list(model, "Popular"), without: [100, 101])
        #expect(popular?.count == 13)
        #expect(popular?.contains { $0.id == 100 } == false)
    }

    @Test func asksOnceUntilTheFavoritesChange() async {
        let model = BrowseModel(kind: .movies, source: source)
        await model.load(ranked: ranked([1, 2]))
        await model.load(ranked: ranked([1, 2]))
        #expect(await source.count("movie/popular#1") == 1)
        #expect(await source.count("movie/1/recommendations") == 0)
        await model.load(ranked: ranked([1, 2, 3]))
        #expect(await source.count("movie/popular#1") == 1)
        #expect(await source.count("movie/1/recommendations") == 1)
        #expect(model.titles(in: list(model, "Movies You May Like"), without: [])?.isEmpty == false)
        await model.load(ranked: ranked([1, 2, 3]), force: true)
        #expect(await source.count("movie/popular#1") == 2)
    }

    @Test func rankingsThatArriveWhileLoadingStillGetSuggestions() async {
        let model = BrowseModel(kind: .movies, source: source)
        let first = Task { await model.load(ranked: []) }
        await Task.yield()
        await model.load(ranked: ranked([1, 2, 3]))
        await first.value
        #expect(await source.count("movie/1/recommendations") == 1)
        #expect(model.titles(in: list(model, "Movies You May Like"), without: [])?.isEmpty == false)
        // Only what was missing is asked for.
        #expect(await source.count("movie/popular#1") == 1)
    }

    @Test func offlineShowsTheBundledTitlesThenRecovers() async {
        await source.go(down: true)
        let model = BrowseModel(kind: .tv, source: source)
        await model.load(ranked: [])
        #expect(model.isOffline)
        #expect((model.titles(in: list(model, "Popular"), without: [])?.count ?? 0) > 20)
        #expect(model.titles(in: list(model, "Critically Acclaimed"), without: [])?.isEmpty == true)
        await source.go(down: false)
        await model.load(ranked: [])
        #expect(!model.isOffline)
        #expect(model.titles(in: list(model, "Critically Acclaimed"), without: [])?.isEmpty == false)
        // Losing the connection later keeps what is showing.
        await source.go(down: true)
        await model.load(ranked: [], force: true)
        #expect(model.isOffline)
        #expect(model.titles(in: list(model, "Critically Acclaimed"), without: [])?.isEmpty == false)
    }

    @Test func scrollingToTheEndGetsMore() async {
        let source = FakeSource(pages: 50)
        let model = BrowseModel(kind: .movies, source: source)
        await model.load(ranked: [])
        let popular = list(model, "Popular")
        let before = model.shelves["Popular"]!
        #expect(before.titles.count == 20 && before.nextPage == 5)
        await model.loadMore(popular, ranked: [])
        #expect(model.shelves["Popular"]?.titles.count == 25)
        #expect(model.shelves["Popular"]?.nextPage == 6)
        // Nothing but ranked titles on the next page: look further.
        await model.loadMore(popular, ranked: Set((600..<605).map { .tmdb($0) }))
        #expect(model.shelves["Popular"]?.nextPage == 8)
        // Without a connection the list stays as it was.
        await source.go(down: true)
        await model.loadMore(popular, ranked: [])
        #expect(model.shelves["Popular"]?.titles.count == 35)
    }

    @Test func aTitleKnownOnlyByItsIdIsCompleted() async {
        let model = BrowseModel(kind: .movies, source: source)
        #expect(await model.details(12)?.title == "Full")
        #expect(await model.details("custom_1") == nil)
        await source.go(down: true)
        #expect(await model.details(12)?.title == "Finding Nemo") // bundled
        #expect(await model.details(999_999_999) == nil)
    }

    @Test func aSearchThatFailedIsNotAnEmptyOne() async {
        let model = BrowseModel(kind: .movies, source: source)
        #expect(await model.search("heat")?.isEmpty == false)
        await source.go(down: true)
        #expect(await model.search("heat") == nil)
    }

    @Test func onlySearchesShowTitlesWithoutAPoster() async {
        let model = BrowseModel(kind: .movies, source: FakeSource(pages: 50, hasBare: true))
        await model.load(ranked: ranked([1, 2, 3]))
        await model.loadMore(list(model, "Popular"), ranked: [])
        #expect(model.shelves["Popular"]?.titles.count == 25)
        #expect(model.shelves["Movies You May Like"]?.titles.isEmpty == false)
        #expect(model.shelves.values.allSatisfy { $0.titles.allSatisfy { $0.poster != nil } })
        #expect(await model.search("bare")?.contains { $0.title == "Bare" } == true)
    }

    @Test func aListEndsAtTheLastPage() async {
        let model = BrowseModel(kind: .movies, source: source)
        await model.load(ranked: [])
        #expect(model.shelves["Popular"]?.titles.count == 15)
        #expect(model.shelves["Popular"]?.nextPage == nil)
    }
}
