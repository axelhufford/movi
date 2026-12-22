import Foundation
import MoviCore
import Testing
@testable import Movi

/// One account's profile, answering at once. Saves go when a test says so.
private final class FakeSync: SyncBackend, SyncClock {
    var profile: CloudProfile?
    var backups: [String] = []
    /// Says the profile again, as the listener does after a save.
    var echo: () -> Void = {}
    func watch(_ uid: String, onProfile: @escaping @MainActor (CloudProfile?) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        echo = { [weak self] in onProfile(self?.profile) }
        onProfile(profile)
        return {}
    }
    func transact(_ uid: String, decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome {
        let outcome = decide(profile)
        if outcome.writes { profile = CloudProfile(library: outcome.merged, rev: outcome.rev) }
        return outcome
    }
    func backup(_ uid: String, library: Library, label: String) async throws { backups.append(label) }
    func after(_ seconds: Double, _ action: @escaping @MainActor () -> Void) -> @MainActor () -> Void { {} }
}

@MainActor
struct LibraryStoreTests {
    let file = URL.temporaryDirectory.appending(path: UUID().uuidString + ".json")

    private func title(_ id: Int) -> Title { Title(id: .tmdb(id), title: "T\(id)") }

    @Test func rankingsSurviveARestart() {
        let store = LibraryStore(file: file)
        store.place(title(1), at: 0, in: .movies)
        store.place(title(2), at: 0, in: .movies)
        store.place(title(3), at: 0, in: .tv)
        let reopened = LibraryStore(file: file)
        #expect(reopened.ranked(.movies).map(\.id) == [2, 1])
        #expect(reopened.ranked(.tv).map(\.id) == [3])
    }

    /// Every save makes a new file in the old one's place.
    private func version() throws -> Int? {
        try FileManager.default.attributesOfItem(atPath: file.path)[.systemFileNumber] as? Int
    }

    @Test func onlyChangesAreWritten() async throws {
        var (store, cloud, _) = syncing([1, 2])
        store.addToWatchlist(title(9), in: .movies)
        await store.flush()
        for _ in 0..<20 { await Task.yield() } // the day's backup is noted
        let before = try version()
        // Opening, signing in and hearing again what was saved change nothing.
        store = LibraryStore(file: file, backend: cloud, clock: cloud)
        store.signIn("ann")
        cloud.echo()
        #expect(store.status == .synced)
        #expect(try version() == before)

        store.place(title(9), at: 1, in: .movies)
        #expect(try version() != before)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [1, 9, 2])
        #expect(try savedRemovals(\.watchlist) == ["9"])
        await store.flush()
        #expect(try savedRemovals(\.watchlist).isEmpty)
        // From another device.
        cloud.profile?.library.movies.append(title(3))
        cloud.profile?.rev += 1
        cloud.echo()
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [1, 9, 2, 3])
    }

