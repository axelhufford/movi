import Foundation
import MoviCore
import Testing

@Test func statsMatch() throws {
    struct Item: Decodable { let id: Int, year, genre: String }
    struct Options: Decodable { let isTV: Bool, watchlist, nytSeen: Int }
    struct Insight: Decodable { let icon, text: String }
    struct Pair: Decodable {
        let name: String, count: Int
        init(from decoder: any Decoder) throws {
            var pair = try decoder.unkeyedContainer()
            name = try pair.decode(String.self)
            count = try pair.decode(Int.self)
        }
    }
    struct Expected: Decodable { let total, watchlist: Int, topGenre: String, genres, decades: [Pair], insights: [Insight] }
    struct Case: Decodable { let list: [Item], options: Options, known: [String: [String]], stats: Expected }
    let cases = try fixture("stats", as: [Case].self)
    #expect(cases.count >= 100)
    for c in cases {
        let titles = c.list.map { Title(id: .tmdb($0.id), title: "", year: $0.year, genre: $0.genre) }
        let s = Stats(titles, isTV: c.options.isTV, watchlist: c.options.watchlist, nytSeen: c.options.nytSeen) { c.known["\($0)"] }
        #expect(s.total == c.stats.total)
        #expect(s.watchlist == c.stats.watchlist)
        #expect(s.topGenre == c.stats.topGenre)
        #expect(s.genres.map(\.name) == c.stats.genres.map(\.name))
        #expect(s.genres.map(\.count) == c.stats.genres.map(\.count))
        #expect(s.decades.map(\.name) == c.stats.decades.map(\.name))
        #expect(s.decades.map(\.count) == c.stats.decades.map(\.count))
        #expect(s.insights.map(\.icon) == c.stats.insights.map(\.icon))
        #expect(s.insights.map(\.text) == c.stats.insights.map(\.text))
    }
}
