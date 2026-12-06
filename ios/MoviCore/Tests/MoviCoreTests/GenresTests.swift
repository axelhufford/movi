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
