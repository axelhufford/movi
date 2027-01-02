import Foundation
import MoviCore
import Observation

/// The lists on this phone, saved to one file with what syncing needs after every
/// change. Works the same signed out, offline or syncing.
@Observable
final class LibraryStore {
    private(set) var library = Library()
    private(set) var status = SyncStatus.signedOut
    /// Whether an empty list may only be one that hasn't arrived.
    enum Awaited { case loading, unreached }
    var awaited: Awaited? {
        switch status {
        case .loading: .loading
        case .waiting where engine.isAwaitingLists: .unreached
        default: nil
        }
    }
    /// Set when the saved file exists but can't be read. Nothing is saved over it.
    private(set) var loadError: String?
    private(set) var saveError: String?
    /// Titles placed quickly, by the numbers of their lists here. On this phone only, never
    /// in the lists or the account, as older versions read those.
    private(set) var rough = RoughSpots() {
        didSet { if rough != oldValue { defaults.set(try? JSONEncoder().encode(rough), forKey: Self.roughKey) } }
    }
    private static let roughKey = "roughSpots"

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let engine: SyncEngine
    /// The file was read but isn't one. Otherwise the phone may let it be read next time.
    @ObservationIgnored private var isDamaged = false
    /// Signed in, but held up by a file that can't be read.
    @ObservationIgnored private var waiting: String?
    /// The watchlist before the last import, and what that took off it.
    @ObservationIgnored private var lastImport: (watchlist: [Title], taken: Set<TitleID>)?
    /// What the file holds, so the same isn't written twice. Nil when that isn't known.
    @ObservationIgnored private var written: SavedFile?
    /// Partway through an edit, which is written once, whole, when it ends.
    @ObservationIgnored private var isEditing = false

    /// Lists and sync state are one file so they can never disagree after a crash.
    private nonisolated struct SavedFile: Codable, Equatable {
        var library: Library
        var sync: SyncEngine.State
    }

