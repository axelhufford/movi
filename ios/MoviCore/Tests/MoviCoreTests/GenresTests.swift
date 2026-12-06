import Foundation
import Testing
@testable import MoviCore

struct GenresTests {
    private func title(_ id: TitleID, _ genre: String) -> Title { Title(id: id, title: "T\(id)", genre: genre) }

    @Test func looksUpGenresBeforeTheStoredOne() {
        let gump = title(13, "Comedy")
        #expect(Genres.of(gump, known: ["Comedy", "Drama", "Romance"]) == ["Comedy", "Drama", "Romance"])
        // Not looked up yet, or TMDB had none: the one the profile keeps.
        #expect(Genres.of(gump, known: nil) == ["Comedy"])
        #expect(Genres.of(gump, known: []) == ["Comedy"])
        // Typed-in titles can keep several; an empty one has none.
        #expect(Genres.of(title("custom_1", "Horror, Comedy ,"), known: nil) == ["Horror", "Comedy"])
        #expect(Genres.of(title("custom_2", ""), known: nil) == [])
    }

    @Test func countsEachGenreOncePerTitleMostFirst() {
        let list = [title(1, "Animation"), title(2, "Comedy"), title(3, "Drama"), title(4, "Animation")]
        let known: [TitleID: [String]] = [1: ["Animation", "Comedy", "Family"], 2: ["Comedy", "Comedy"], 4: ["Animation", "Family"]]
        let counted = Genres.counted(list) { known[$0] }
        #expect(counted.map(\.name) == ["Animation", "Comedy", "Family", "Drama"])
        #expect(counted.map(\.count) == [2, 2, 2, 1])
        #expect(Genres.counted([]) { _ in nil }.isEmpty)
    }

    @Test func readsTMDBGenresWithTheWebsitesNames() throws {
        let movie = Data(#"{"id":11,"title":"Star Wars","genres":[{"id":12,"name":"Adventure"},{"id":28,"name":"Action"},{"id":878,"name":"Science Fiction"}]}"#.utf8)
        #expect(try Genres.parse(movie, isTV: false) == ["Adventure", "Action", "Sci-Fi"])
        let show = Data(#"{"id":1,"name":"S","genres":[{"id":10765,"name":"Sci-Fi & Fantasy"},{"id":99999,"name":"Brand New"}]}"#.utf8)
        #expect(try Genres.parse(show, isTV: true) == ["Sci-Fi & Fantasy", "Brand New"])
        #expect(try Genres.parse(Data(#"{"id":2,"title":"None"}"#.utf8), isTV: false) == [])
        // TMDB's error answers aren't "no genres".
        #expect(throws: (any Error).self) { try Genres.parse(Data(#"{"success":false,"status_code":34}"#.utf8), isTV: false) }
        #expect(TMDBEndpoint.genres(11, isTV: false).url(key: "k").absoluteString
            == "https://api.themoviedb.org/3/movie/11?api_key=k&language=en-US&page=1")
    }
}

struct SubsetMoveTests {
    /// Moves as SwiftUI's lists and LibraryStore.move do.
    private func moved(_ list: [String], _ source: IndexSet, _ destination: Int) -> [String] {
        var list = list
        let moving = source.map { list[$0] }
        for index in source.sorted(by: >) { list.remove(at: index) }
        list.insert(contentsOf: moving, at: destination - source.filter { $0 < destination }.count)
        return list
    }

    /// Drags among the shown titles, then applies the move to the whole list.
    private func drag(_ list: [String], showing shown: [Int], _ source: IndexSet, _ destination: Int) -> [String] {
        guard let move = wholeListMove(from: source, to: destination, shown: shown) else { return list }
        return moved(list, move.source, move.destination)
    }

    @Test func aDraggedTitleLandsNextToTheOneItWasDroppedBy() {
        let list = ["A", "b", "C", "d", "E", "f"]
        let comedies = [0, 2, 4] // A, C and E
        // Up: E dropped in front of A goes just above A.
        #expect(drag(list, showing: comedies, [2], 0) == ["E", "A", "b", "C", "d", "f"])
        // Down: A dropped in front of E goes just above E.
        #expect(drag(list, showing: comedies, [0], 2) == ["b", "C", "d", "A", "E", "f"])
        // To the end: just below the last one shown, ahead of titles not shown.
        #expect(drag(list, showing: comedies, [0], 3) == ["b", "C", "d", "E", "A", "f"])
        // Among the shown titles, the order is what the drag showed.
        for (source, destination) in [(0, 2), (0, 3), (2, 0), (1, 3), (1, 0)] {
            let after = drag(list, showing: comedies, [source], destination)
            #expect(after.filter { $0 == $0.uppercased() } == moved(["A", "C", "E"], [source], destination))
            #expect(after.filter { $0 == $0.lowercased() } == ["b", "d", "f"])
        }
    }

    @Test func dropsInPlaceChangeNothingAndOddOnesAreRefused() {
        let list = ["A", "b", "C"]
        #expect(drag(list, showing: [0, 2], [0], 0) == list)
        #expect(drag(list, showing: [0, 2], [0], 1) == list)
        #expect(wholeListMove(from: [0], to: 0, shown: []) == nil)
        #expect(wholeListMove(from: [2], to: 0, shown: [0, 2]) == nil)
        #expect(wholeListMove(from: [0], to: 3, shown: [0, 2]) == nil)
    }
}

/// The answers the website's src/core/genres.mjs gave (shared/fixtures/genres.json).
@Test func genresMatchTheWebsite() throws {
    struct Count: Decodable, Equatable { let name: String; let count: Int }
    struct Moved: Decodable { let source: [Int]; let destination: Int; let ids: [TitleID] }
    struct Move: Decodable { let source: [Int]; let destination: Int; let moved: Moved? }
    struct Case: Decodable { let list: [Title]; let known: [String: [String]]; let counted: [Count]; let genre: String; let shown: [Int]; let moves: [Move] }
    var moved = 0
    for c in try fixture("genres", as: [Case].self) {
        let known = { (id: TitleID) in c.known[id.description] }
        #expect(Genres.counted(c.list, known: known).map { Count(name: $0.name, count: $0.count) } == c.counted)
        #expect(c.list.indices.filter { Genres.of(c.list[$0], known: known(c.list[$0].id)).contains(c.genre) } == c.shown)
        for m in c.moves {
            let move = wholeListMove(from: IndexSet(m.source), to: m.destination, shown: c.shown)
            #expect(move.map { Array($0.source) } == m.moved?.source)
            #expect(move?.destination == m.moved?.destination)
            if let move, let expected = m.moved {
                // As LibraryStore.move applies it.
                var list = c.list.map(\.id)
                let moving = move.source.map { list[$0] }
                for index in move.source.sorted(by: >) { list.remove(at: index) }
                list.insert(contentsOf: moving, at: move.destination - move.source.filter { $0 < move.destination }.count)
                #expect(list == expected.ids)
                moved += 1
            }
        }
    }
    #expect(moved > 40)
}
