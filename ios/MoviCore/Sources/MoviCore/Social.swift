import Foundation

/// The card others see, from users/{uid}.
public struct Person: Hashable, Sendable, Identifiable {
    public let uid: String
    public var username: String
    public var displayName: String
    public var photo: URL?
    public var isPrivate: Bool
    public var movieCount: Int
    public var tvShowCount: Int
    /// Favorites to match people on, as in `CardFields`.
    public var top: [String]
    /// When they picked a username. Nil on cards from before that was kept.
    public var joined: Date?
    public var id: String { uid }

    public init(uid: String, username: String = "", displayName: String, photo: URL? = nil, isPrivate: Bool = false, movieCount: Int = 0, tvShowCount: Int = 0,
                top: [String] = [], joined: Date? = nil) {
        self.uid = uid
        self.username = username
        self.displayName = displayName
        self.photo = photo
        self.isPrivate = isPrivate
        self.movieCount = movieCount
        self.tvShowCount = tvShowCount
        self.top = top
        self.joined = joined
    }
}

/// Only photos from Google accounts, where they all come from. People can write any
/// address on their own card, and opening one would tell its server who looked.
public func safePhoto(_ address: String?) -> URL? {
    guard let address, let url = URL(string: address), url.scheme?.lowercased() == "https", let host = url.host()?.lowercased(),
          host == "googleusercontent.com" || host.hasSuffix(".googleusercontent.com") else { return nil }
    return url
}

/// Something someone did, from activity/{id}.
public struct Post: Hashable, Sendable, Identifiable {
    public enum Event: Hashable, Sendable {
        case joined
        case milestone(Int)
        case topTen
        /// Posts keep a title's name and poster but not its year or genre.
        case ranked(Title, rank: Int)
        /// A short review: one per person per title (see Reviews.swift).
        case review(Title, Review)
    }

    public let id: String
    public let uid: String
    public let displayName: String
    public let photo: URL?
    public let event: Event
    public let isTV: Bool
    public let date: Date

    public init(id: String, uid: String, displayName: String, photo: URL? = nil, event: Event, isTV: Bool = false, date: Date) {
        self.id = id
        self.uid = uid
        self.displayName = displayName
        self.photo = photo
        self.event = event
        self.isTV = isTV
        self.date = date
    }
}

extension Post {
    /// The title a ranking or a review is about.
    public var aboutTitle: Title? {
        switch event {
        case .ranked(let title, _), .review(let title, _): title
        case .joined, .milestone, .topTen: nil
        }
    }
}

/// The stored fields. Anything that isn't a post this version knows is left out.
public struct StoredPost: Decodable, Sendable {
    let uid: String
    let type: String
    let displayName, photoURL: String?
    let timestamp: Date?
    let movie: Title?
    let rank, count: Int?
    let isTV: Bool?
    let text: String?
    let spoilers: Bool?
    let editedAt: Date?

    public func post(id: String) -> Post? {
        let event: Post.Event
        switch type {
        case "joined": event = .joined
        case "milestone":
            guard let count else { return nil }
            event = .milestone(count)
        case "top10": event = .topTen
        case "ranked":
            guard let movie, let rank else { return nil }
            event = .ranked(shownToOthers(movie), rank: rank)
        case "review":
            guard let movie, let text, !text.isEmpty else { return nil }
            event = .review(shownToOthers(movie), Review(text: text, spoilers: spoilers ?? false, rank: rank, edited: editedAt != nil))
        default: return nil
        }
        return Post(id: id, uid: uid, displayName: displayName ?? "Someone", photo: safePhoto(photoURL), event: event, isTV: isTV ?? false, date: timestamp ?? .distantPast)
    }
}

/// The stored fields of a card.
public struct StoredPerson: Decodable, Sendable {
    let username, displayName, photoURL: String?
    let isPrivate: Bool?
    let movieCount, tvShowCount: Int?
    let top: [String]?
    let createdAt: Date?

    public func person(uid: String) -> Person {
        Person(uid: uid, username: username ?? "", displayName: displayName ?? "Someone", photo: safePhoto(photoURL),
               isPrivate: isPrivate ?? false, movieCount: movieCount ?? 0, tvShowCount: tvShowCount ?? 0, top: top ?? [], joined: createdAt)
    }
}

/// Which queries a feed needs. The rules allow one for many people only when it asks
/// for public posts, so each private person needs their own. As on the website.
public enum FeedPlan {
    /// Everyone, 30 to a query, for their public posts. Needs no cards, so it's asked first.
    public static func open(_ uids: [String]) -> [[String]] {
        stride(from: 0, to: uids.count, by: 30).map { Array(uids[$0..<min($0 + 30, uids.count)]) }
    }

    /// Who needs a query of their own.
    public static func closed(_ uids: [String], people: [String: Person]) -> [String] {
        uids.filter { people[$0]?.isPrivate ?? false }
    }

    /// How far back private posts can matter, once the public ones are in: nothing older than
    /// the last of a full feed would show. Nil when the feed isn't full. A moment early, as
    /// dates here are rounder than the database's.
    public static func since(_ posts: [Post], limit: Int) -> Date? {
        let shown = newest(posts, limit: limit)
        guard shown.count == limit, let last = shown.last?.date, last > .distantPast else { return nil }
        return last.addingTimeInterval(-0.001)
    }
}

/// Newest first, each once.
public func newest(_ posts: [Post], limit: Int) -> [Post] {
    var seen = Set<String>()
    return Array(posts.filter { seen.insert($0.id).inserted }.sorted { ($0.date, $0.id) > ($1.date, $1.id) }.prefix(limit))
}

/// The website's timeAgo.
public func timeAgo(_ date: Date, now: Date = .now) -> String {
    let minutes = Int(now.timeIntervalSince(date) / 60)
    if minutes < 1 { return "just now" }
    if minutes < 60 { return "\(minutes)m ago" }
    let hours = minutes / 60
    if hours < 24 { return "\(hours)h ago" }
    let days = hours / 24
    return days < 30 ? "\(days)d ago" : "\(days / 30)mo ago"
}

/// 1st, 2nd, 3rd, 11th.
public func ordinal(_ number: Int) -> String {
    let ending = (11...13).contains(number % 100) ? "th" : [1: "st", 2: "nd", 3: "rd"][number % 10] ?? "th"
    return "\(number)\(ending)"
}
