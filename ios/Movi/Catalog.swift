import Foundation
import MoviCore

/// The titles bundled with the app, searchable without a connection.
nonisolated enum Catalog {
    static let movies = load("movies")
    static let tv = load("tvshows")
    private static let popular = load("popular", [String: [TitleID]].self) ?? [:]

    @concurrent static func warmUp() async { _ = (movieKeys.count, tvKeys.count) }

    static func titles(_ kind: MediaKind) -> [Title] { kind == .movies ? movies : tv }

    /// What a browsing list holds without a connection.
    @concurrent static func bundled(_ list: BrowseList, ranked: [Title]) async -> [Title] {
        list.bundled(from: list.isTV ? tv : movies, popular: popular[list.isTV ? "tv" : "movies"] ?? [], ranked: ranked)
    }

    /// Off the main thread, so typing never waits for it.
    @concurrent static func find(_ query: String, in kind: MediaKind) async -> [Title] { search(query, in: kind) }

    static func search(_ query: String, in kind: MediaKind, limit: Int = 30) -> [Title] {
        let titles = titles(kind)
        return searchTitles(query, keys: kind == .movies ? movieKeys : tvKeys, limit: limit).map { titles[$0] }
    }

    private static let movieKeys = movies.map { titleKey($0.title) }
    private static let tvKeys = tv.map { titleKey($0.title) }

    private static func load(_ name: String) -> [Title] { load(name, [Title].self) ?? [] }

    private static func load<T: Decodable>(_ name: String, _ type: T.Type) -> T? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let value = try? JSONDecoder().decode(type, from: data) else {
            assertionFailure("Missing or damaged \(name).json")
            return nil
        }
        return value
    }
}
