import Foundation

/// A profile as the cloud holds it.
public struct CloudProfile: Equatable, Sendable {
    public var library: Library
    public var rev: Int

    public init(library: Library, rev: Int) {
        self.library = library
        self.rev = rev
    }
}

/// What a save works out from the profile it found.
public struct SyncOutcome: Sendable {
    public let merged: Library
    public let rev: Int
    /// There was no profile before this save.
    public let created: Bool
    /// False when the cloud already has all of it.
    public let writes: Bool
}

/// The cloud, as the engine needs it.
@MainActor public protocol SyncBackend: AnyObject {
    /// Calls back with server-confirmed data only. Returns a way to stop.
    func watch(_ uid: String, onProfile: @escaping @MainActor (CloudProfile?) -> Void,
               onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void
    /// Reads the profile and saves what `decide` makes of it, in one transaction.
    /// `decide` may be called more than once; the last outcome counts.
    func transact(_ uid: String, decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome
    /// Keeps a copy. One already there with that label stands.
    func backup(_ uid: String, library: Library, label: String) async throws
}

@MainActor public protocol SyncClock: AnyObject {
    /// Returns a way to cancel.
    func after(_ seconds: Double, _ action: @escaping @MainActor () -> Void) -> @MainActor () -> Void
}

public enum SyncStatus: Equatable, Sendable { case signedOut, loading, saving, synced, waiting }

/// What the user did here, for announcing. Titles that arrive from another
/// device or are put back by a sync are never in it.
public struct SyncEdits: Equatable, Sendable {
    public var addedMovies: [TitleID] = []
    public var addedShows: [TitleID] = []
    public var topMoviesChanged = false
    public var topShowsChanged = false
    /// The top 10 from before it first changed.
    var topMoviesWas: [TitleID]?, topShowsWas: [TitleID]?

    public init() {}
    public var isEmpty: Bool { self == SyncEdits() }

    mutating func note(from before: Library, to after: Library) {
        func added(_ list: KeyPath<Library, [Title]>, _ known: [TitleID]) -> [TitleID] {
            let had = Set(before[keyPath: list].map(\.id)), has = Set(after[keyPath: list].map(\.id))
            return known.filter(has.contains) + after[keyPath: list].map(\.id).filter { !had.contains($0) && !known.contains($0) }
        }
        func topChanged(_ list: KeyPath<Library, [Title]>) -> Bool {
            before[keyPath: list].count >= 10 && before[keyPath: list].prefix(10).map(\.id) != after[keyPath: list].prefix(10).map(\.id)
        }
        addedMovies = added(\.movies, addedMovies)
        addedShows = added(\.tvShows, addedShows)
        if !topMoviesChanged, topChanged(\.movies) { (topMoviesChanged, topMoviesWas) = (true, before.movies.prefix(10).map(\.id)) }
        if !topShowsChanged, topChanged(\.tvShows) { (topShowsChanged, topShowsWas) = (true, before.tvShows.prefix(10).map(\.id)) }
    }

    /// Undone before it was saved, as an import can be: no longer news.
    mutating func dropUndone(in library: Library) {
        let movies = Set(library.movies.map(\.id)), shows = Set(library.tvShows.map(\.id))
        addedMovies.removeAll { !movies.contains($0) }
        addedShows.removeAll { !shows.contains($0) }
        if topMoviesChanged, topMoviesWas == library.movies.prefix(10).map(\.id) { (topMoviesChanged, topMoviesWas) = (false, nil) }
        if topShowsChanged, topShowsWas == library.tvShows.prefix(10).map(\.id) { (topShowsChanged, topShowsWas) = (false, nil) }
    }

    mutating func join(_ later: SyncEdits) {
        addedMovies += later.addedMovies.filter { !addedMovies.contains($0) }
        addedShows += later.addedShows.filter { !addedShows.contains($0) }
        if !topMoviesChanged { (topMoviesChanged, topMoviesWas) = (later.topMoviesChanged, later.topMoviesWas) }
        if !topShowsChanged { (topShowsChanged, topShowsWas) = (later.topShowsChanged, later.topShowsWas) }
    }
}

/// Keeps this phone's lists and the cloud profile in step. Mirrors
/// src/core/sync.mjs on the website; the rules are explained there and in
/// merge.mjs. Knows nothing about SwiftUI or Firebase.
@MainActor public final class SyncEngine {
    /// What has to survive a restart, saved together with the lists.
    public struct State: Codable, Equatable, Sendable {
        public var owner: String?
        /// The last copy this phone and the cloud agreed on.
        public var base: Library?
        /// Taken off a list here since `base`. Nothing else removes a title.
        public var removed = Library.Removals()
        public var backupDay: String?
        /// Other accounts' lists on this phone, unsaved edits and all.
        public var put: [String: PutAway] = [:]

        public init() {}

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            owner = try c.decodeIfPresent(String.self, forKey: .owner)
            base = try c.decodeIfPresent(Library.self, forKey: .base)
            removed = try c.decodeIfPresent(Library.Removals.self, forKey: .removed) ?? Library.Removals()
            backupDay = try c.decodeIfPresent(String.self, forKey: .backupDay)
            put = try c.decodeIfPresent([String: PutAway].self, forKey: .put) ?? [:]
        }
    }

    public struct PutAway: Codable, Equatable, Sendable {
        public var library: Library
        public var base: Library?
        public var removed: Library.Removals
    }

    public struct Saved: Sendable {
        public let edits: SyncEdits
        public let library: Library
        public let created: Bool
    }

    public private(set) var library: Library
    public private(set) var state: State
    public private(set) var status = SyncStatus.signedOut { didSet { if status != oldValue { onStatus?(status) } } }

    /// The lists or the state changed and should be stored.
    public var onChange: (() -> Void)?
    public var onStatus: ((SyncStatus) -> Void)?
    public var onSaved: ((Saved) -> Void)?

    private let backend: any SyncBackend
    private let clock: any SyncClock
    private let delay: Double
    private let retry: (Int) -> Double
    private let today: () -> Date

    private var uid: String?
    private var isReady = false, isSaving = false, savedRev = 0, failures = 0, generation = 0
    private var edits = SyncEdits(), isQuiet = false
    /// The newest profile seen while saving. Outer nil: none.
    private var held: CloudProfile??
    private var saving: Task<Void, Never>?
    private var cancelSave: (@MainActor () -> Void)?
    private var cancelRewatch: (@MainActor () -> Void)?
    private var cancelPatience: (@MainActor () -> Void)?
    private var stopWatch: (@MainActor () -> Void)?

    /// Taking off this many titles at once gets its own backup.
    private static let bulk = 5

    public init(backend: any SyncBackend, clock: any SyncClock, library: Library, state: State = State(), delay: Double = 1.5,
                retry: @escaping (Int) -> Double = { min(60, 2 * pow(2, Double($0))) }, today: @escaping () -> Date = { Date() }) {
        self.backend = backend
        self.clock = clock
        self.library = library.stored()
        self.state = state
        self.delay = delay
        self.retry = retry
        self.today = today
    }

    public var isPending: Bool { cancelSave != nil || isSaving }
    /// The account's own lists haven't been seen since signing in, so what's here may not be all.
    public var isAwaitingLists: Bool { uid != nil && !isReady }

    // MARK: Edits

    /// The lists after something the user did.
    public func update(_ next: Library) {
        let next = next.stored()
        guard next != library else {
            isQuiet = false // nothing changed, so the next edit is news again
            return
        }
        if isQuiet { edits.dropUndone(in: next) } else { edits.note(from: library, to: next) }
        isQuiet = false
        library = next
        onChange?()
        schedule(delay)
    }

    /// The next edit isn't news, e.g. restoring a backup.
    public func quietly() { isQuiet = true }

    /// Call for every title the user takes off a list, before `update`.
    public func recordRemoved(_ ids: [TitleID], from list: ListName) {
        let new = ids.filter { !state.removed[keyPath: list.removals].contains($0) }
        guard !new.isEmpty else { return }
        if let uid, new.count >= Self.bulk {
            let copy = library, label = Self.label(today(), time: true)
            Task { try? await backend.backup(uid, library: copy, label: label) }
        }
        state.removed[keyPath: list.removals] += new
        onChange?()
    }

    // MARK: Signing in and out

    public func signIn(_ nextUID: String) {
        guard uid != nextUID else { return }
        stop()
        if let owner = state.owner, owner != nextUID {
            // These lists are another account's. Put them away rather than mix them in.
            state.put[owner] = PutAway(library: library, base: state.base, removed: state.removed)
            let theirs = state.put.removeValue(forKey: nextUID)
            state.base = theirs?.base
            state.removed = theirs?.removed ?? Library.Removals()
            state.backupDay = nil
            edits = SyncEdits()
            library = theirs?.library ?? Library()
        }
        if state.owner == nil {
            if let theirs = state.put.removeValue(forKey: nextUID) {
                // Back from being put away at sign-out. Anything ranked here since
                // joins in: kept, every title of both, in the account's order.
                state.base = theirs.base
                state.removed = theirs.removed
                state.backupDay = nil
                let isBlank = [library.movies, library.tvShows, library.watchlist, library.tvWatchlist].allSatisfy(\.isEmpty)
                library = isBlank ? theirs.library
                    : mergeLibraries(base: nil, local: library, remote: theirs.library, removed: Library.Removals())
            } else {
                // Removals from before this phone had an account were from a list the
                // account never saw; they say nothing about the account's own titles.
                state.removed = Library.Removals()
            }
        }
        state.owner = nextUID
        uid = nextUID
        onChange?()
        status = .loading
        watch(nextUID, attempt: 0)
        // With no connection the listener just stays quiet.
        let mine = generation
        cancelPatience = clock.after(10) { [weak self] in
            guard let self, mine == self.generation, !self.isReady else { return }
            self.status = .waiting
        }
    }

    public func signOut() {
        stop()
        status = .signedOut
    }

    /// Signing out on purpose: this account's lists, unsaved edits and all, are put
    /// away until it signs in here again, and the phone shows empty lists. Lists
    /// that belong to nobody stay.
    public func putAway() {
        signOut()
        guard let owner = state.owner else { return }
        state.put[owner] = PutAway(library: library, base: state.base, removed: state.removed)
        state.owner = nil
        state.base = nil
        state.removed = Library.Removals()
        state.backupDay = nil
        edits = SyncEdits()
        library = Library()
        onChange?()
    }

    /// For an account that has been deleted: its lists go from this phone. Lists
    /// belonging to any other account, or to nobody, are left alone.
    @discardableResult
    public func forget(_ goneUID: String) -> Bool {
        if uid == goneUID { signOut() }
        state.put[goneUID] = nil
        let isCurrent = state.owner == goneUID
        if isCurrent {
            state.owner = nil
            state.base = nil
            state.removed = Library.Removals()
            state.backupDay = nil
            edits = SyncEdits()
            library = Library()
        }
        onChange?()
        return isCurrent
    }

    /// For an account that was deleted on another device: its lists stay on this phone
    /// and belong to nobody, so the next account to sign in keeps them, like any ranked
    /// signed out.
    @discardableResult
    public func disown(_ goneUID: String) -> Bool {
        if uid == goneUID { signOut() }
        guard state.owner == goneUID else { return false }
        state.owner = nil
        state.base = nil
        state.removed = Library.Removals()
        state.backupDay = nil
        edits = SyncEdits()
        onChange?()
        return true
    }

    /// Saves what is waiting now, e.g. when back online or leaving the app. Back once
    /// any save already under way is through, too.
    public func flush() async {
        if isSaving { await saving?.value }
        guard let cancelSave else { return }
        cancelSave()
        self.cancelSave = nil
        await save()
    }

    private func stop() {
        generation += 1
        cancelSave?()
        cancelRewatch?()
        cancelPatience?()
        stopWatch?()
        cancelSave = nil
        cancelRewatch = nil
        cancelPatience = nil
        stopWatch = nil
        uid = nil
        isReady = false
        isSaving = false
        held = nil
        failures = 0
        savedRev = 0
    }

    // MARK: From the cloud

    // Listeners end on an error, so start a new one after a pause.
    private func watch(_ owner: String, attempt: Int) {
        let mine = generation
        var attempt = attempt
        stopWatch = backend.watch(owner) { [weak self] profile in
            guard let self, mine == self.generation else { return }
            attempt = 0
            self.backUpOnce(owner, profile)
            if self.isSaving { self.held = .some(profile) } else { self.absorb(profile) }
        } onError: { [weak self] _ in
            guard let self, mine == self.generation else { return }
            self.status = .waiting
            self.cancelRewatch = self.clock.after(self.retry(attempt)) { [weak self] in
                guard let self, mine == self.generation else { return }
                self.watch(owner, attempt: attempt + 1)
            }
        }
    }

    private func backUpOnce(_ owner: String, _ profile: CloudProfile?) {
        let day = Self.label(today(), time: false), mine = generation
        guard let profile, state.backupDay != day else { return }
        Task {
            // Refused or offline: tried again with the next profile.
            guard (try? await backend.backup(owner, library: profile.library, label: day)) != nil, mine == generation else { return }
            state.backupDay = day
            onChange?()
        }
    }

    private func absorb(_ profile: CloudProfile?) {
        if let profile, profile.rev < savedRev { return } // older than our own save
        isReady = true
        guard let profile else {
            savedRev = 0
            if library.hasTitles { schedule(delay) } else { status = .synced }
            return
        }
        let merged = mergeLibraries(base: state.base, local: library, remote: profile.library, removed: state.removed)
        state.base = profile.library.stored()
        library = merged.stored()
        onChange?()
        if Self.differs(merged, profile, pending: state.removed) { schedule(delay) } else { status = .synced }
    }

    nonisolated private static func differs(_ merged: Library, _ profile: CloudProfile, pending: Library.Removals) -> Bool {
        if merged.stored() != profile.library.stored() { return true }
        return ListName.allCases.contains { list in
            let recorded = Set(profile.library.removed[keyPath: list.removals]), now = Set(merged.removed[keyPath: list.removals])
            return pending[keyPath: list.removals].contains { now.contains($0) && !recorded.contains($0) }
        }
    }

    // MARK: To the cloud

    private func schedule(_ seconds: Double) {
        guard uid != nil, isReady else { return }
        cancelSave?()
        cancelSave = clock.after(seconds) { [weak self] in
            guard let self else { return }
            self.cancelSave = nil
            Task { await self.save() }
        }
    }

    private func save() async {
        guard let owner = uid, isReady, !isSaving else { return }
        isSaving = true
        let mine = generation
        let task = Task { await save(owner, mine) }
        saving = task
        await task.value
    }

    private func save(_ owner: String, _ mine: Int) async {
        guard mine == generation else { return } // signed out before it began
        let sent = library, base = state.base, removed = state.removed, sentEdits = edits
        edits = SyncEdits()
        status = .saving
        do {
            let outcome = try await backend.transact(owner) { profile in
                let merged = mergeLibraries(base: base, local: sent, remote: profile?.library, removed: removed)
                let writes = profile.map { Self.differs(merged, $0, pending: removed) } ?? true
                return SyncOutcome(merged: merged, rev: (profile?.rev ?? 0) + (writes ? 1 : 0), created: profile == nil, writes: writes)
            }
            guard mine == generation else { return } // signed out or switched meanwhile
            failures = 0
            savedRev = outcome.rev
            // Removals made while saving still have to be sent.
            var later = Library.Removals()
            for list in ListName.allCases {
                let gone = Set(removed[keyPath: list.removals])
                later[keyPath: list.removals] = state.removed[keyPath: list.removals].filter { !gone.contains($0) }
            }
            let next = outcome.merged.stored(), now = library
            state.removed = later
            state.base = next
            library = now == sent ? next : Self.rebase(seen: sent, current: now, next: next, removed: later)
            onChange?()
            if outcome.created || !sentEdits.isEmpty { onSaved?(Saved(edits: sentEdits, library: next, created: outcome.created)) }
            status = .synced
            finishSave(mine)
            // Edits made while saving go in the next save.
            if now != sent || later != Library.Removals() { schedule(delay) }
        } catch {
            guard mine == generation else { return }
            let newer = edits
            edits = sentEdits
            edits.join(newer)
            edits.dropUndone(in: library)
            // Two devices saving at once look like a refusal to the slower one. That
            // sorts itself out on the first retry, so it isn't worth a warning.
            if failures > 0 { status = .waiting }
            schedule(retry(failures))
            failures += 1
            finishSave(mine)
        }
    }

    private func finishSave(_ mine: Int) {
        guard mine == generation else { return }
        isSaving = false
        guard let waiting = held else { return }
        held = nil
        absorb(waiting)
    }

    /// Moves edits made since `seen` onto `next`.
    nonisolated static func rebase(seen: Library, current: Library, next: Library, removed: Library.Removals) -> Library {
        var out = Library()
        out.isPrivate = current.isPrivate != seen.isPrivate ? current.isPrivate : next.isPrivate
        for list in ListName.allCases {
            let path = list.titles
            if current[keyPath: path] == seen[keyPath: path] { out[keyPath: path] = next[keyPath: path]; continue }
            // Titles the sync itself took out: those removals are real.
            let kept = Set(next[keyPath: path].map(\.id))
            out[keyPath: path] = mergeLists(base: seen[keyPath: path], local: current[keyPath: path], remote: next[keyPath: path],
                                            removed: removed[keyPath: list.removals], remoteRemoved: seen[keyPath: path].map(\.id).filter { !kept.contains($0) })
        }
        return out
    }

    /// "2026-12-01", or with a time "2026-12-01T03-04-05", in UTC like the website's.
    nonisolated static func label(_ date: Date, time: Bool) -> String {
        let text = date.formatted(Date.ISO8601FormatStyle(timeZone: .gmt))
        return time ? String(text.prefix(19)).replacingOccurrences(of: ":", with: "-") : String(text.prefix(10))
    }
}

public enum ListName: CaseIterable, Sendable {
    case movies, tvShows, watchlist, tvWatchlist

    public var titles: WritableKeyPath<Library, [Title]> {
        switch self {
        case .movies: \.movies
        case .tvShows: \.tvShows
        case .watchlist: \.watchlist
        case .tvWatchlist: \.tvWatchlist
        }
    }

    public var removals: WritableKeyPath<Library.Removals, [TitleID]> {
        switch self {
        case .movies: \.movies
        case .tvShows: \.tvShows
        case .watchlist: \.watchlist
        case .tvWatchlist: \.tvWatchlist
        }
    }
}

extension Library {
    /// The lists and privacy as they're stored, without the record of removals.
    public func stored() -> Library {
        var out = Library()
        out.isPrivate = isPrivate
        for list in ListName.allCases {
            out[keyPath: list.titles] = self[keyPath: list.titles].map { title in
                var title = title
                if title.rating == 0 { title.rating = nil } // the website stores an unknown rating as none
                return title
            }
        }
        return out
    }

    public var hasTitles: Bool { ListName.allCases.contains { !self[keyPath: $0.titles].isEmpty } }
}
