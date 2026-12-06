import Foundation

/// Every genre TMDB gives a title, for sorting a list by genre. A profile keeps
/// only the first one, so the rest are looked up and kept on the phone.
public enum Genres {
    /// A title's genres: those looked up, else the one its profile keeps. Typed-in
    /// titles can keep several, separated by commas, as Stats reads them.
    public static func of(_ title: Title, known: [String]?) -> [String] {
        if let known, !known.isEmpty { return known }
        return title.genre.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }

    /// The genres in a list, most titles first.
    public static func counted(_ list: [Title], known: (TitleID) -> [String]?) -> [(name: String, count: Int)] {
        var counts: [String: Int] = [:]
        for title in list {
            for name in Set(of(title, known: known(title.id))) { counts[name, default: 0] += 1 }
        }
        return counts.map { (name: $0.key, count: $0.value) }
            .sorted { $0.count != $1.count ? $0.count > $1.count : $0.name < $1.name }
    }

    /// TMDB's answer for one title, with genres named as the website names them.
    public static func parse(_ data: Data, isTV: Bool) throws -> [String] {
        struct Genre: Decodable { let id: Int; let name: String }
        struct Entry: Decodable { let id: Int; let genres: [Genre]? }
        let names = tmdbGenres(isTV: isTV)
        var seen = Set<String>()
        return (try JSONDecoder().decode(Entry.self, from: data).genres ?? [])
            .map { names[$0.id] ?? $0.name }
            .filter { seen.insert($0).inserted }
    }
}

extension TMDBEndpoint {
    /// A title's details alone, which include all its genres.
    public static func genres(_ id: Int, isTV: Bool) -> TMDBEndpoint { TMDBEndpoint("\(isTV ? "tv" : "movie")/\(id)") }
}
