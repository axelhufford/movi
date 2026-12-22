import Foundation
import MoviCore
import Observation

/// The lists on this phone, saved to one file with what syncing needs after every
/// change. Works the same signed out, offline or syncing.
@Observable
final class LibraryStore {
    private(set) var library = Library()
    private(set) var status = SyncStatus.signedOut
    /// Set when the saved file exists but can't be read. Nothing is saved over it.
    private(set) var loadError: String?
    private(set) var saveError: String?

    @ObservationIgnored private let file: URL
    @ObservationIgnored private let backend: any SyncBackend
    @ObservationIgnored private let clock: any SyncClock
    @ObservationIgnored private let onSaved: (SyncEngine.Saved) -> Void
    @ObservationIgnored private var engine: SyncEngine
    /// The file was read but isn't one. Otherwise the phone may let it be read next time.
    @ObservationIgnored private var isDamaged = false
    /// Signed in, but held up by a file that can't be read.
    @ObservationIgnored private var waiting: String?
    /// The watchlist before the last import, and what that took off it.
    @ObservationIgnored private var lastImport: (watchlist: [Title], taken: Set<TitleID>)?

    /// Lists and sync state are one file so they can never disagree after a crash.
    private nonisolated struct SavedFile: Codable {
        var library: Library
        var sync: SyncEngine.State
    }

    init(file: URL = URL.applicationSupportDirectory.appending(path: "library.json"),
         backend: any SyncBackend = NoCloud(), clock: any SyncClock = SystemClock(),
         onSaved: @escaping (SyncEngine.Saved) -> Void = { _ in }) {
        self.file = file
        self.backend = backend
        self.clock = clock
        self.onSaved = onSaved
        var saved = SavedFile(library: Library(), sync: SyncEngine.State())
        var problem: String?
        if FileManager.default.fileExists(atPath: file.path) {
            let data = try? Data(contentsOf: file)
            if let found = data.flatMap({ try? Self.read($0) }) {
                saved = found
            } else {
                problem = "Your saved rankings couldn’t be read. They are still on this phone and won’t be changed."
                isDamaged = data != nil
            }
        }
        engine = SyncEngine(backend: backend, clock: clock, library: saved.library, state: saved.sync)
        library = engine.library
        loadError = problem
        listen()
    }

    private func listen() {
        engine.onChange = { [weak self] in self?.store() }
        engine.onStatus = { [weak self] in self?.status = $0 }
        engine.onSaved = onSaved
    }

    /// The way on from a saved file that can't be read: it is kept under another name,
    /// and the lists start empty, or as the account has them. False if it couldn't be moved.
    @discardableResult
    func startOver() -> Bool {
        guard loadError != nil else { return true }
        let name = "\(file.deletingPathExtension().lastPathComponent)-unreadable-\(Int(Date.now.timeIntervalSince1970)).json"
        do { try FileManager.default.moveItem(at: file, to: file.deletingLastPathComponent().appending(path: name)) } catch { return false }
        loadError = nil
        isDamaged = false
        if let uid = waiting { signIn(uid) }
        return true
    }

    /// The first version's file was the bare lists.
    private static func read(_ data: Data) throws -> SavedFile {
        struct Shape: Decodable { let library: Library? }
        let decoder = JSONDecoder()
        if try decoder.decode(Shape.self, from: data).library != nil { return try decoder.decode(SavedFile.self, from: data) }
        var old = try decoder.decode(Library.self, from: data)
        var sync = SyncEngine.State()
        sync.removed = old.removed
        old.removed = Library.Removals()
        return SavedFile(library: old, sync: sync)
    }

    func ranked(_ kind: MediaKind) -> [Title] { library[keyPath: kind.ranked.titles] }
    func watchlist(_ kind: MediaKind) -> [Title] { library[keyPath: kind.watchlist.titles] }

    // MARK: Edits

