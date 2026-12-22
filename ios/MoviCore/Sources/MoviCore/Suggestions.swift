import Foundation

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

/// People who follow me that I don't follow or haven't asked to follow, newest first.
public func followBack(_ followers: [String: Date], me: String, following: Set<String>, hidden: Set<String> = []) -> [String] {
    followers.filter { $0.key != me && !following.contains($0.key) && !hidden.contains($0.key) }
        .sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.map(\.key)
}

/// Public accounts that joined in the last `days` days, newest first: not me, nobody
/// I follow or have asked to, nobody hidden, and no date still to come.
public func newcomers(_ people: [Person], me: String, following: Set<String>, hidden: Set<String> = [], now: Date = .now, days: Int = 30) -> [String] {
    people.compactMap { person -> (uid: String, joined: Date)? in
        guard let joined = person.joined, !person.isPrivate, joined <= now, now.timeIntervalSince(joined) <= Double(days) * 86_400,
              person.uid != me, !following.contains(person.uid), !hidden.contains(person.uid) else { return nil }
        return (person.uid, joined)
    }
    .sorted { $0.joined != $1.joined ? $0.joined > $1.joined : $0.uid < $1.uid }.map(\.uid)
}

/// `connections` are follows of people I follow. People who follow at least `least` of the
/// same people as me; `via` holds the ones we both follow. Most in common first.
public func similarFollows(_ connections: [(follower: String, followee: String)], me: String, following: Set<String>, hidden: Set<String> = [], least: Int = 2) -> [FriendSuggestion] {
    var via: [String: [String]] = [:]
    for (follower, followee) in connections where follower != me && !following.contains(follower) && !hidden.contains(follower) {
        if !via[follower, default: []].contains(followee) { via[follower, default: []].append(followee) }
    }
    return via.filter { $0.value.count >= least }.map { FriendSuggestion(uid: $0.key, via: $0.value) }
        .sorted { $0.via.count != $1.via.count ? $0.via.count > $1.via.count : $0.uid < $1.uid }
}
