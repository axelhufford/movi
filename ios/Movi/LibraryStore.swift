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
    @ObservationIgnored private let engine: SyncEngine

    /// Lists and sync state are one file so they can never disagree after a crash.
    private nonisolated struct SavedFile: Codable {
        var library: Library
        var sync: SyncEngine.State
    }

    init(file: URL = URL.applicationSupportDirectory.appending(path: "library.json"),
         backend: any SyncBackend = NoCloud(), clock: any SyncClock = SystemClock(),
         onSaved: @escaping (SyncEngine.Saved) -> Void = { _ in }) {
        self.file = file
        var saved = SavedFile(library: Library(), sync: SyncEngine.State())
        var problem: String?
        if FileManager.default.fileExists(atPath: file.path) {
            do {
                saved = try Self.read(Data(contentsOf: file))
            } catch {
                problem = "Your saved rankings couldn't be read. They are still on this phone and won't be changed."
            }
        }
        engine = SyncEngine(backend: backend, clock: clock, library: saved.library, state: saved.sync)
        library = engine.library
        loadError = problem
        engine.onChange = { [weak self] in self?.store() }
        engine.onStatus = { [weak self] in self?.status = $0 }
        engine.onSaved = onSaved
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
    /// website does. Nothing ranked since leaves, and watchlists stay as they are.
    /// Returns how many titles came back.
    @discardableResult
    func restore(_ backup: Library) -> Int {
        guard loadError == nil else { return 0 }
        let had = Set((library.movies + library.tvShows).map(\.id))
        let back = Set((backup.movies + backup.tvShows).map(\.id)).subtracting(had).count
        edit { next in
            next.movies = mergeLists(base: nil, local: next.movies, remote: backup.movies)
            next.tvShows = mergeLists(base: nil, local: next.tvShows, remote: backup.tvShows)
        }
        return back
    }

    /// Adds films from Letterboxd that aren't ranked yet, placed by their star ratings.
    /// Nothing leaves and nothing ranked moves. Returns what was added.
    @discardableResult
    func importMovies(_ matches: [ImportMatch]) -> [Title] {
        guard loadError == nil else { return [] }
        var added: [Title] = []
        edit { next in
            let merged = mergeImported(next.movies, matches)
            next.movies = merged.list
            added = merged.added
        }
        return added
    }

    /// Who may see these lists: everyone, or followers they approve.
    func setPrivate(_ isPrivate: Bool) { edit { $0.isPrivate = isPrivate } }

    private func edit(_ change: (inout Library) -> Void) {
        guard loadError == nil else { return }
        var next = engine.library
        change(&next)
        engine.update(next)
    }

    // MARK: Syncing

    func signIn(_ uid: String) {
        guard loadError == nil else { return }
        engine.signIn(uid)
    }

    func signOut() { engine.signOut() }

    /// Signing out on purpose: this account's lists wait, put away, for its next
    /// sign-in here, and the phone shows empty lists.
    func putAway() {
        guard loadError == nil else { return }
        engine.putAway()
    }

    /// After this account has been deleted. Nobody else's lists are touched.
    func forget(_ uid: String) {
        guard loadError == nil else { return }
        engine.forget(uid)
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
            saveError = "Couldn't save your latest change. Check that this phone has free space."
        }
    }
}

/// A copy of the lists, kept each day they're used and before a big removal. Labelled
/// by date (2026-12-04), or date and time for one before a removal.
nonisolated struct Backup: Identifiable, Sendable {
    let label: String
    let library: Library
    var id: String { label }

    /// Noon of the day in the label, here, so no time zone moves it to another day.
    var date: Date? {
        let parts = label.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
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