    /// Puts a title at a position, whether it is new or being re-ranked.
    func place(_ title: Title, at index: Int, in kind: MediaKind) {
        edit { next in
            let list = kind.ranked.titles
            // Keep what is already stored if the title was ranked before.
            let existing = next[keyPath: list].first { $0.id == title.id }
            next[keyPath: list].removeAll { $0.id == title.id }
            next[keyPath: list].insert(existing ?? title, at: min(max(index, 0), next[keyPath: list].count))
            // Ranking a title takes it off the watchlist.
            if next[keyPath: kind.watchlist.titles].contains(where: { $0.id == title.id }) {
                engine.recordRemoved([title.id], from: kind.watchlist)
                next[keyPath: kind.watchlist.titles].removeAll { $0.id == title.id }
            }
        }
    }

    /// Adds a title to the end of the watchlist, unless it is there or ranked.
    @discardableResult
    func addToWatchlist(_ title: Title, in kind: MediaKind) -> Bool {
        guard loadError == nil, !ranked(kind).contains(where: { $0.id == title.id }),
              !watchlist(kind).contains(where: { $0.id == title.id }) else { return false }
        edit { $0[keyPath: kind.watchlist.titles].append(title) }
        return true
    }

    /// The only way a title leaves a list. Recorded so a sync can tell it from a loss.
    func remove(_ id: TitleID, from list: ListName) {
        guard library[keyPath: list.titles].contains(where: { $0.id == id }) else { return }
        edit { next in
            engine.recordRemoved([id], from: list)
            next[keyPath: list.titles].removeAll { $0.id == id }
        }
    }

    /// Undoes an import: takes off what it added in one step, and puts back on the watchlist
    /// what it took off there. Kept out of the feed.
    func remove(_ ids: [TitleID], from list: ListName) {
        let gone = Set(ids).intersection(library[keyPath: list.titles].map(\.id))
        guard !gone.isEmpty else { return }
        edit(quietly: true) { next in
            engine.recordRemoved(ids.filter(gone.contains), from: list)
            next[keyPath: list.titles].removeAll { gone.contains($0.id) }
            guard list == .movies, let lastImport else { return }
            let before = lastImport.watchlist
            for (place, title) in before.enumerated() where lastImport.taken.contains(title.id) && gone.contains(title.id) {
                let now = next.watchlist.map(\.id)
                guard !now.contains(title.id) else { continue }
                // After the nearest title that was above it and is still there.
                let above = before[..<place].reversed().lazy.compactMap { now.firstIndex(of: $0.id) }.first
                next.watchlist.insert(title, at: above.map { $0 + 1 } ?? 0)
            }
        }
        if list == .movies { lastImport = nil }
    }

    func move(from source: IndexSet, to destination: Int, in kind: MediaKind) {
        edit { next in
            var list = next[keyPath: kind.ranked.titles]
            let moving = source.map { list[$0] }
            let target = destination - source.filter { $0 < destination }.count
            for index in source.sorted(by: >) { list.remove(at: index) }
            list.insert(contentsOf: moving, at: target)
            next[keyPath: kind.ranked.titles] = list
        }
    }

    /// Brings back what a backup had that is missing now, in the backup's order, as the
    /// website does. Nothing ranked since leaves, and watchlists stay as they are. Kept out
    /// of the feed. Returns how many titles came back, or nil if it couldn't be done.
    @discardableResult
    func restore(_ backup: Library) -> Int? {
        guard loadError == nil else { return nil }
        let had = Set((library.movies + library.tvShows).map(\.id))
        let back = Set((backup.movies + backup.tvShows).map(\.id)).subtracting(had).count
        edit(quietly: true) { next in
            next.movies = mergeLists(base: nil, local: next.movies, remote: backup.movies)
            next.tvShows = mergeLists(base: nil, local: next.tvShows, remote: backup.tvShows)
        }
        return back
    }

    /// Adds movies from Letterboxd that aren't ranked yet, placed by their star ratings.
    /// Nothing ranked leaves or moves. As with any ranking, what's added leaves the
    /// watchlist. Returns what was added.
    @discardableResult
    func importMovies(_ matches: [ImportMatch]) -> [Title] {
        guard loadError == nil else { return [] }
        var added: [Title] = []
        edit { next in
            let merged = mergeImported(next.movies, matches)
            next.movies = merged.list
            added = merged.added
            let ids = Set(added.map(\.id)), taken = next.watchlist.map(\.id).filter(ids.contains)
            lastImport = (next.watchlist, Set(taken))
            guard !taken.isEmpty else { return }
            engine.recordRemoved(taken, from: .watchlist)
            next.watchlist.removeAll { ids.contains($0.id) }
        }
        return added
    }

