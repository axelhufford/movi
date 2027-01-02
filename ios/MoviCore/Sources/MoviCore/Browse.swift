import Foundation

/// One of the lists people choose titles from, as on the website's front page.
public struct BrowseList: Hashable, Identifiable, Sendable {
    public enum Source: Hashable, Sendable {
        /// Titles like the ones at the top of someone's ranking.
        case forYou
        case popular, acclaimed
        case newReleases(since: Int)
        case genre(id: Int)
        case classics(through: Int)
    }

    public let name: String
    public let source: Source
    public let isTV: Bool
    public var id: String { name }

    public static func all(isTV: Bool, year: Int) -> [BrowseList] {
        let genres = isTV ? [("Drama", 18), ("Comedy", 35), ("Animation", 16), ("Sci-Fi & Fantasy", 10765)]
            : [("Horror", 27), ("Animation", 16), ("Comedy", 35), ("Romance", 10749)]
        let sources: [(String, Source)] = [
            (isTV ? "Shows You May Like" : "Movies You May Like", .forYou),
            ("Popular", .popular), ("Highest Rated", .acclaimed), ("New Releases", .newReleases(since: year - 1)),
        ] + genres.map { ($0.0, .genre(id: $0.1)) } + [("Classics", .classics(through: isTV ? 2005 : 1990))]
        return sources.map { BrowseList(name: $0.0, source: $0.1, isTV: isTV) }
    }

    /// Where TMDB keeps this list. `.forYou` is put together from several requests.
    public var endpoint: TMDBEndpoint? {
        let type = isTV ? "tv" : "movie", date = isTV ? "first_air_date" : "primary_release_date"
        return switch source {
        case .forYou: nil
        case .popular: TMDBEndpoint("\(type)/popular")
        case .acclaimed: TMDBEndpoint("\(type)/top_rated")
        case .newReleases(let year): TMDBEndpoint("discover/\(type)", ["sort_by": "popularity.desc", "\(date).gte": "\(year)-01-01"])
        case .genre(let id): TMDBEndpoint("discover/\(type)", ["sort_by": "popularity.desc", "with_genres": "\(id)"])
        case .classics(let year): TMDBEndpoint("discover/\(type)", ["sort_by": "vote_count.desc", "\(date).lte": "\(year)-12-31"])
        }
    }

    /// The same list from the titles bundled with the app, for when there is no
    /// connection. The bundle has no ratings, so nothing can be called acclaimed.
    public func bundled(from catalog: [Title], popular: [TitleID], ranked: [Title]) -> [Title] {
        switch source {
        case .forYou:
            guard ranked.count >= Self.enoughToSuggest else { return [] }
            let liked = ranked.prefix((ranked.count + 1) / 2)
            let genres = Self.mostCommon(liked.map(\.genre).filter { !$0.isEmpty }, 3)
            let decades = Self.mostCommon(liked.compactMap { Int($0.year).map { $0 / 10 } }, 3)
            return catalog.filter { title in genres.contains(title.genre) && (Int(title.year).map { decades.contains($0 / 10) } ?? false) }
        case .popular:
            let byID = Dictionary(catalog.map { ($0.id, $0) }) { first, _ in first }
            var seen = Set<TitleID>()
            return popular.filter { seen.insert($0).inserted }.compactMap { byID[$0] }
        case .acclaimed: return []
        case .newReleases(let year): return catalog.filter { Int($0.year).map { $0 >= year } ?? false }
        case .genre(let id):
            let name = tmdbGenres(isTV: isTV)[id]
            return catalog.filter { $0.genre == name }
        case .classics(let year): return catalog.filter { Int($0.year).map { $0 <= year } ?? false }
        }
    }

    /// How many ranked titles it takes before there is anything to go on.
    public static let enoughToSuggest = 3

    /// The favorites to ask TMDB for titles like.
    public static func favorites(_ ranked: [Title]) -> [Int] {
        guard ranked.count >= enoughToSuggest else { return [] }
        return Array(ranked.prefix(10).compactMap { if case .tmdb(let id) = $0.id { id } else { nil } }.prefix(5))
    }

    /// Takes turns between the favorites, so the first doesn't fill the list.
    public static func mixed(_ lists: [[Title]]) -> [Title] {
        var seen = Set<TitleID>(), result: [Title] = []
        for index in 0..<(lists.map(\.count).max() ?? 0) {
            for list in lists where index < list.count && seen.insert(list[index].id).inserted { result.append(list[index]) }
        }
        return result
    }

