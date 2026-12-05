import Foundation

/// What TMDB says about a title, for its page.
public struct TitleInfo: Equatable, Sendable {
    /// With the fields a profile stores.
    public let title: Title
    public var overview = ""
    /// Directors of a movie, creators of a show.
    public var makers: [String] = []
    public var cast: [String] = []
    /// In minutes.
    public var runtime: Int?
    public var seasons: Int?
    /// Where to watch it, by country code.
    public var watch: [String: WatchOptions] = [:]

    public init(title: Title, overview: String = "", makers: [String] = [], cast: [String] = [], runtime: Int? = nil, seasons: Int? = nil) {
        self.title = title
        self.overview = overview
        self.makers = makers
        self.cast = cast
        self.runtime = runtime
        self.seasons = seasons
    }

    public init(_ data: Data, isTV: Bool) throws {
        struct Genre: Decodable { let id: Int; let name: String }
        struct Entry: Decodable {
            let id: Int
            let title, name, release_date, first_air_date, poster_path: String?
            let genres: [Genre]?
            let vote_average: Double?
        }
        // Apart from the basics, so an odd answer here costs only itself.
        struct Name: Decodable { let name: String; let job: String? }
        struct Credits: Decodable { let cast, crew: [Name]? }
        struct Extra: Decodable { let overview: String? }
        struct Length: Decodable { let runtime, number_of_seasons: Int?; let episode_run_time: [Int]? }
        struct People: Decodable { let credits: Credits?; let created_by: [Name]? }
        let decoder = JSONDecoder()
        let entry = try decoder.decode(Entry.self, from: data)
        guard let name = isTV ? entry.name : entry.title else { throw CocoaError(.coderReadCorrupt) }
        let genre = entry.genres?.first
        title = Title(id: .tmdb(entry.id), title: name, year: String(((isTV ? entry.first_air_date : entry.release_date) ?? "").prefix(4)),
                      genre: genre.map { tmdbGenres(isTV: isTV)[$0.id] ?? $0.name } ?? "Drama", poster: entry.poster_path,
                      rating: entry.vote_average.flatMap { $0 == 0 ? nil : $0 })
        overview = (try? decoder.decode(Extra.self, from: data))?.overview ?? ""
        let length = try? decoder.decode(Length.self, from: data), people = try? decoder.decode(People.self, from: data)
        runtime = [length?.runtime, length?.episode_run_time?.first].compactMap { $0 }.first { $0 > 0 }
        seasons = length?.number_of_seasons.flatMap { $0 > 0 ? $0 : nil }
        makers = isTV ? people?.created_by?.map(\.name) ?? [] : people?.credits?.crew?.filter { $0.job == "Director" }.map(\.name) ?? []
        cast = people?.credits?.cast?.prefix(5).map(\.name) ?? []
        let all = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["watch/providers"] as? [String: Any]
        if let results = all?["results"] as? [String: Any] {
            for region in results.keys { watch[region.uppercased()] = watchOptions(results, region: region) }
        }
    }

    /// 2h 19m.
    public var length: String? {
        runtime.map { $0 < 60 ? "\($0)m" : $0 % 60 == 0 ? "\($0 / 60)h" : "\($0 / 60)h \($0 % 60)m" }
    }
}

/// A title's own page on the website. Titles someone typed in have none.
public func titleLink(_ id: TitleID, isTV: Bool) -> URL? {
    guard case .tmdb(let number) = id else { return nil }
    return URL(string: "https://movirank.com/\(isTV ? "tv" : "movie")/\(number)")
}
