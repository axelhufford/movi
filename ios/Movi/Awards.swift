import Foundation
import JavaScriptCore
import MoviCore

/// Trophies and badges among a group of people, from the website's own code
/// (src/core/awards.mjs, built by npm run ios:awards) so the two always agree.
nonisolated struct Awards: Decodable, Equatable, Sendable {
    struct Trophy: Decodable, Hashable, Identifiable, Sendable {
        let emoji, name, detail, about: String
        /// Two, for a pair.
        let winners: [String]
        var id: String { name }
    }

    struct Badge: Decodable, Hashable, Sendable {
        let emoji, label, tooltip: String
    }

    let trophies: [Trophy]
    let badges: [String: Badge]

    /// Nil if it couldn't be worked out, which is never worth an error. The website puts
    /// you last, and the first of a tie wins.
    @concurrent static func among(_ others: [String: Rankings], me: String, _ mine: Rankings) async -> Awards? {
        struct Entrant: Encodable {
            let uid: String, movies, tvShows: [Title], movieCount, tvShowCount, watchlistCount, tvWatchlistCount: Int
        }
        let group = others.filter { $0.key != me }.sorted { $0.key < $1.key }.map { ($0.key, $0.value) } + [(me, mine)]
        let entrants = group.map { uid, lists in
            Entrant(uid: uid, movies: lists.movies, tvShows: lists.tvShows, movieCount: lists.movies.count, tvShowCount: lists.tvShows.count,
                    watchlistCount: lists.watchlistCount, tvWatchlistCount: lists.tvWatchlistCount)
        }
        guard let url = Bundle.main.url(forResource: "awards", withExtension: "js"), let script = try? String(contentsOf: url, encoding: .utf8),
              let input = try? JSONEncoder().encode(entrants), let context = JSContext() else { return nil }
        context.evaluateScript(script)
        // A string is handed over as a value, so nothing in a title can run as code.
        guard context.exception == nil,
              let answer = context.objectForKeyedSubscript("moviAwards")?.call(withArguments: [String(decoding: input, as: UTF8.self)]),
              context.exception == nil, answer.isString, let output = answer.toString() else { return nil }
        return try? JSONDecoder().decode(Awards.self, from: Data(output.utf8))
    }
}
