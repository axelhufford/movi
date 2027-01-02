import MoviCore
import Observation
import SwiftUI

/// Ranking a title, from whichever screen it was chosen on.
@Observable
final class Ranker {
    struct Matchup: Identifiable {
        let id = UUID()
        let kind: MediaKind
        let session: RankingSession
        /// It was ranked for the first time a moment ago, and its last answer is being changed.
        var wasNew = false
    }

    var kind = MediaKind.movies
    var matchup: Matchup?
    var notice: String? {
        didSet {
            shareable = nil
            reviewable = nil
            loggable = nil
            lastMatchup = nil
            if notice != nil { said += 1 }
        }
    }
    /// Tells one notice from the same words said again.
    private(set) var said = 0
    /// What the notice offers to share. Gone as soon as anything else is said.
    private(set) var shareable: ShareItem?
    var sharing: ShareItem?
    /// What the notice offers to review, alongside sharing.
    private(set) var reviewable: ReviewTarget?
    var reviewing: ReviewTarget?
    /// Windows open for writing something, which a link or notification mustn't close.
    var writing = 0
    /// A title ranked for the first time, which the notice offers to log as watched today.
    private(set) var loggable: ReviewTarget?
    /// The matchup that decided the place, for changing its answer.
    private var lastMatchup: Matchup?
    /// Counts finished rankings, so a search can close after one.
    private(set) var finished = 0
    /// Goes up at a good moment to ask for an App Store rating: after the 10th, 50th and 200th
    /// title ranked on this phone. Apple decides whether the request shows, at most three times a year.
    private(set) var ratingMoments = 0
    static let askForRatingAfter: Set<Int> = [10, 50, 200]
    private static let rankedHereKey = "rankedHere"
    /// How to place the next title, as chosen last time.
    var isQuick: Bool { didSet { defaults.set(isQuick, forKey: Self.quickKey) } }
    private static let quickKey = "quickPlacing"
    private let store: LibraryStore
    @ObservationIgnored private let defaults: UserDefaults

    init(store: LibraryStore, defaults: UserDefaults = .standard) {
        self.store = store
        self.defaults = defaults
        isQuick = defaults.bool(forKey: Self.quickKey)
    }

    /// New titles ranked on this phone. Re-ranking doesn't count.
    var rankedHere: Int { defaults.integer(forKey: Self.rankedHereKey) }

    /// Ranks it among movies or shows: the ones showing, unless told otherwise.
    func start(_ title: Title, in kind: MediaKind? = nil) {
        guard store.loadError == nil else { return }
        let kind = kind ?? self.kind
        let ranked = store.ranked(kind)
        // The list without this title, so re-ranking compares it with the rest.
        // Nothing is stored until the last choice, so cancelling changes nothing.
        let others = ranked.filter { $0.id != title.id }
        if others.isEmpty && !ranked.isEmpty {
            withAnimation { notice = "That’s your only ranked \(kind.noun)." }
            return
        }
        // Placed quickly before: this time it's for the exact spot.
        let session = RankingSession(newTitle: title, list: others, quick: isQuick && !store.isRough(title.id, in: kind))
        if session.isDone { finish(session, in: kind) } else { matchup = Matchup(kind: kind, session: session) }
    }

    /// The list may have changed meanwhile, from another device.
    func finish(_ session: RankingSession, in kind: MediaKind) {
        guard let index = session.position(in: store.ranked(kind)) else { return }
        let wasNew = matchup?.wasNew == true || !isRanked(session.newTitle.id, in: kind)
        finish(session.newTitle, at: index, in: kind, isRough: session.isRough)
        // With an answer changed it's re-ranked, but still just watched.
        if wasNew { loggable = ReviewTarget(title: session.newTitle, kind: kind) }
        lastMatchup = session.previous.map { Matchup(kind: kind, session: $0, wasNew: wasNew) }
    }

    /// Whether the notice offers to change the last answer: only while its title is still ranked.
    var canChangeAnswer: Bool { lastMatchup.map { isRanked($0.session.newTitle.id, in: $0.kind) } ?? false }

    /// Opens the last matchup again. The title stays where it is until that's answered.
    func changeAnswer() {
        guard canChangeAnswer, let last = lastMatchup else { return }
        notice = nil
        matchup = last
    }

    func finish(_ title: Title, at index: Int, in kind: MediaKind, isRough: Bool = false) {
        let isNew = !isRanked(title.id, in: kind)
        store.place(title, at: index, in: kind, isRough: isRough)
        matchup = nil
        finished += 1
        if isNew {
            let count = rankedHere + 1
            defaults.set(count, forKey: Self.rankedHereKey)
            if Self.askForRatingAfter.contains(count) { ratingMoments += 1 }
        }
        let value = score(index: index, total: store.ranked(kind).count)
        withAnimation { notice = "\(title.title) \(isNew ? "ranked" : "re-ranked") \(isRough ? "about " : "")#\(index + 1) (\(formatScore(value)))." }
        shareable = ShareItem(title.id, in: store.ranked(kind), isTV: kind == .tv)
        reviewable = ReviewTarget(title: title, kind: kind)
        if isNew { loggable = ReviewTarget(title: title, kind: kind) }
    }

    /// Opens the share card of a ranked title.
    func share(_ title: Title, in kind: MediaKind) {
        sharing = ShareItem(title.id, in: store.ranked(kind), isTV: kind == .tv)
    }

    // MARK: Watchlist

    func isOnWatchlist(_ id: TitleID, in kind: MediaKind) -> Bool { store.watchlist(kind).contains { $0.id == id } }
    func isRanked(_ id: TitleID, in kind: MediaKind) -> Bool { store.ranked(kind).contains { $0.id == id } }

    func toggleWatchlist(_ title: Title, in kind: MediaKind? = nil) {
        let kind = kind ?? self.kind
        if isOnWatchlist(title.id, in: kind) {
            store.remove(title.id, from: kind.watchlist)
            withAnimation { notice = "\(title.title) removed from your watchlist." }
        } else {
            watchLater(title, in: kind)
        }
    }

    /// Adds it to the watchlist, instead of ranking it if that had begun.
    func watchLater(_ title: Title, in kind: MediaKind) {
        matchup = nil
        guard store.addToWatchlist(title, in: kind) else { return }
        withAnimation { notice = "\(title.title) added to your watchlist." }
    }
}