    private static func mostCommon<T: Hashable & Comparable>(_ values: [T], _ count: Int) -> Set<T> {
        let counts = Dictionary(values.map { ($0, 1) }, uniquingKeysWith: +)
        return Set(counts.sorted { ($0.value, $1.key) > ($1.value, $0.key) }.prefix(count).map(\.key))
    }
}

public struct TMDBEndpoint: Hashable, Sendable {
    public let path: String
    public let query: [String: String]

    public init(_ path: String, _ query: [String: String] = [:]) {
        self.path = path
        self.query = query
    }

    /// TMDB's "recommendations" are much closer in taste than its "similar" list.
    public static func recommended(for id: Int, isTV: Bool) -> TMDBEndpoint { TMDBEndpoint("\(isTV ? "tv" : "movie")/\(id)/recommendations") }

    public static func details(_ id: Int, isTV: Bool) -> TMDBEndpoint {
        TMDBEndpoint("\(isTV ? "tv" : "movie")/\(id)", ["append_to_response": "credits,watch/providers"])
    }

    public static func search(_ text: String, isTV: Bool) -> TMDBEndpoint {
        TMDBEndpoint("search/\(isTV ? "tv" : "movie")", ["query": text, "include_adult": "false"])
    }

    /// Films of this name, perhaps only from a year.
    public static func film(_ name: String, _ when: FilmYear) -> TMDBEndpoint {
        let year: [String: String] = switch when {
        case .firstOut(let year): ["primary_release_year": year]
        case .anyRelease(let year): ["year": year]
        case .any: [:]
        }
        let search = search(name, isTV: false)
        return TMDBEndpoint(search.path, search.query.merging(year) { $1 })
    }

    public func url(key: String, page: Int = 1) -> URL {
        var parts = URLComponents(string: "https://api.themoviedb.org/3/\(path)")!
        let all = query.merging(["api_key": key, "language": "en-US", "page": "\(page)"]) { $1 }
        parts.queryItems = all.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        return parts.url!
    }
}

/// A page of TMDB titles, with the fields a profile stores.
public struct TMDBPage: Sendable {
    /// All of them, as a search or an import needs.
    public let titles: [Title]
    /// What each is called in its own language, in the same order. Not kept in any list.
    public let originalNames: [String]
    /// The ones to browse: those lists are walls of posters.
    public var browsable: [Title] { titles.filter { $0.poster != nil } }
    public let totalPages: Int

    /// Without `originalNames`, they go by the same names.
    public init(titles: [Title], originalNames: [String]? = nil, totalPages: Int) {
        self.titles = titles
        self.originalNames = originalNames ?? titles.map(\.title)
        self.totalPages = totalPages
    }

    public init(_ data: Data, isTV: Bool) throws {
        struct Entry: Decodable {
            let id: Int
            let title, name, original_title, original_name, release_date, first_air_date, poster_path: String?
            let genre_ids: [Int]?
            let vote_average: Double?
        }
        // One odd entry mustn't lose the page.
        struct Tolerant: Decodable {
            let entry: Entry?
            init(from decoder: Decoder) { entry = try? Entry(from: decoder) }
        }
        struct Page: Decodable { let results: [Tolerant]; let total_pages: Int? }
        let page = try JSONDecoder().decode(Page.self, from: data)
        let genres = tmdbGenres(isTV: isTV)
        let found = page.results.compactMap(\.entry).compactMap { entry -> (Title, String)? in
            guard let title = isTV ? entry.name : entry.title, !title.isEmpty else { return nil }
            let rating = entry.vote_average.flatMap { $0 == 0 ? nil : $0 }
            return (Title(id: .tmdb(entry.id), title: title, year: String(((isTV ? entry.first_air_date : entry.release_date) ?? "").prefix(4)),
                          genre: entry.genre_ids?.first.flatMap { genres[$0] } ?? "Drama", poster: entry.poster_path, rating: rating),
                    (isTV ? entry.original_name : entry.original_title) ?? "")
        }
        titles = found.map(\.0)
        originalNames = found.map(\.1)
        totalPages = page.total_pages ?? 1
    }
}

/// The website's GENRE_MAP and TV_GENRE_MAP.
func tmdbGenres(isTV: Bool) -> [Int: String] { isTV ? tvGenres : movieGenres }

private let movieGenres = [28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama",
    10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-Fi",
    10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western"]
private let tvGenres = [10759: "Action & Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama",
    10751: "Family", 10762: "Kids", 9648: "Mystery", 10763: "News", 10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap",
    10767: "Talk", 10768: "War & Politics", 37: "Western"]
