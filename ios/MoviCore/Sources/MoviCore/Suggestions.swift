// Who to follow. Mirrors src/core/people.mjs; shared/fixtures/suggestions.json holds
// the two to the same answers.

public struct FriendSuggestion: Equatable, Sendable {
    public let uid: String
    /// The people you follow who follow them.
    public let via: [String]
}

/// `connections` are among people I follow. Most mutual first.
public func friendsOfFriends(_ connections: [(follower: String, followee: String)], me: String, following: Set<String>, hidden: Set<String> = []) -> [FriendSuggestion] {
    var via: [String: [String]] = [:]
    for (follower, followee) in connections where followee != me && !following.contains(followee) && !hidden.contains(followee) {
        if !via[followee, default: []].contains(follower) { via[followee, default: []].append(follower) }
    }
    return via.map { FriendSuggestion(uid: $0.key, via: $0.value) }.sorted { $0.via.count != $1.via.count ? $0.via.count > $1.via.count : $0.uid < $1.uid }
}

public struct TasteSuggestion: Equatable, Sendable {
    public let uid: String
    public let shared: Int
}

/// Public cards sharing favorites with mine: more shared titles first, then titles
/// both put near the top.
public func similarTaste(_ mine: [String], _ people: [Person], me: String, following: Set<String>, hidden: Set<String> = []) -> [TasteSuggestion] {
    var places: [String: Int] = [:]
    for (index, id) in mine.enumerated() { places[id] = index }
    var found: [(suggestion: TasteSuggestion, score: Double)] = []
    for person in people where person.uid != me && !person.isPrivate && !following.contains(person.uid) && !hidden.contains(person.uid) {
        var shared = 0, closeness = 0.0
        for (index, id) in person.top.enumerated() {
            guard let place = places[id] else { continue }
            shared += 1
            closeness += 1 - min(1, Double(abs(place - index)) / 40)
        }
        if shared > 0 { found.append((TasteSuggestion(uid: person.uid, shared: shared), Double(shared) + closeness)) }
    }
    found.sort { $0.score != $1.score ? $0.score > $1.score : $0.suggestion.uid < $1.suggestion.uid }
    return found.map(\.suggestion)
}
