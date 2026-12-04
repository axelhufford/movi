import Foundation

/// Likes on Feed posts: who a post shows as liking it, and what the Activity list
/// says. Mirrors src/core/likes.mjs, held together by shared/fixtures/likes.json.

/// One person's like on a post, from activity/{post}/likes/{liker}.
public struct Like: Hashable, Sendable {
    public let liker: String
    public let at: Date

    public init(liker: String, at: Date) {
        self.liker = liker
        self.at = at
    }
}

/// A post as its author reads it in Activity: "Pat liked your #3 ranking of Heat".
public func likedWhat(_ post: Post?) -> String {
    guard let post else { return "your post" }
    switch post.event {
    case .ranked(let title, let rank): return "your #\(rank) ranking of \(title.title)"
    case .topTen: return "your top 10 \(post.isTV ? "TV shows" : "movies")"
    case .milestone(let count): return "your \(ordinal(count)) \(post.isTV ? "TV show" : "movie")"
    case .joined: return "your post about joining Movirank"
    case .review(let title, _): return "your review of \(title.title)"
    }
}

/// Who liked a post, newest first, leaving out anyone I blocked.
public func visibleLikers(_ likes: [Like], blocked: Set<String>) -> [String] {
    likes.filter { !blocked.contains($0.liker) }.sorted { $0.at != $1.at ? $0.at > $1.at : $0.liker < $1.liker }.map(\.liker)
}

/// One line of Activity: someone liked a post of mine, or started following me.
public struct ActivityItem: Hashable, Sendable, Identifiable {
    public enum Kind: Hashable, Sendable { case like, follow }
    public let kind: Kind
    public let uid: String
    /// The post liked.
    public let post: String?
    public let at: Date
    public var id: String { "\(kind)-\(uid)-\(post ?? "")" }

    public init(kind: Kind, uid: String, post: String? = nil, at: Date) {
        self.kind = kind
        self.uid = uid
        self.post = post
        self.at = at
    }
}

/// Likes on my posts and people who started following me, newest first, leaving out
/// anyone I blocked and myself.
public func activityItems(likes: [(liker: String, post: String, at: Date)], followers: [String: Date], me: String,
                          blocked: Set<String>, limit: Int = 50) -> [ActivityItem] {
    let keep = { (uid: String) in uid != me && !blocked.contains(uid) }
    let known = Date(timeIntervalSince1970: 0)
    let items = likes.filter { keep($0.liker) }.map { ActivityItem(kind: .like, uid: $0.liker, post: $0.post, at: $0.at) }
        + followers.filter { keep($0.key) && $0.value > known }.map { ActivityItem(kind: .follow, uid: $0.key, at: $0.value) }
    let order: [ActivityItem.Kind: Int] = [.like: 0, .follow: 1]
    // Otherwise as given, as the website's sort keeps them.
    return Array(items.enumerated().sorted { a, b in
        if a.element.at != b.element.at { return a.element.at > b.element.at }
        if a.element.kind != b.element.kind { return order[a.element.kind]! < order[b.element.kind]! }
        if a.element.uid != b.element.uid { return a.element.uid < b.element.uid }
        return a.offset < b.offset
    }.prefix(limit).map(\.element))
}

/// How many came after the last look.
public func unseen(_ items: [ActivityItem], since: Date) -> Int { items.count { $0.at > since } }
