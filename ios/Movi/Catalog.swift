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
        let query = query.trimmingCharacters(in: .whitespaces)
        guard query.count >= 2 else { return [] }
        let wanted = key(query), titles = titles(kind)
        var starts: [Title] = [], contains: [Title] = []
        for (index, key) in (kind == .movies ? movieKeys : tvKeys).enumerated() {
            guard let range = key.firstRange(of: wanted) else { continue }
            if range.lowerBound == key.startIndex { starts.append(titles[index]) } else { contains.append(titles[index]) }
            // Nothing after these could be shown.
            if starts.count == limit { break }
        }
        return Array((starts + contains).prefix(limit))
    }

    /// What titles are searched by: without capitals or accents. As bytes, which is many
    /// times faster than comparing text.
    private static let movieKeys = movies.map { key($0.title) }
    private static let tvKeys = tv.map { key($0.title) }
    private static func key(_ text: String) -> [UInt8] { Array(text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).utf8) }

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
