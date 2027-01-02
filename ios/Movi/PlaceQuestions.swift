import Foundation
import MoviCore
import Observation

/// “Does this look right?”: a question or two a day about places in My Ranking, for movies
/// and for shows. What was asked stays on this phone.
@Observable
final class PlaceQuestions {
    struct Answer: Equatable {
        let text: String
        /// The two asked about, as they were.
        let above, below: Title
        /// They changed places, which can be undone.
        var isSwapped = false
        let day: String
    }

    private struct Saved: Codable {
        var movies = PlaceChecks(), tvShows = PlaceChecks()
    }

    private(set) var answer: Answer?
    private var check: PlaceCheck?
    private var kind = MediaKind.movies
    private var saved: Saved {
        didSet { defaults.set(try? JSONEncoder().encode(saved), forKey: Self.key) }
    }
    private static let key = "placeChecks"
    private let store: LibraryStore
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let now: () -> Date

    init(store: LibraryStore, defaults: UserDefaults = .standard, now: @escaping () -> Date = { .now }) {
        self.store = store
        self.defaults = defaults
        self.now = now
        saved = defaults.data(forKey: Self.key).flatMap { try? JSONDecoder().decode(Saved.self, from: $0) } ?? Saved()
    }

    private var today: String { dayOf(now()) }
    private var checks: PlaceChecks {
        get { kind == .movies ? saved.movies : saved.tvShows }
        set { if kind == .movies { saved.movies = newValue } else { saved.tvShows = newValue } }
    }

    /// The question to show: none once the list has changed under it, until the next `refresh`.
    var current: PlaceCheck? {
        guard answer == nil, let check, check.fits(store.ranked(kind), rough: store.rough(kind)) else { return nil }
        return check
    }

    var hasMore: Bool { checks.left(on: today) > 0 }
    /// Only while the two are still next to each other.
    var canUndo: Bool {
        guard let answer, answer.isSwapped else { return false }
        return areNeighbors(answer.below.id, answer.above.id, in: store.ranked(kind))
    }

    /// Call when the list, its rough spots or the day may have changed.
    func refresh(_ shown: MediaKind) {
        if shown != kind { (kind, answer, check) = (shown, nil, nil) }
        let list = store.ranked(kind)
        if let now = answer, now.day != today || ![now.above.id, now.below.id].allSatisfy({ id in list.contains { $0.id == id } }) { answer = nil }
        guard answer == nil, store.loadError == nil else { return }
        guard hasMore else { return check = nil }
        if current == nil { check = PlaceCheck.next(in: list, asked: checks.asked, rough: store.rough(kind)) }
    }

    /// Which of the two goes first.
    func prefer(lower: Bool) {
        guard case .pair(let above, let below)? = current, let place = store.ranked(kind).firstIndex(where: { $0.id == above.id }) else { return }
        note()
        if lower { store.put(below.id, above: above.id, in: kind) }
        let text = lower ? "\(below.title) is now #\(place + 1), just above \(above.title)."
            : "\(above.title) stays at #\(place + 1), just above \(below.title)."
        answer = Answer(text: text, above: above, below: below, isSwapped: lower, day: today)
    }

    func undo() {
        guard canUndo, let answer else { return }
        store.put(answer.above.id, above: answer.below.id, in: kind)
        self.answer = Answer(text: "Put back as it was.", above: answer.above, below: answer.below, day: answer.day)
    }

    func oneMore() {
        answer = nil
        refresh(kind)
    }

    /// The title with a rough spot, to be ranked again. The next question is there if it isn't.
    func findSpot() -> Title? {
        guard case .rough(let title)? = current else { return nil }
        note()
        refresh(kind)
        return title
    }

    /// No more today.
    func notNow() {
        checks.note(nil, on: today)
        answer = nil
        check = nil
    }

    private func note() {
        guard let check else { return }
        checks.note(check.question, on: today)
        self.check = nil
    }
}