    init(file: URL = URL.applicationSupportDirectory.appending(path: "library.json"),
         backend: any SyncBackend = NoCloud(), clock: any SyncClock = SystemClock(), defaults: UserDefaults = .standard,
         onSaved: @escaping (SyncEngine.Saved) -> Void = { _ in }) {
        self.file = file
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.roughKey), let found = try? JSONDecoder().decode(RoughSpots.self, from: data) { rough = found }
        var saved = SavedFile(library: Library(), sync: SyncEngine.State())
        var problem: String?
        if FileManager.default.fileExists(atPath: file.path) {
            let data = try? Data(contentsOf: file)
            if let found = data.flatMap({ try? Self.read($0) }) {
                saved = found
                written = found
            } else {
                problem = "Your saved rankings couldn’t be read. They are still on this phone and won’t be changed."
                isDamaged = data != nil
            }
        }
        engine = SyncEngine(backend: backend, clock: clock, library: saved.library, state: saved.sync)
        library = engine.library
        loadError = problem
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
        rough = RoughSpots() // they were about the lists set aside
        if let uid = waiting { signIn(uid) }
        return true
    }

    /// The first version's file was the bare lists.
    private static func read(_ data: Data) throws -> SavedFile {
        struct Shape: Decodable { let library: Library? }
        let decoder = JSONDecoder()
        do {
            return try decoder.decode(SavedFile.self, from: data)
        } catch {
            // With lists in it, it's damaged. Only without is it the first version's.
            if try decoder.decode(Shape.self, from: data).library != nil { throw error }
        }
        var old = try decoder.decode(Library.self, from: data)
        var sync = SyncEngine.State()
        sync.removed = old.removed
        old.removed = Library.Removals()
        return SavedFile(library: old, sync: sync)
    }

    func ranked(_ kind: MediaKind) -> [Title] { library[keyPath: kind.ranked.titles] }
    func watchlist(_ kind: MediaKind) -> [Title] { library[keyPath: kind.watchlist.titles] }

    // MARK: Rough spots

    func rough(_ kind: MediaKind) -> Set<String> { rough[keyPath: kind.rough] }
    func isRough(_ id: TitleID, in kind: MediaKind) -> Bool { rough(kind).contains(id.description) }

    private func mark(_ ids: [TitleID], in kind: MediaKind, isRough: Bool) {
        guard loadError == nil else { return }
        let ids = Set(ids.map(\.description))
        if isRough { rough[keyPath: kind.rough].formUnion(ids) } else { rough[keyPath: kind.rough].subtract(ids) }
    }

    /// The marks are about one account's lists, so they go when another's replace those.
    private func keepingRough(_ change: () -> Void) {
        let owner = engine.state.owner
        change()
        if let owner, engine.state.owner != owner { rough = RoughSpots() }
    }

    // MARK: Edits

    /// Puts a title at a position, whether it is new or being re-ranked. `isRough` when the
    /// place is a guess among a few.
    func place(_ title: Title, at index: Int, in kind: MediaKind, isRough: Bool = false) {
        mark([title.id], in: kind, isRough: isRough)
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
        unmark([id], from: list)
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
        unmark(Array(gone), from: list)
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

    private func unmark(_ ids: [TitleID], from list: ListName) {
        if let kind = MediaKind.allCases.first(where: { $0.ranked == list }) { mark(ids, in: kind, isRough: false) }
    }

    func move(from source: IndexSet, to destination: Int, in kind: MediaKind) {
        mark(source.map { ranked(kind)[$0].id }, in: kind, isRough: false)
        edit { next in
            var list = next[keyPath: kind.ranked.titles]
            let moving = source.map { list[$0] }
            let target = destination - source.filter { $0 < destination }.count
            for index in source.sorted(by: >) { list.remove(at: index) }
            list.insert(contentsOf: moving, at: target)
            next[keyPath: kind.ranked.titles] = list
        }
    }

    /// Puts a title just above another, as an answer to “Does this look right?”. Kept out of
    /// the feed.
    func put(_ id: TitleID, above other: TitleID, in kind: MediaKind) {
        let list = ranked(kind)
        guard id != other, let title = list.first(where: { $0.id == id }), list.contains(where: { $0.id == other }) else { return }
        edit(quietly: true) { next in
            next[keyPath: kind.ranked.titles].removeAll { $0.id == id }
            let place = next[keyPath: kind.ranked.titles].firstIndex { $0.id == other } ?? 0
            next[keyPath: kind.ranked.titles].insert(title, at: place)
        }
    }

    /// Brings back what a backup had that is missing now, in the backup's order, as the
    /// website does. Nothing ranked since leaves, and watchlists stay as they are. Kept out
    /// of the feed. Returns how many titles came back, or nil if it couldn't be done.
    @discardableResult
    func restore(_ backup: Library) -> Int? {
        guard loadError == nil else { return nil }
        // Each list by itself: a movie and a show can have the same number.
        let back = [\Library.movies, \Library.tvShows].reduce(0) { count, list in
            count + Set(backup[keyPath: list].map(\.id)).subtracting(library[keyPath: list].map(\.id)).count
        }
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
        isEditing = true
        change(&next)
        isEditing = false
        // Only if something changed, or the next edit would be the quiet one.
        if quietly, next.stored() != engine.library { engine.quietly() }
        engine.update(next)
        // A removal recorded for a title that was already gone changes no list.
        store()
    }

    // MARK: Syncing

    func signIn(_ uid: String) {
        waiting = uid
        // The account has the lists, so a damaged file needn't keep them away.
        if isDamaged, startOver() { return }
        guard loadError == nil else { return }
        lastImport = nil
        keepingRough { engine.signIn(uid) }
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
        keepingRough { engine.putAway() }
    }

    /// After this account has been deleted. Nobody else's lists are touched.
    func forget(_ uid: String) {
        guard loadError == nil else { return }
        keepingRough { engine.forget(uid) }
    }

    /// After this account was deleted on another device. Its lists stay but belong to
    /// nobody, as if ranked while signed out, so the next account to sign in here adds them.
    func release(_ uid: String) {
        guard loadError == nil else { return }
        engine.disown(uid)
    }

    func flush() async { await engine.flush() }
    var isPending: Bool { engine.isPending }

    private func store() {
        guard loadError == nil, !isEditing else { return }
        if library != engine.library { library = engine.library }
        let next = SavedFile(library: engine.library, sync: engine.state)
        guard next != written || saveError != nil else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(next).write(to: file, options: .atomic)
            written = next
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
        guard parts.count == 6 else { return dateOf(label) }
        var calendar = Calendar.stored
        calendar.timeZone = .gmt
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4], second: parts[5]))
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