    @Test func aFailedSaveIsTriedAgain() throws {
        let folder = file.deletingPathExtension(), file = folder.appending(path: "library.json")
        let store = LibraryStore(file: file)
        store.place(title(1), at: 0, in: .movies)
        func allow(_ writing: Bool) throws { try FileManager.default.setAttributes([.posixPermissions: writing ? 0o700 : 0o500], ofItemAtPath: folder.path) }
        try allow(false)
        store.place(title(2), at: 0, in: .movies)
        #expect(store.saveError != nil)
        #expect(store.ranked(.movies).map(\.id) == [2, 1])
        try allow(true)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [1])
        store.move(from: [0], to: 0, in: .movies) // changes nothing itself
        #expect(store.saveError == nil)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [2, 1])
        // Back to what the file holds: there's nothing left unsaved, once it can be written.
        try allow(false)
        store.setPrivate(true)
        store.setPrivate(false)
        #expect(store.saveError != nil)
        try allow(true)
        store.setPrivate(false)
        #expect(store.saveError == nil)
    }

    private func savedRemovals(_ list: KeyPath<Library.Removals, [TitleID]> = \.movies) throws -> [String] {
        struct File: Decodable { struct Sync: Decodable { let removed: Library.Removals }; let sync: Sync }
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: file)).sync.removed[keyPath: list].map(\.description)
    }

    @Test func theFirstVersionsFileStillOpens() throws {
        try Data(#"{"movies":[{"id":5,"title":"A","year":"1999","genre":"Drama"}],"tvShows":[],"watchlist":[],"tvWatchlist":[],"isPrivate":false,"removed":{"movies":[7],"tvShows":[],"watchlist":[],"tvWatchlist":[]}}"#.utf8).write(to: file)
        let store = LibraryStore(file: file)
        #expect(store.loadError == nil)
        #expect(store.ranked(.movies).map(\.id) == [5])
        store.place(title(6), at: 0, in: .movies)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [6, 5])
        #expect(try savedRemovals() == ["7"])
    }

    @Test func restoringABackupBringsTitlesBackAndKeepsNewOnes() throws {
        let store = LibraryStore(file: file)
        for id in [1, 2, 3] { store.place(title(id), at: 0, in: .movies) }
        var backup = Library()
        backup.movies = [title(1), title(9), title(2)]
        backup.tvShows = [title(4)]
        store.remove(1, from: .movies)
        #expect(store.restore(backup) == 3)
        let movies = store.ranked(.movies).map(\.id)
        #expect(Set(movies) == [1, 2, 3, 9])
        // The copy's order, with what was ranked since kept.
        #expect(movies.firstIndex(of: 1)! < movies.firstIndex(of: 9)! && movies.firstIndex(of: 9)! < movies.firstIndex(of: 2)!)
        #expect(store.ranked(.tv).map(\.id) == [4])
        #expect(store.restore(backup) == 0)
        #expect(LibraryStore(file: file).ranked(.movies).count == 4)
    }

    @Test func aRestoredShowIsCountedWhateverMovieHasItsNumber() {
        let store = LibraryStore(file: file)
        store.place(title(1), at: 0, in: .movies)
        var backup = Library()
        backup.movies = [title(1), title(2)]
        backup.tvShows = [title(1), title(2)]
        #expect(store.restore(backup) == 3)
        #expect(store.ranked(.tv).map(\.id) == [1, 2])
    }

    /// Signed in, with these ranked in the account and every announcement noted.
    private func syncing(_ ids: [Int]) -> (store: LibraryStore, cloud: FakeSync, news: () -> [SyncEdits]) {
        final class News { var edits: [SyncEdits] = [] }
        let cloud = FakeSync(), news = News()
        var library = Library()
        library.movies = ids.map(title)
        cloud.profile = CloudProfile(library: library, rev: 1)
        let store = LibraryStore(file: file, backend: cloud, clock: cloud) { news.edits.append($0.edits) }
        store.signIn("ann")
        return (store, cloud, { news.edits })
    }

    @Test func restoringABackupIsNotNews() async {
        let (store, cloud, news) = syncing(Array(1...12))
        var backup = Library()
        backup.movies = [title(20)] + (1...12).reversed().map(title)
        #expect(store.restore(backup) == 1)
        await store.flush()
        #expect(cloud.profile?.library.movies.map(\.id).first == 20)
        #expect(news().isEmpty)
        // Restoring what's there already changes nothing, and leaves the next ranking news.
        #expect(store.restore(backup) == 0)
        store.place(title(30), at: 0, in: .movies)
        await store.flush()
        #expect(news().map(\.addedMovies) == [[30]])
    }

    @Test func undoingAnImportTakesBackOnlyThatAndQuietly() async {
        let (store, cloud, news) = syncing(Array(1...12))
        for id in [40, 41, 42, 43] { store.addToWatchlist(title(id), in: .movies) }
        let added = store.importMovies([41, 43, 50, 51, 52, 2].map { ImportMatch(title: title($0), lbRating: 5) })
        #expect(Set(added.map(\.id)) == [41, 43, 50, 51, 52])
        #expect(store.watchlist(.movies).map(\.id) == [40, 42])
        await store.flush()
        #expect(cloud.profile?.library.watchlist.map(\.id) == [40, 42])
        let told = news().count

        store.addToWatchlist(title(44), in: .movies)
        store.remove(added.map(\.id), from: .movies)
        #expect(store.ranked(.movies).map(\.id) == (1...12).map(TitleID.tmdb))
        #expect(store.watchlist(.movies).map(\.id) == [40, 41, 42, 43, 44])
        await store.flush()
        #expect(news().count == told)
        #expect(cloud.profile?.library.movies.map(\.id) == (1...12).map(TitleID.tmdb))
        #expect(cloud.profile?.library.watchlist.map(\.id) == [40, 41, 42, 43, 44])
        // As a big removal, it is preceded by a copy of its own.
        #expect(cloud.backups.contains { $0.count > 10 })
        // Nothing more to put back.
        store.remove([40], from: .watchlist)
        store.remove([1], from: .movies)
        #expect(store.watchlist(.movies).map(\.id) == [41, 42, 43, 44])
    }

    @Test func listsOfAnAccountDeletedElsewhereGoToTheNextOne() async {
        let (store, cloud, _) = syncing([1, 2])
        store.release("bob")
        #expect(store.status == .synced)
        store.release("ann")
        #expect(store.status == .signedOut)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [1, 2])
        cloud.profile = nil
        store.signIn("new")
        #expect(store.ranked(.movies).map(\.id) == [1, 2])
        await store.flush()
        #expect(cloud.profile?.library.movies.map(\.id) == [1, 2])
    }

    @Test func importingFromLetterboxdOnlyAdds() throws {
        let store = LibraryStore(file: file)
        for id in [3, 2, 1] { store.place(title(id), at: 0, in: .movies) }
        let added = store.importMovies([
            ImportMatch(title: title(9), lbRating: 5), ImportMatch(title: title(2), lbRating: 0.5), ImportMatch(title: title(8), lbRating: 0.5),
        ])
        #expect(added.map(\.id) == [9, 8])
        let movies = store.ranked(.movies).map(\.id)
        #expect(movies.filter { $0 != 9 && $0 != 8 } == [1, 2, 3])
        #expect(movies.first == 1 && movies.count == 5)
        for title in added { store.remove(title.id, from: .movies) }
        #expect(store.ranked(.movies).map(\.id) == [1, 2, 3])
    }

    @Test func rankingTakesATitleOffTheWatchlist() throws {
        try Data(#"{"library":{"movies":[],"watchlist":[{"id":5,"title":"A"},{"id":6,"title":"B"}]},"sync":{}}"#.utf8).write(to: file)
        let store = LibraryStore(file: file)
        store.place(title(5), at: 0, in: .movies)
        #expect(store.library.watchlist.map(\.id) == [6])
    }

    @Test func theWatchlistKeepsTitlesUntilRankedOrRemoved() throws {
        let store = LibraryStore(file: file)
        store.place(title(1), at: 0, in: .movies)
        #expect(store.addToWatchlist(title(5), in: .movies))
        #expect(store.addToWatchlist(title(6), in: .movies))
        #expect(store.addToWatchlist(title(6), in: .tv)) // a show with the same number
        // Already there, or already ranked.
        #expect(!store.addToWatchlist(title(5), in: .movies))
        #expect(!store.addToWatchlist(title(1), in: .movies))
        #expect(store.watchlist(.movies).map(\.id) == [5, 6])

        store.remove(5, from: .watchlist)
        store.remove(1, from: .watchlist) // isn't on it
        let reopened = LibraryStore(file: file)
        #expect(reopened.watchlist(.movies).map(\.id) == [6])
        #expect(reopened.watchlist(.tv).map(\.id) == [6])
        #expect(reopened.ranked(.movies).map(\.id) == [1])
        #expect(try savedRemovals(\.watchlist) == ["5"])

        // Ranking takes it off its own watchlist only.
        reopened.place(title(6), at: 0, in: .movies)
        #expect(reopened.watchlist(.movies).isEmpty)
        #expect(reopened.watchlist(.tv).map(\.id) == [6])

        // Taken off and put back: it stays.
        reopened.addToWatchlist(title(5), in: .movies)
        #expect(LibraryStore(file: file).watchlist(.movies).map(\.id) == [5])
    }

    @Test func rankingFromTheWatchlistIsUndoneByCancelling() {
        let store = LibraryStore(file: file), ranker = Ranker(store: store)
        store.place(title(1), at: 0, in: .movies)
        store.addToWatchlist(title(5), in: .movies)
        ranker.start(title(5))
        #expect(ranker.matchup?.session.newTitle.id == 5)
        ranker.matchup = nil
        #expect(store.watchlist(.movies).map(\.id) == [5])
        ranker.start(title(5))
        ranker.finish(title(5), at: 1, in: .movies)
        #expect(store.watchlist(.movies).isEmpty)
        #expect(store.ranked(.movies).map(\.id) == [1, 5])
    }

    @Test func aMatchupCanBecomeAWatchlistEntry() {
        let store = LibraryStore(file: file), ranker = Ranker(store: store)
        store.place(title(1), at: 0, in: .tv)
        ranker.kind = .tv
        ranker.start(title(7))
        ranker.watchLater(title(7), in: .tv)
        #expect(ranker.matchup == nil)
        #expect(store.watchlist(.tv).map(\.id) == [7])
        #expect(store.ranked(.tv).map(\.id) == [1])
        ranker.toggleWatchlist(title(7))
        #expect(store.watchlist(.tv).isEmpty)
    }

    @Test func onlyRemovingRecordsARemoval() throws {
        let store = LibraryStore(file: file)
        for id in 1...3 { store.place(title(id), at: 0, in: .movies) }
        store.place(title(1), at: 0, in: .movies) // re-rank
        store.move(from: [0], to: 3, in: .movies)
        #expect(try savedRemovals().isEmpty)
        #expect(store.ranked(.movies).map(\.id) == [3, 2, 1])
        store.remove(2, from: .movies)
        #expect(try savedRemovals() == ["2"])
    }

    @Test func forgettingAnAccountSurvivesARestartAndSparesOthers() throws {
        try Data(#"{"library":{"movies":[{"id":5,"title":"A"}],"watchlist":[{"id":6,"title":"B"}]},"sync":{"owner":"ann","put":{"bob":{"library":{"movies":[{"id":7,"title":"C"}]},"removed":{}}}}}"#.utf8).write(to: file)
        let store = LibraryStore(file: file)
        store.forget("cat")
        #expect(store.ranked(.movies).map(\.id) == [5])
        store.forget("ann")
        #expect(store.library == Library())
        let reopened = LibraryStore(file: file)
        #expect(reopened.library == Library())
        struct File: Decodable { let sync: SyncEngine.State }
        let saved = try JSONDecoder().decode(File.self, from: Data(contentsOf: file)).sync
        #expect(saved.owner == nil && saved.base == nil)
        #expect(saved.put["bob"]?.library.movies.map(\.id) == [7])
    }

    @Test func aSavedCopyHoldsEveryTitleInOrder() throws {
        var library = Library()
        library.movies = [title(2), title(1), Title(id: "custom_9", title: "Mine \"quoted\"")]
        library.tvWatchlist = [title(4)]
        let copy = try JSONSerialization.jsonObject(with: RankingsCopy(library).data) as? [String: Any]
        let movies = copy?["movies"] as? [[String: Any]]
        #expect(movies?.compactMap { $0["title"] as? String } == ["T2", "T1", "Mine \"quoted\""])
        #expect((copy?["tvWatchlist"] as? [Any])?.count == 1)
        #expect((copy?["tvShows"] as? [Any])?.isEmpty == true)
    }

    /// Not a file at all, a title without an id, and sync state that isn't.
    @Test(arguments: ["not json", #"{"library":{"movies":[{"title":"A"}]},"sync":{}}"#, #"{"library":{"movies":[{"id":5,"title":"A"}]},"sync":{"base":7}}"#,
                      #"{"library":{"movies":[{"id":5,"title":"A"}]}}"#])
    func aDamagedFileIsNeverOverwritten(_ text: String) throws {
        let damaged = Data(text.utf8)
        try damaged.write(to: file)
        let store = LibraryStore(file: file)
        #expect(store.loadError != nil)
        store.place(title(1), at: 0, in: .movies)
        #expect(try Data(contentsOf: file) == damaged)
        #expect(store.restore(Library()) == nil)
    }

    /// Copies of a saved file that couldn't be read, kept beside it.
    private func setAside() throws -> [Data] {
        let name = file.deletingPathExtension().lastPathComponent + "-unreadable"
        return try FileManager.default.contentsOfDirectory(at: file.deletingLastPathComponent(), includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.hasPrefix(name) }.map { try Data(contentsOf: $0) }
    }

    @Test func startingOverKeepsTheDamagedFile() throws {
        let damaged = Data("not json".utf8)
        try damaged.write(to: file)
        let store = LibraryStore(file: file)
        #expect(store.startOver())
        #expect(store.loadError == nil)
        #expect(try setAside() == [damaged])
        store.place(title(1), at: 0, in: .movies)
        #expect(LibraryStore(file: file).ranked(.movies).map(\.id) == [1])
    }

    @Test func signingInGetsPastADamagedFile() throws {
        let damaged = Data("not json".utf8)
        try damaged.write(to: file)
        let (store, _, _) = syncing([1, 2])
        #expect(store.loadError == nil && store.status == .synced)
        #expect(store.ranked(.movies).map(\.id) == [1, 2])
        #expect(try setAside() == [damaged])
    }

    @Test func backupsShowWhenTheyWereMade() throws {
        let saved = Date(timeIntervalSince1970: 1_796_100_000)
        #expect(Backup(label: "2026-12-01", library: Library(), savedAt: saved).date == saved)
        var calendar = Calendar(identifier: .gregorian)
        // Without a time of its own, the day in the label, here.
        let day = try #require(Backup(label: "2026-12-01", library: Library()).date)
        #expect(calendar.dateComponents([.year, .month, .day], from: day) == DateComponents(year: 2026, month: 12, day: 1))
        // A label with a time is in UTC.
        let before = Backup(label: "2026-12-01T03-04-05", library: Library())
        calendar.timeZone = .gmt
        #expect(try calendar.dateComponents([.day, .hour, .minute], from: #require(before.date)) == DateComponents(day: 1, hour: 3, minute: 4))
        #expect(before.isBeforeRemoval)
    }

    @Test func movingMatchesTheSystemList() {
        for from in 0..<5 {
            for to in 0...5 {
                let store = LibraryStore(file: URL.temporaryDirectory.appending(path: UUID().uuidString))
                for id in (0..<5).reversed() { store.place(title(id), at: 0, in: .movies) }
                var expected = Array(0..<5)
                let item = expected.remove(at: from)
                expected.insert(item, at: to > from ? to - 1 : to)
                store.move(from: [from], to: to, in: .movies)
                #expect(store.ranked(.movies).map(\.id) == expected.map(TitleID.tmdb))
            }
        }
    }

    /// The same answers as comparing the text itself, which is too slow to do on typing.
    @Test(arguments: ["th", "godfather", "amelie", "AMÉLIE", "spider-man", "wall·e", "2001", "l'av", "zzzz", "é", "a ", "the "])
    func fastSearchFindsTheSame(_ query: String) {
        let text = query.trimmingCharacters(in: .whitespaces), options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        var starts: [Title] = [], contains: [Title] = []
        if text.count >= 2 {
            for title in Catalog.movies {
                guard let range = title.title.range(of: text, options: options) else { continue }
                if range.lowerBound == title.title.startIndex { starts.append(title) } else { contains.append(title) }
            }
        }
        #expect(Catalog.search(query, in: .movies).map(\.id) == (starts + contains).prefix(30).map(\.id))
    }

    @Test func theBundledCatalogLoads() {
        #expect(Catalog.movies.count > 5000)
        #expect(Catalog.tv.count > 2000)
        #expect(Catalog.search("finding nemo", in: .movies).first?.id == 12)
    }
}