    /// Who may see these lists: everyone, or followers they approve.
    func setPrivate(_ isPrivate: Bool) { edit { $0.isPrivate = isPrivate } }

    private func edit(quietly: Bool = false, _ change: (inout Library) -> Void) {
        guard loadError == nil else { return }
        var next = engine.library
        change(&next)
        // Only if something changed, or the next edit would be the quiet one.
        if quietly, next.stored() != engine.library { engine.quietly() }
        engine.update(next)
    }

    // MARK: Syncing

    func signIn(_ uid: String) {
        waiting = uid
        // The account has the lists, so a damaged file needn't keep them away.
        if isDamaged, startOver() { return }
        guard loadError == nil else { return }
        lastImport = nil
        engine.signIn(uid)
    }

    func signOut() {
        waiting = nil
        engine.signOut()
    }

    /// Signing out on purpose: this account's lists wait, put away, for its next
    /// sign-in here, and the phone shows empty lists.
    func putAway() {
        waiting = nil
        lastImport = nil
        guard loadError == nil else { return }
        engine.putAway()
    }

    /// After this account has been deleted. Nobody else's lists are touched.
    func forget(_ uid: String) {
        guard loadError == nil else { return }
        engine.forget(uid)
    }

    /// After this account was deleted on another device. Its lists stay but belong to
    /// nobody, as if ranked while signed out, so the next account to sign in here adds them.
    func release(_ uid: String) {
        guard loadError == nil, engine.state.owner == uid else { return }
        engine.signOut()
        var state = engine.state
        state.owner = nil
        state.base = nil
        state.removed = Library.Removals()
        state.backupDay = nil
        engine = SyncEngine(backend: backend, clock: clock, library: engine.library, state: state)
        listen()
        store()
    }

    func flush() async { await engine.flush() }
    var isPending: Bool { engine.isPending }

    private func store() {
        guard loadError == nil else { return }
        if library != engine.library { library = engine.library }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(SavedFile(library: engine.library, sync: engine.state)).write(to: file, options: .atomic)
            saveError = nil
        } catch {
            saveError = "Couldn’t save your latest change. Check that this phone has free space."
        }
    }
}

/// A copy of the lists, kept each day they're used and before a big removal. Labelled
/// by date (2026-12-04), or date and time for one before a removal.
nonisolated struct Backup: Identifiable, Sendable {
    let label: String
    let library: Library
    var savedAt: Date?
    var id: String { label }

    /// When it was made. Labels are in UTC, where it may already have been the next day.
    var date: Date? {
        if let savedAt { return savedAt }
        let parts = label.split { $0 == "-" || $0 == "T" }.compactMap { Int($0) }
        var calendar = Calendar(identifier: .gregorian)
        if parts.count == 6 {
            calendar.timeZone = .gmt
            return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4], second: parts[5]))
        }
        // Noon, so no time zone moves it to another day.
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
    var isBeforeRemoval: Bool { label.count > 10 }
}

/// For when Firebase isn't set up: everything stays on the phone.
final class NoCloud: SyncBackend {
    private struct Unavailable: Error {}
    func watch(_ uid: String, onProfile: @escaping @MainActor (CloudProfile?) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void { {} }
    func transact(_ uid: String, decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome { throw Unavailable() }
    func backup(_ uid: String, library: Library, label: String) async throws { throw Unavailable() }
}

final class SystemClock: SyncClock {
    func after(_ seconds: Double, _ action: @escaping @MainActor () -> Void) -> @MainActor () -> Void {
        let task = Task { @MainActor in
            guard (try? await Task.sleep(for: .seconds(seconds))) != nil, !Task.isCancelled else { return }
            action()
        }
        return { task.cancel() }
    }
}
