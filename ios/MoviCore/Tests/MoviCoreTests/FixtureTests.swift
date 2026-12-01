import Foundation
import Testing
@testable import MoviCore

/// Replays the answers the website's code gave (shared/fixtures).
func fixture<T: Decodable>(_ name: String, as type: T.Type) throws -> T {
    var url = URL(filePath: #filePath)
    for _ in 0..<5 { url.deleteLastPathComponent() }
    return try JSONDecoder().decode(T.self, from: Data(contentsOf: url.appending(path: "shared/fixtures/\(name).json")))
}

@Test func scoresMatch() throws {
    struct Case: Decodable { let index: Int, total: Int, score: Double }
    let cases = try fixture("score", as: [Case].self)
    #expect(cases.count > 100)
    for c in cases { #expect(score(index: c.index, total: c.total) == c.score) }
}

@Test func rankingMatches() throws {
    struct Step: Decodable { let compareId: TitleID, step: Int, maxSteps: Int, phase: Int? }
    struct Case: Decodable { let newMovie: Title, list: [Title], choices: [Bool], steps: [Step], insertIndex: Int }
    let cases = try fixture("ranking", as: [Case].self)
    #expect(cases.count > 100)
    for c in cases {
        var session = RankingSession(newTitle: c.newMovie, list: c.list)
        for (step, choice) in zip(c.steps, c.choices) {
            #expect(session.opponent?.id == step.compareId)
            #expect(session.step == step.step)
            #expect(session.maxSteps == step.maxSteps)
            #expect(session.phase?.rawValue == step.phase)
            session.choose(preferNew: choice)
        }
        #expect(session.insertIndex == c.insertIndex)
    }
}

@Test func compatibilityMatches() throws {
    struct Result: Decodable { let score: Int?, shared: Int }
    struct Case: Decodable { let myMovies, myTv, theirMovies, theirTv: [TitleID]; let movies: Result?, overall: Int? }
    let cases = try fixture("compatibility", as: [Case].self)
    #expect(cases.count > 100)
    for c in cases {
        #expect(listCompatibility(c.myMovies, c.theirMovies) == c.movies.map { ListCompatibility(score: $0.score, shared: $0.shared) })
        #expect(compatibility(myMovies: c.myMovies, myTV: c.myTv, theirMovies: c.theirMovies, theirTV: c.theirTv) == c.overall)
    }
}

@Test func mergesMatch() throws {
    struct Case: Decodable { let name: String, base: [Title]?, local, remote: [Title], removed, remoteRemoved: [TitleID], expected: [Title] }
    let cases = try fixture("merge", as: [Case].self)
    #expect(cases.count > 100)
    for c in cases {
        #expect(mergeLists(base: c.base, local: c.local, remote: c.remote, removed: c.removed, remoteRemoved: c.remoteRemoved) == c.expected, "\(c.name)")
    }
}

@Test func profileMergesMatch() throws {
    struct Case: Decodable { let name: String, base: Library?, local: Library, remote: Library?, removed: Library.Removals, expected: Library }
    let cases = try fixture("profiles", as: [Case].self)
    #expect(cases.count >= 10)
    for c in cases {
        #expect(mergeLibraries(base: c.base, local: c.local, remote: c.remote, removed: c.removed) == c.expected, "\(c.name)")
    }
}

@Test func cardsMatch() throws {
    struct Expected: Decodable { let isPrivate: Bool, movieCount: Int, tvShowCount: Int, top: [String] }
    struct Case: Decodable { let movies, tvShows: [Title], isPrivate: Bool, expected: Expected }
    for c in try fixture("cards", as: [Case].self) {
        var library = Library()
        library.movies = c.movies
        library.tvShows = c.tvShows
        library.isPrivate = c.isPrivate
        let card = CardFields(library)
        #expect(card.top == c.expected.top)
        #expect((card.isPrivate, card.movieCount, card.tvShowCount) == (c.expected.isPrivate, c.expected.movieCount, c.expected.tvShowCount))
    }
}

@Test func titleIDsRoundTrip() throws {
    let json = #"[5,"custom_9","5"]"#
    let ids = try JSONDecoder().decode([TitleID].self, from: Data(json.utf8))
    #expect(ids == [.tmdb(5), .custom("custom_9"), .tmdb(5)])
    #expect(String(decoding: try JSONEncoder().encode(Array(ids.prefix(2))), as: UTF8.self) == #"[5,"custom_9"]"#)
}

@Test func oldProfilesDecode() throws {
    let json = #"{"movies":[{"id":5,"title":"A","year":1999,"genre":null},{"id":6}],"movieCount":2}"#
    let library = try JSONDecoder().decode(Library.self, from: Data(json.utf8))
    #expect(library.movies.map(\.year) == ["1999", ""])
    #expect(library.watchlist.isEmpty)
}

@Test func damagedListsAreNotReadAsEmpty() {
    let json = #"{"movies":"oops"}"#
    #expect(throws: (any Error).self) { try JSONDecoder().decode(Library.self, from: Data(json.utf8)) }
}

@Test func namesMatch() throws {
    struct Case: Decodable { let text, clean: String, blocked: Bool, username, displayName: String?, suggestions, untaken: [String] }
    let cases = try fixture("people", as: [Case].self)
    #expect(cases.count > 50)
    for c in cases {
        #expect(cleanUsername(c.text) == c.clean, "\(c.text)")
        #expect(hasBlockedWord(c.text) == c.blocked, "\(c.text)")
        #expect(usernameProblem(c.text) == c.username, "\(c.text)")
        #expect(displayNameProblem(c.text) == c.displayName, "\(c.text)")
        #expect(suggestUsernames(c.text) == c.suggestions, "\(c.text)")
        #expect(suggestUsernames(c.text, taken: Set(c.suggestions.prefix(2)), count: 4) == c.untaken, "\(c.text)")
    }
}
