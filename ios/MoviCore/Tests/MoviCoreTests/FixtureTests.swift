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

@Test func quickPlacingMatches() throws {
    struct Step: Decodable { let compareId: TitleID, maxSteps: Int, phase: Int? }
    struct Case: Decodable { let newMovie: Title, list: [Title], choices: [Bool], steps: [Step], insertIndex: Int, rough: Bool }
    let cases = try fixture("quick", as: [Case].self)
    #expect(cases.count(where: \.rough) > 20 && cases.contains { !$0.rough })
    for c in cases {
        var session = RankingSession(newTitle: c.newMovie, list: c.list, quick: true)
        #expect(session.isQuick == (c.list.count >= 16))
        for (step, choice) in zip(c.steps, c.choices) {
            #expect(session.opponent?.id == step.compareId)
            #expect(session.maxSteps == step.maxSteps)
            #expect(session.phase?.rawValue == step.phase)
            session.choose(preferNew: choice)
        }
        #expect(session.insertIndex == c.insertIndex)
        #expect(session.isRough == c.rough)
        // Going back stays quick, and is no longer rough.
        if let before = session.previous { #expect(before.isQuick == session.isQuick && !before.isRough && !before.isDone) }
    }
}

@Test func questionsAboutPlacesMatch() throws {
    struct Ask: Decodable { let list: [TitleID], asked: [String], rough: [String], random: Double, question: String?, isRough: Bool, above: TitleID?, changed: [TitleID], fits: Bool }
    struct Note: Decodable { let day: String, question: String? }
    struct Day: Decodable { let notes: [Note], checks: PlaceChecks, left: [Int] }
    struct Case: Decodable { let ask: Ask?, day: Day? }
    let cases = try fixture("checks", as: [Case].self)
    let asks = cases.compactMap(\.ask), days = cases.compactMap(\.day)
    #expect(asks.count > 100 && days.count > 20 && asks.contains(where: \.isRough) && asks.contains(where: \.fits))
    for c in asks {
        let check = PlaceCheck.next(in: c.list.map { Title(id: $0) }, asked: c.asked, rough: Set(c.rough), random: c.random)
        #expect(check?.question == c.question)
        switch check {
        case .rough: #expect(c.isRough)
        case .pair(let above, _): #expect(above.id == c.above)
        case nil: #expect(c.question == nil)
        }
        #expect((check?.fits(c.changed.map { Title(id: $0) }, rough: Set(c.rough)) ?? false) == c.fits)
    }
    for c in days {
        var checks = PlaceChecks()
        for note in c.notes { checks.note(note.question, on: note.day) }
        #expect(checks == c.checks)
        #expect(["2027-01-01", "2027-01-02", "2027-01-03"].map(checks.left) == c.left)
    }
}

@Test func onlySoManyQuestionsAreRemembered() {
    var checks = PlaceChecks()
    for n in 0..<400 { checks.note("k\(n)", on: "2027-01-03") }
    #expect(checks.asked.count == 300 && checks.asked.last == "k399")
}

@Test func comparingMatches() throws {
    struct Case: Decodable { let username: String?, isTV: Bool?, link: String?, list: [TitleID]?, count: Int? }
    let cases = try fixture("compare", as: [Case].self)
    #expect(cases.count == 10)
    for c in cases {
        if let username = c.username, let isTV = c.isTV {
            let link = compareLink(username: username, isTV: isTV)
            #expect(link.absoluteString == c.link)
            #expect(WebLink(link) == nil) // it opens in the browser
        }
        if let list = c.list { #expect(comparable(list.map { Title(id: $0) }) == c.count) }
    }
}

@Test func goingBackTakesBackOneAnswerAtATime() throws {
    struct Case: Decodable { let newMovie: Title, list: [Title], choices: [Bool], insertIndex: Int }
    func seen(_ s: RankingSession) -> [String] { ["\(s.step) of \(s.maxSteps)", "\(s.opponent?.id.description ?? "-")", "\(s.insertIndex ?? -1)", "\(s.phase?.rawValue ?? 0)"] }
    for c in try fixture("ranking", as: [Case].self).prefix(60) {
        var steps = [RankingSession(newTitle: c.newMovie, list: c.list)]
        for choice in c.choices {
            var next = steps.last!
            next.choose(preferNew: choice)
            steps.append(next)
        }
        var at = steps.last!
        for before in steps.dropLast().reversed() {
            at = try #require(at.previous)
            #expect(seen(at) == seen(before))
        }
        #expect(at.previous == nil)
        // Answered again as before, it ends in the same place.
        for choice in c.choices { at.choose(preferNew: choice) }
        #expect(at.insertIndex == c.insertIndex)
    }
}

@Test func placesInAChangedListMatch() throws {
    struct Entry: Decodable { let id: TitleID, genre: String }
    struct Case: Decodable { let newMovie: Entry, list: [Entry], choices: [Bool], current: [TitleID], position: Int }
    let cases = try fixture("position", as: [Case].self)
    #expect(cases.count > 100)
    func title(_ entry: Entry) -> Title { Title(id: entry.id, genre: entry.genre) }
    for c in cases {
        var session = RankingSession(newTitle: title(c.newMovie), list: c.list.map(title))
        for choice in c.choices { session.choose(preferNew: choice) }
        #expect(session.position(in: c.current.map { Title(id: $0) }) == c.position)
    }
}

@Test func compatibilityMatches() throws {
    struct Result: Decodable { let score: Int?, shared: Int }
    struct Case: Decodable { let myMovies, myTv, theirMovies, theirTv: [TitleID]; let movies: Result?, overall: Int? }
    let cases = try fixture("compatibility", as: [Case].self)
    #expect(cases.count > 100)
    for c in cases {
        #expect(listCompatibility(ListPlaces(c.myMovies), ListPlaces(c.theirMovies)) == c.movies.map { ListCompatibility(score: $0.score, shared: $0.shared) })
        #expect(compatibility(myMovies: c.myMovies, myTV: c.myTv, theirMovies: c.theirMovies, theirTV: c.theirTv) == c.overall)
    }
}

/// Plain English text takes a shorter way to its words, and must get the same ones.
@Test func wordsOfPlainTextAreTheSameTheLongWay() {
    var random = SystemRandomNumberGenerator()
    for _ in 0..<3000 {
        let text = String(decoding: (0..<Int.random(in: 0...14, using: &random)).map { _ in UInt8.random(in: 0..<128, using: &random) }, as: UTF8.self)
        #expect(searchWords(text) + ["e"] == searchWords(text + " é"), "\(text.debugDescription)")
    }
}

@Test func titlesOpenWithWhateverIsMissing() throws {
    let list = try JSONDecoder().decode([Title].self, from: Data(#"""
    [{"id":1,"title":"A","year":1999,"genre":"Drama","poster":"/a.jpg","rating":7.5}, {"id":2}, {"id":3,"poster":null,"rating":null}, {"id":"custom_4","poster":4,"rating":"9"}]
    """#.utf8))
    #expect(list == [Title(id: 1, title: "A", year: "1999", genre: "Drama", poster: "/a.jpg", rating: 7.5), Title(id: 2), Title(id: 3), Title(id: "custom_4")])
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
    struct Case: Decodable { let text, clean: String, blocked: Bool, username, displayName: String?, suggestions, untaken: [String], keys: [String], key: String?, matches: [String: Bool] }
    let cases = try fixture("people", as: [Case].self)
    #expect(cases.count > 50)
    for c in cases {
        #expect(cleanUsername(c.text) == c.clean, "\(c.text)")
        #expect(hasBlockedWord(c.text) == c.blocked, "\(c.text)")
        #expect(usernameProblem(c.text) == c.username, "\(c.text)")
        #expect(displayNameProblem(c.text) == c.displayName, "\(c.text)")
        #expect(suggestUsernames(c.text) == c.suggestions, "\(c.text)")
        #expect(suggestUsernames(c.text, taken: Set(c.suggestions.prefix(2)), count: 4) == c.untaken, "\(c.text)")
        #expect(nameKeys(displayName: c.text, username: c.clean) == c.keys, "\(c.text)")
        #expect(searchKey(c.text) == c.key, "\(c.text)")
        for (query, yes) in c.matches { #expect(matchesSearch(query, displayName: c.text, username: c.clean) == yes, "\(query) in \(c.text)") }
    }
}

@Test func titleSearchMatches() throws {
    struct Case: Decodable { let title: String?, key: String?, query: String?, limit: Int?, found: [Int]?, shelf: [String]? }
    let cases = try fixture("search", as: [Case].self)
    let shelf = try #require(cases.compactMap(\.shelf).first), keys = shelf.map(titleKey)
    var searches = 0
    for c in cases {
        if let title = c.title { #expect(String(decoding: titleKey(title), as: UTF8.self) == c.key, "\(title)") }
        guard let query = c.query else { continue }
        #expect(searchTitles(query, keys: keys, limit: c.limit!).map { $0 + 1 } == c.found, "\(query)")
        searches += 1
    }
    #expect(searches > 80 && shelf.count > 30)
}

@Test func suggestionsMatch() throws {
    struct Connection: Decodable { let follower, followee: String }
    struct Card: Decodable { let uid: String, isPrivate: Bool, top: [String] }
    struct Friend: Decodable { let uid: String, via: [String] }
    struct Taste: Decodable { let uid: String, shared: Int }
    struct Follower: Decodable {
        let uid: String, at: Double
        init(from decoder: any Decoder) throws {
            var pair = try decoder.unkeyedContainer()
            uid = try pair.decode(String.self)
            at = try pair.decode(Double.self)
        }
    }
    struct Joined: Decodable { let uid: String, isPrivate: Bool, joined: Double? }
    struct Case: Decodable {
        let me: String, following, hidden: [String], connections: [Connection], mine: [String], cards: [Card], friends: [Friend], taste: [Taste]
        let followers: [Follower], theirFollowers: [Connection], back: [String], alike: [Friend], now: Double, joined: [Joined], fresh: [String]
    }
    let cases = try fixture("suggestions", as: [Case].self)
    #expect(cases.count >= 50)
    for c in cases {
        let people = c.cards.map { Person(uid: $0.uid, displayName: "", isPrivate: $0.isPrivate, top: $0.top) }
        #expect(friendsOfFriends(c.connections.map { ($0.follower, $0.followee) }, me: c.me, following: Set(c.following), hidden: Set(c.hidden))
            == c.friends.map { FriendSuggestion(uid: $0.uid, via: $0.via) })
        #expect(similarTaste(c.mine, people, me: c.me, following: Set(c.following), hidden: Set(c.hidden)) == c.taste.map { TasteSuggestion(uid: $0.uid, shared: $0.shared) })
        let followers = Dictionary(c.followers.map { ($0.uid, Date(timeIntervalSince1970: $0.at / 1000)) }, uniquingKeysWith: { first, _ in first })
        #expect(followBack(followers, me: c.me, following: Set(c.following), hidden: Set(c.hidden)) == c.back)
        #expect(similarFollows(c.theirFollowers.map { ($0.follower, $0.followee) }, me: c.me, following: Set(c.following), hidden: Set(c.hidden))
            == c.alike.map { FriendSuggestion(uid: $0.uid, via: $0.via) })
        let joined = c.joined.map { Person(uid: $0.uid, displayName: "", isPrivate: $0.isPrivate, joined: $0.joined.map { Date(timeIntervalSince1970: $0 / 1000) }) }
        #expect(newcomers(joined, me: c.me, following: Set(c.following), hidden: Set(c.hidden), now: Date(timeIntervalSince1970: c.now / 1000)) == c.fresh)
    }
}

/// Ranked against a list that another device then changed.
@Test func aPlaceIsFoundInTheListAsItIsNow() {
    func title(_ id: Int) -> Title { Title(id: .tmdb(id), title: "T\(id)") }
    let list = [1, 2, 3, 4].map(title)
    var session = RankingSession(newTitle: title(9), list: list)
    #expect(session.position(in: list) == nil) // not decided yet
    // Better than 3 and worse than 2.
    while let opponent = session.opponent { session.choose(preferNew: opponent.id == 3 || opponent.id == 4) }
    #expect(session.insertIndex == 2)
    func place(_ ids: [Int]) -> [Int] {
        var now = ids.map(title).filter { $0.id != 9 }
        now.insert(title(9), at: session.position(in: ids.map(title))!)
        return now.map { Int($0.id.description)! }
    }
    #expect(place([1, 2, 3, 4]) == [1, 2, 9, 3, 4])
    #expect(place([8, 7, 1, 2, 3, 4]) == [8, 7, 1, 2, 9, 3, 4])
    #expect(place([1, 3, 4]) == [1, 9, 3, 4]) // 2 was removed
    #expect(place([3, 4]) == [9, 3, 4])
    #expect(place([4, 2, 1, 3]) == [4, 2, 9, 1, 3])
    #expect(place([5]) == [5, 9])
    #expect(place([]) == [9])
    #expect(place([9, 1, 2, 3, 4]) == [1, 2, 9, 3, 4]) // being re-ranked
}
