import Foundation
import MoviCore
import Testing
@testable import Movi

struct WidgetTests {
    private let folder: URL
    init() throws {
        folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    private func titles(_ count: Int) -> [Title] { (0..<count).map { Title(id: .tmdb($0 + 1), title: "T\($0 + 1)", year: "1999", poster: "/p\($0 + 1).jpg") } }

    private func library() -> Library {
        var library = Library()
        library.movies = titles(20)
        library.tvShows = titles(1)
        library.watchlist = titles(3)
        return library
    }

    @Test func holdsTheTopOfEachRankingWithScores() {
        let part = WidgetSnapshot(library()).part(.ranked, .movies)
        #expect(part.count == 20)
        #expect(part.items.count == WidgetSnapshot.length)
        #expect(part.items.map(\.rank) == (1...8).map { $0 })
        #expect(part.items.first?.score == 10 && part.items[1].score == score(index: 1, total: 20))
        #expect(WidgetSnapshot(library()).part(.ranked, .tv).items.map(\.title) == ["T1"])
    }

    @Test func holdsTheWatchlistNewestFirst() {
        let snapshot = WidgetSnapshot(library())
        #expect(snapshot.part(.watchlist, .movies).items.map(\.title) == ["T3", "T2", "T1"])
        #expect(snapshot.part(.watchlist, .movies).items.allSatisfy { $0.rank == nil && $0.score == nil })
        #expect(snapshot.part(.watchlist, .tv).items.isEmpty)
    }

    @Test func writesOnlyWhenSomethingItShowsChanged() {
        var library = library()
        #expect(WidgetSnapshot(library).write(to: folder))
        #expect(WidgetSnapshot.read(from: folder) == WidgetSnapshot(library))
        #expect(!WidgetSnapshot(library).write(to: folder))
        // A swap far down the list shows nowhere.
        library.movies.swapAt(15, 16)
        #expect(!WidgetSnapshot(library).write(to: folder))
        library.movies.swapAt(0, 1)
        #expect(WidgetSnapshot(library).write(to: folder))
    }

    @Test func emptiedListsEmptyTheWidget() {
        #expect(WidgetSnapshot(library()).write(to: folder))
        #expect(WidgetSnapshot(Library()).write(to: folder))
        #expect(WidgetSnapshot.read(from: folder)?.part(.ranked, .movies).items.isEmpty == true)
    }

    @Test func aMissingOrDamagedCopyIsNothing() throws {
        #expect(WidgetSnapshot.read(from: folder) == nil)
        try Data("not json".utf8).write(to: folder.appending(path: "widget.json"))
        #expect(WidgetSnapshot.read(from: folder) == nil)
        #expect(WidgetSnapshot(library()).write(to: folder))
        #expect(!WidgetSnapshot(library()).write(to: nil))
    }

    @Test func linksOpenTheListTheyName() {
        for list in [WidgetList.ranked, .watchlist] {
            for kind in MediaKind.allCases { #expect(WidgetLink(WidgetLink(list, kind).url) == WidgetLink(list, kind)) }
        }
        for other in ["movirank://ranked", "movirank://other/movies", "movirank://ranked/books", "https://ranked/movies", "com.googleusercontent.apps.x://ranked/movies"] {
            #expect(WidgetLink(URL(string: other)!) == nil, "\(other)")
        }
    }
}
