import Foundation
import Testing
@testable import MoviCore

struct BrowseTests {
    private func title(_ id: Int, _ genre: String = "Drama", _ year: String = "1994") -> Title {
        Title(id: .tmdb(id), title: "T\(id)", year: year, genre: genre, poster: "/p")
    }
    private func list(_ source: BrowseList.Source, isTV: Bool = false) -> BrowseList { BrowseList(name: "x", source: source, isTV: isTV) }

    @Test func everyListButSuggestionsComesFromTMDB() {
        for isTV in [false, true] {
            let lists = BrowseList.all(isTV: isTV, year: 2026)
            #expect(lists.count == 9)
            #expect(Set(lists.map(\.id)).count == lists.count)
            #expect(lists.filter { $0.endpoint == nil }.map(\.source) == [.forYou])
            // Every genre list names a genre TMDB has.
            for case .genre(let id) in lists.map(\.source) { #expect(tmdbGenres(isTV: isTV)[id] != nil) }
        }
        #expect(list(.newReleases(since: 2025), isTV: true).endpoint?.query["first_air_date.gte"] == "2025-01-01")
        #expect(list(.classics(through: 1990)).endpoint?.query["primary_release_date.lte"] == "1990-12-31")
    }

    @Test func readsATMDBPage() throws {
        let movies = Data(#"{"page":1,"total_pages":7,"results":[{"id":1,"title":"A","release_date":"1999-03-01","genre_ids":[878,28],"poster_path":"/a.jpg","vote_average":7.5},{"id":2,"title":"No poster","poster_path":null},{"id":4,"title":""},{"id":"bad"},{"id":3,"title":"B","genre_ids":[],"poster_path":"/b.jpg","vote_average":0}]}"#.utf8)
        let page = try TMDBPage(movies, isTV: false)
        #expect(page.totalPages == 7)
        #expect(page.titles == [Title(id: 1, title: "A", year: "1999", genre: "Sci-Fi", poster: "/a.jpg", rating: 7.5),
                                Title(id: 2, title: "No poster", genre: "Drama"),
                                Title(id: 3, title: "B", year: "", genre: "Drama", poster: "/b.jpg", rating: nil)])
        #expect(page.browsable.map(\.id) == [1, 3])
        let shows = Data(#"{"results":[{"id":1,"name":"S","first_air_date":"2018-06-03","genre_ids":[10765],"poster_path":"/s.jpg","vote_average":8}]}"#.utf8)
        #expect(try TMDBPage(shows, isTV: true).titles == [Title(id: 1, title: "S", year: "2018", genre: "Sci-Fi & Fantasy", poster: "/s.jpg", rating: 8)])
        // TMDB's error answers aren't an empty list.
        #expect(throws: (any Error).self) { try TMDBPage(Data(#"{"success":false}"#.utf8), isTV: false) }
    }

    @Test func searchTextIsEscaped() {
        #expect(TMDBEndpoint.search("fast & furious", isTV: false).url(key: "k").absoluteString
            == "https://api.themoviedb.org/3/search/movie?api_key=k&include_adult=false&language=en-US&page=1&query=fast%20%26%20furious")
    }

    @Test func bundledListsWorkOffline() {
        let catalog = [title(1, "Horror", "1980"), title(2, "Comedy", "2026"), title(3, "Horror", "2025"), title(4, "Drama", "")]
        func ids(_ source: BrowseList.Source) -> [TitleID] { list(source).bundled(from: catalog, popular: [3, 9, 1, 3], ranked: []).map(\.id) }
        #expect(ids(.popular) == [3, 1])
        #expect(ids(.genre(id: 27)) == [1, 3])
        #expect(ids(.newReleases(since: 2025)) == [2, 3])
        #expect(ids(.classics(through: 1990)) == [1])
        #expect(ids(.acclaimed).isEmpty)
        #expect(ids(.forYou).isEmpty)
    }

    @Test func suggestionsFollowTheTopOfTheRanking() {
        let ranked = [title(10, "Horror", "1985"), title(11, "Horror", "1981"), title(12, "Comedy", "2020"), title(13, "Western", "1950")]
        let catalog = [title(1, "Horror", "1988"), title(2, "Western", "1951"), title(3, "Horror", "2021")]
        #expect(list(.forYou).bundled(from: catalog, popular: [], ranked: ranked).map(\.id) == [1])
        #expect(BrowseList.favorites(ranked) == [10, 11, 12, 13])
        #expect(BrowseList.favorites(Array(ranked.prefix(2))).isEmpty)
        // Titles someone typed in aren't TMDB's.
        #expect(BrowseList.favorites([Title(id: "custom_1")] + ranked) == [10, 11, 12, 13])
        #expect(BrowseList.mixed([[title(1), title(2), title(3)], [title(4), title(1)], []]).map(\.id) == [1, 4, 2, 3])
    }
}
