import Foundation
import MoviCore

/// The titles bundled with the app, searchable without a connection.
nonisolated enum Catalog {
    static let movies = load("movies")
    static let tv = load("tvshows")

    @concurrent static func warmUp() async { _ = (movies.count, tv.count) }

    static func search(_ query: String, in kind: MediaKind, limit: Int = 30) -> [Title] {
        let query = query.trimmingCharacters(in: .whitespaces)
        guard query.count >= 2 else { return [] }
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        var starts: [Title] = [], contains: [Title] = []
        for title in kind == .movies ? movies : tv {
            guard let range = title.title.range(of: query, options: options) else { continue }
            if range.lowerBound == title.title.startIndex { starts.append(title) } else { contains.append(title) }
        }
        return Array((starts + contains).prefix(limit))
    }

    private static func load(_ name: String) -> [Title] {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let titles = try? JSONDecoder().decode([Title].self, from: data) else {
            assertionFailure("Missing or damaged \(name).json")
            return []
        }
        return titles
    }
}
