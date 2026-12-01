import Foundation
import MoviCore

/// The titles bundled with the app, searchable without a connection.
nonisolated enum Catalog {
    static let movies = load("movies")
    static let tv = load("tvshows")
    private static let popular = load("popular", [String: [TitleID]].self) ?? [:]

    @concurrent static func warmUp() async { _ = (movies.count, tv.count) }

    static func titles(_ kind: MediaKind) -> [Title] { kind == .movies ? movies : tv }

    /// What a browsing list holds without a connection.
    @concurrent static func bundled(_ list: BrowseList, ranked: [Title]) async -> [Title] {
        list.bundled(from: list.isTV ? tv : movies, popular: popular[list.isTV ? "tv" : "movies"] ?? [], ranked: ranked)
    }

    static func search(_ query: String, in kind: MediaKind, limit: Int = 30) -> [Title] {
        let query = query.trimmingCharacters(in: .whitespaces)
        guard query.count >= 2 else { return [] }
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        var starts: [Title] = [], contains: [Title] = []
        for title in titles(kind) {
            guard let range = title.title.range(of: query, options: options) else { continue }
            if range.lowerBound == title.title.startIndex { starts.append(title) } else { contains.append(title) }
        }
        return Array((starts + contains).prefix(limit))
    }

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
