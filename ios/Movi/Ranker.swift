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
    }

    var kind = MediaKind.movies
    var matchup: Matchup?
    var notice: String? {
        didSet {
            shareable = nil
            if notice != nil { said += 1 }
        }
    }
    /// Tells one notice from the same words said again.
    private(set) var said = 0
    /// What the notice offers to share. Gone as soon as anything else is said.
    private(set) var shareable: ShareItem?
    var sharing: ShareItem?
    /// Counts finished rankings, so a search can close after one.
    private(set) var finished = 0
    private let store: LibraryStore

    init(store: LibraryStore) { self.store = store }

    /// Ranks it among movies or shows: the ones showing, unless told otherwise.
    func start(_ title: Title, in kind: MediaKind? = nil) {
        guard store.loadError == nil else { return }
        let kind = kind ?? self.kind
        let ranked = store.ranked(kind)
        // The list without this title, so re-ranking compares it with the rest.
        // Nothing is stored until the last choice, so cancelling changes nothing.
        let others = ranked.filter { $0.id != title.id }
        if others.isEmpty && !ranked.isEmpty {
            withAnimation { notice = "That's your only ranked \(kind.noun)." }
            return
        }
        let session = RankingSession(newTitle: title, list: others)
        if session.isDone { finish(session, in: kind) } else { matchup = Matchup(kind: kind, session: session) }
    }

    /// The list may have changed meanwhile, from another device.
    func finish(_ session: RankingSession, in kind: MediaKind) {
        guard let index = session.position(in: store.ranked(kind)) else { return }
        finish(session.newTitle, at: index, in: kind)
    }

    func finish(_ title: Title, at index: Int, in kind: MediaKind) {
        store.place(title, at: index, in: kind)
        matchup = nil
        finished += 1
        let value = score(index: index, total: store.ranked(kind).count)
        withAnimation { notice = "\(title.title) ranked #\(index + 1) (\(value.formatted(.number.precision(.fractionLength(1)))))" }
        shareable = ShareItem(title.id, in: store.ranked(kind), isTV: kind == .tv)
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
            withAnimation { notice = "\(title.title) removed from your watchlist" }
        } else {
            watchLater(title, in: kind)
        }
    }

    /// Adds it to the watchlist, instead of ranking it if that had begun.
    func watchLater(_ title: Title, in kind: MediaKind) {
        matchup = nil
        guard store.addToWatchlist(title, in: kind) else { return }
        withAnimation { notice = "\(title.title) added to your watchlist" }
    }
}
