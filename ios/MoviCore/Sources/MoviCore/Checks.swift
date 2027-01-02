import Foundation

/// What this phone remembers about places in a ranking: which are rough, and which
/// neighbors have been asked about. Kept out of the account, so it can be lost without
/// harm. The same rules as src/core/checks.mjs (shared/fixtures/checks.json).

/// Titles placed quickly, whose place is a guess among a few.
public struct RoughSpots: Codable, Equatable, Sendable {
    public var movies: Set<String> = [], tvShows: Set<String> = []
    public init() {}
}

/// The questions asked about one list, and how many of today's are used.
public struct PlaceChecks: Codable, Equatable, Sendable {
    public static let aDay = 2
    /// Titles, before asking makes sense.
    static let enough = 10
    /// Questions remembered, so the same one isn't soon asked again.
    static let kept = 300

    public var day = ""
    public var done = 0
    public var asked: [String] = []
    public init() {}

    public func left(on today: String) -> Int { day == today ? max(0, Self.aDay - done) : Self.aDay }

    /// After an answer. No question is "Not now", the end of it for the day.
    public mutating func note(_ question: String?, on today: String) {
        if let question {
            done = (day == today ? done : 0) + 1
            asked = Array((asked.filter { $0 != question } + [question]).suffix(Self.kept))
        } else {
            done = Self.aDay
        }
        day = today
    }
}

/// A question about a ranking.
public enum PlaceCheck: Equatable, Sendable {
    /// It was placed quickly: find its exact spot?
    case rough(Title)
    /// Two neighbors: which goes first?
    case pair(above: Title, below: Title)

    /// The same for two neighbors whichever is first.
    public var question: String {
        switch self {
        case .rough(let title): "rough|\(title.id)"
        case .pair(let above, let below): Self.key(above.id.description, below.id.description)
        }
    }

    private static func key(_ a: String, _ b: String) -> String {
        // As JavaScript sorts text, by its UTF-16 units.
        (a.utf16.lexicographicallyPrecedes(b.utf16) ? [a, b] : [b, a]).joined(separator: "|")
    }

    /// What to ask: a title with a rough spot first, then two neighbors, more often near
    /// the top, where the order matters most. Nil if there is nothing new to ask.
    public static func next(in list: [Title], asked: [String], rough: Set<String> = [], random: Double = .random(in: 0..<1)) -> PlaceCheck? {
        guard list.count >= PlaceChecks.enough else { return nil }
        let before = Set(asked)
        if let guess = list.first(where: { rough.contains($0.id.description) && !before.contains("rough|\($0.id)") }) { return .rough(guess) }
        let ids = list.map(\.id.description)
        var pairs: [(at: Int, upTo: Double)] = [], all = 0.0
        for i in 0..<list.count - 1 where !before.contains(key(ids[i], ids[i + 1])) {
            all += 1 / Double(i + 10)
            pairs.append((i, all))
        }
        guard let found = pairs.first(where: { random * all < $0.upTo }) ?? pairs.last else { return nil }
        return .pair(above: list[found.at], below: list[found.at + 1])
    }

    /// Whether it still fits the list, which may have changed since.
    public func fits(_ list: [Title], rough: Set<String>) -> Bool {
        switch self {
        case .rough(let title): rough.contains(title.id.description) && list.contains { $0.id == title.id }
        case .pair(let above, let below): areNeighbors(above.id, below.id, in: list)
        }
    }
}

/// Whether the second comes right after the first.
public func areNeighbors(_ above: TitleID, _ below: TitleID, in list: [Title]) -> Bool {
    guard let at = list.firstIndex(where: { $0.id == above }) else { return false }
    return list.indices.contains(at + 1) && list[at + 1].id == below
}
