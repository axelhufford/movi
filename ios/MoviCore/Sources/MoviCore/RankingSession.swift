import Foundation

/// Finds a new title's place by binary search: first among titles of its genre
/// when there are enough of them, then across the whole list. Quick placing asks only a
/// few times in a long list, without the genre step, and takes the middle of what's left.
public struct RankingSession: Sendable {
    public static let genreMinPeers = 3
    /// Quick placing asks this many at most. Shorter lists never need more anyway.
    public static let quickMatchups = 4
    public static func canBeQuick(_ count: Int) -> Bool { count >= 1 << quickMatchups }

    public enum Phase: Int, Sendable { case genre = 1, overall = 2 }

    public let newTitle: Title
    public let list: [Title]
    public private(set) var step = 0
    public private(set) var maxSteps: Int
    /// Nil when the session never had a genre phase.
    public private(set) var phase: Phase?
    /// The title to compare against, nil once the session is done.
    public private(set) var opponent: Title?
    /// Where the new title belongs, set once the session is done.
    public private(set) var insertIndex: Int?
    public let isQuick: Bool
    /// Whether that place is a guess among a few.
    public private(set) var isRough = false

    private let peers: [Title]
    private var low = 0
    private var high: Int
    private var mid = 0
    private var genreSteps = 0
    /// Every answer so far, to go back by.
    private var answers: [Bool] = []

    public var isDone: Bool { insertIndex != nil }

    /// The opponent's position in the whole list, for showing its score.
    public var opponentIndex: Int? {
        guard let opponent else { return nil }
        return list.firstIndex { $0.id == opponent.id }
    }

    /// `quick` only counts in a list long enough for it.
    public init(newTitle: Title, list: [Title], quick: Bool = false) {
        self.newTitle = newTitle
        self.list = list
        isQuick = quick && Self.canBeQuick(list.count)
        let sameGenre = newTitle.genre.isEmpty || isQuick ? [] : list.filter { $0.genre == newTitle.genre }
        if sameGenre.count >= Self.genreMinPeers {
            peers = sameGenre
            phase = .genre
            high = sameGenre.count
            genreSteps = Self.steps(sameGenre.count)
            maxSteps = genreSteps + Self.steps(list.count)
        } else {
            peers = []
            phase = nil
            high = list.count
            maxSteps = isQuick ? Self.quickMatchups : Self.steps(list.count)
        }
        advance()
    }

    public mutating func choose(preferNew: Bool) {
        guard !isDone else { return }
        answers.append(preferNew)
        step += 1
        if preferNew { high = mid } else { low = mid + 1 }
        advance()
    }

    /// As it was before the last answer. Nil before the first. The website keeps it in
    /// `previous` (src/core/ranking.mjs).
    public var previous: RankingSession? {
        guard !answers.isEmpty else { return nil }
        var session = RankingSession(newTitle: newTitle, list: list, quick: isQuick)
        for answer in answers.dropLast() { session.choose(preferNew: answer) }
        return session
    }

    /// Where it goes in the list as it is now, which may have changed since it began:
    /// after the nearest title ranked above it that is still there.
    public func position(in current: [Title]) -> Int? {
        guard let insertIndex else { return nil }
        let others = current.map(\.id).filter { $0 != newTitle.id }
        if others == list.map(\.id) { return insertIndex }
        var places: [TitleID: Int] = [:]
        for (index, id) in others.enumerated() where places[id] == nil { places[id] = index }
        for title in list[..<insertIndex].reversed() { if let place = places[title.id] { return place + 1 } }
        for title in list[insertIndex...] { if let place = places[title.id] { return place } }
        return min(insertIndex, others.count)
    }

    private static func steps(_ count: Int) -> Int { Int(log2(Double(count + 1)).rounded(.up)) }

    private mutating func advance() {
        if phase == .genre {
            if low >= high { return startOverallPhase() }
            mid = (low + high) / 2
            opponent = peers[mid]
        } else if low >= high {
            finish(at: low)
        } else if isQuick && step >= Self.quickMatchups {
            isRough = true
            finish(at: (low + high) / 2)
        } else {
            mid = (low + high) / 2
            opponent = list[mid]
        }
    }

    private mutating func startOverallPhase() {
        let place = low
        func index(_ title: Title, in list: [Title]) -> Int { list.firstIndex { $0.id == title.id } ?? -1 }
        low = place == 0 ? 0 : index(peers[place - 1], in: list) + 1
        high = place == peers.count ? list.count : index(peers[place], in: list)
        phase = .overall
        if low >= high { return finish(at: low) }
        maxSteps = genreSteps + Self.steps(high - low)
        advance()
    }

    private mutating func finish(at index: Int) {
        opponent = nil
        insertIndex = index
    }
}
