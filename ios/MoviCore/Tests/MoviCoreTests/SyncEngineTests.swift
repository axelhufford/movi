import Foundation
import Testing
@testable import MoviCore

// MARK: A pretend cloud and pretend phones

struct Offline: Error {}

struct Random {
    var state: UInt64
    mutating func next() -> Double {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return Double((z ^ (z >> 31)) >> 11) / Double(1 << 53)
    }
    mutating func int(_ n: Int) -> Int { Int(next() * Double(n)) }
}

@MainActor final class World: SyncClock {
    var now = 0.0, order = 0
    var queue: [(at: Double, order: Int, action: @MainActor () -> Void)] = []
    var random: Random?
    var docs: [String: CloudProfile] = [:]
    var backups: [(label: String, library: Library)] = []
    var writes = 0
    var watchers: [Watcher] = []

    final class Watcher {
        let uid: String, device: Device, onProfile: @MainActor (CloudProfile?) -> Void
        var isOn = true, missed = false, at = 0.0
        init(uid: String, device: Device, onProfile: @escaping @MainActor (CloudProfile?) -> Void) {
            self.uid = uid; self.device = device; self.onProfile = onProfile
        }
    }

    init(seed: UInt64? = nil) { random = seed.map(Random.init) }
    func roll() -> Double { random?.next() ?? 0.99 }

    func after(_ seconds: Double, _ action: @escaping @MainActor () -> Void) -> @MainActor () -> Void {
        order += 1
        let mine = order
        queue.append((now + seconds, mine, action))
        return { [weak self] in self?.queue.removeAll { $0.order == mine } }
    }

    func wait(_ seconds: Double) async { await withCheckedContinuation { c in _ = after(seconds) { c.resume() } } }

    func settle() async { for _ in 0..<25 { await Task.yield() } }

    func run(_ seconds: Double) async {
        let until = now + seconds
        while true {
            await settle()
            guard let i = queue.indices.filter({ queue[$0].at <= until }).min(by: { (queue[$0].at, queue[$0].order) < (queue[$1].at, queue[$1].order) }) else { break }
            let next = queue.remove(at: i)
            now = max(now, next.at)
            next.action()
        }
        now = until
        await settle()
    }

    func put(_ uid: String, _ profile: CloudProfile) {
        docs[uid] = profile
        writes += 1
        watchers.filter { $0.uid == uid }.forEach(deliver)
    }

    func remove(_ uid: String) {
        docs[uid] = nil
        watchers.filter { $0.uid == uid }.forEach(deliver)
    }

    // Each listener sees versions in order, some of them late.
    func deliver(_ w: Watcher) {
        let version = docs[w.uid]
        w.at = max(w.at, now + roll() * 0.9)
        _ = after(w.at - now) { if w.isOn && w.device.online { w.onProfile(version) } else { w.missed = true } }
    }
}

@MainActor final class Device: SyncBackend {
    let world: World, faults: Double
    var uid: String?
    var online = true, refuse = 0, slow = 0.0, refuseBackups = false
    var storedLibrary = Library(), storedState = SyncEngine.State()
    var engine: SyncEngine!
    var watcher: World.Watcher?
    var saves: [SyncEngine.Saved] = [], statuses: [SyncStatus] = []
    var movies: [TitleID] { engine.library.movies.map(\.id) }

    init(_ world: World, _ uid: String?, faults: Double = 0) { self.world = world; self.uid = uid; self.faults = faults }

    func boot() {
        engine = SyncEngine(backend: self, clock: world, library: storedLibrary, state: storedState)
        engine.onChange = { [unowned self] in storedLibrary = engine.library; storedState = engine.state }
        engine.onSaved = { [unowned self] in saves.append($0) }
        engine.onStatus = { [unowned self] in statuses.append($0) }
        if let uid { engine.signIn(uid) }
    }
    func close() { engine.signOut() }

    func setOnline(_ on: Bool) {
        online = on
        guard on else { return }
        if let watcher, watcher.isOn, watcher.missed { watcher.missed = false; world.deliver(watcher) }
        Task { await engine.flush() }
    }

    func edit(_ list: ListName = .movies, _ change: (inout [Title]) -> Void) {
        var next = engine.library
        change(&next[keyPath: list.titles])
        engine.update(next)
    }
    func add(_ id: Int, at index: Int = 0) { edit { $0.insert(T(id), at: min(index, $0.count)) } }
    func remove(_ id: TitleID) { engine.recordRemoved([id], from: .movies); edit { $0.removeAll { $0.id == id } } }
    func move(_ id: TitleID, to index: Int) {
        edit { list in
            guard let from = list.firstIndex(where: { $0.id == id }) else { return }
            let title = list.remove(at: from)
            list.insert(title, at: min(index, list.count))
        }
    }

    func watch(_ uid: String, onProfile: @escaping @MainActor (CloudProfile?) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        let w = World.Watcher(uid: uid, device: self, onProfile: onProfile)
        world.watchers.append(w)
        watcher = w
        if online { world.deliver(w) } else { w.missed = true }
        return { [world] in w.isOn = false; world.watchers.removeAll { $0 === w } }
    }

    func transact(_ uid: String, decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome {
        await world.wait(world.roll() * 0.4)
        if !online || world.roll() < faults { throw Offline() }
        if refuse > 0 { refuse -= 1; throw Offline() }
        let outcome = decide(world.docs[uid])
        if outcome.writes { world.put(uid, CloudProfile(library: outcome.merged, rev: outcome.rev)) }
        if slow > 0 { await world.wait(slow) }
        await world.wait(world.roll() * 0.4)
        if world.roll() < faults { throw Offline() } // saved, but the answer was lost
        return outcome
    }

    func backup(_ uid: String, library: Library, label: String) async throws {
        if refuseBackups || world.roll() < faults { throw Offline() }
        world.backups.append((label, library))
    }
}

func T(_ id: Int) -> Title { Title(id: .tmdb(id), title: "T\(id)", year: "2000", genre: "Drama") }
func list(_ ids: [Int]) -> Library { var l = Library(); l.movies = ids.map(T); return l }
func cloud(_ ids: [Int], rev: Int = 0) -> CloudProfile { CloudProfile(library: list(ids), rev: rev) }

// MARK: Scenarios

@MainActor struct SyncEngineTests {
    private func cloudMovies(_ w: World, _ uid: String = "u") -> [TitleID] { w.docs[uid]?.library.movies.map(\.id) ?? [] }

    @Test func reorderThereRankHereOffline() async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3, 4])
        let web = Device(w, "u"), phone = Device(w, "u")
        web.boot(); phone.boot()
        await w.run(5)
        phone.setOnline(false)
        phone.add(9, at: 2)
        web.move(4, to: 0)
        await w.run(60)
        phone.setOnline(true)
        await w.run(120)
        #expect(web.movies == [4, 1, 2, 9, 3])
        #expect(phone.movies == web.movies)
        #expect(cloudMovies(w) == web.movies)
    }

    @Test func removalsReachTheOtherDeviceAndStick() async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3])
        let a = Device(w, "u"), b = Device(w, "u")
        a.boot(); b.boot()
        await w.run(5)
        a.remove(2)
        await w.run(20)
        #expect(b.movies == [1, 3])
        b.add(7)
        await w.run(20)
        #expect(a.movies == [7, 1, 3])
    }

    @Test func aBadCloudSaveIsPutBackWithoutNews() async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        w.put("u", cloud([]))
        await w.run(20)
        #expect(cloudMovies(w) == [1, 2, 3])
        #expect(a.saves.isEmpty)
    }

    @Test(arguments: [true, false]) func aWipedPhoneNeverSavesItsEmptyLists(keepState: Bool) async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        a.close()
        a.storedLibrary = Library()
        if !keepState { a.storedState = SyncEngine.State() }
        a.boot()
        await w.run(20)
        #expect(cloudMovies(w) == [1, 2, 3])
        #expect(a.movies == [1, 2, 3])
    }

    @Test func clearAllKeepsWhatAnotherDeviceJustRanked() async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3, 4, 5, 6])
        let a = Device(w, "u"), b = Device(w, "u")
        a.boot(); b.boot()
        await w.run(5)
        b.setOnline(false)
        b.add(50)
        a.engine.recordRemoved(a.movies, from: .movies)
        a.edit { $0 = [] }
        await w.run(20)
        b.setOnline(true)
        await w.run(120)
        #expect(cloudMovies(w) == [50])
        #expect(a.movies == [50])
    }

    @Test func aNewAccountUploadsWhatWasRankedBefore() async {
        let w = World()
        let a = Device(w, "u")
        a.storedLibrary = list([1, 2])
        a.storedLibrary.isPrivate = true
        a.boot()
        await w.run(20)
        #expect(cloudMovies(w) == [1, 2])
        #expect(w.docs["u"]?.library.isPrivate == true)
        #expect(a.saves.first?.created == true)
    }

    @Test func rankedBeforeSigningInToAnExistingAccount() async {
        let w = World()
        w.docs["u"] = cloud([1, 2])
        let a = Device(w, "u")
        a.storedLibrary = list([8, 1])
        a.boot()
        await w.run(20)
        #expect(cloudMovies(w) == [8, 1, 2])
    }

    @Test func removingBeforeEverSigningInLeavesTheAccountAlone() async {
        let w = World()
        w.docs["u"] = cloud([1, 2])
        let a = Device(w, nil)
        a.storedLibrary = list([1, 8])
        a.boot()
        a.remove(1)
        a.engine.signIn("u")
        await w.run(20)
        #expect(Set(cloudMovies(w)) == [1, 2, 8])
    }

    @Test func twoAccountsOnOnePhoneDontMix() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2])
        w.docs["bob"] = cloud([7])
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.setOnline(false)
        d.add(3) // unsaved
        d.close()
        d.setOnline(true)
        d.engine.signIn("bob")
        await w.run(20)
        #expect(d.movies == [7])
        #expect(cloudMovies(w, "bob") == [7])
        d.close()
        d.engine.signIn("ann")
        await w.run(20)
        #expect(d.movies == [3, 1, 2])
        #expect(cloudMovies(w, "ann") == [3, 1, 2])
    }

    @Test func signingOutEmptiesThePhoneAndSigningBackInBringsItAllBack() async {
        let w = World()
        w.docs["ann"] = CloudProfile(library: { var l = list([1, 2]); l.watchlist = [T(5)]; return l }(), rev: 0)
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.setOnline(false)
        d.add(3) // not saved yet
        d.engine.putAway()
        #expect(d.movies == [])
        #expect(d.engine.library.watchlist.isEmpty)
        d.uid = nil
        d.boot() // a restart while signed out keeps it that way
        #expect(d.movies == [])
        d.setOnline(true)
        d.engine.signIn("ann")
        await w.run(20)
        #expect(d.movies == [3, 1, 2])
        #expect(d.engine.library.watchlist.map(\.id) == [.tmdb(5)])
        #expect(cloudMovies(w, "ann") == [3, 1, 2])
    }

    @Test func aRemovalNotYetSavedAtSignOutStillSticks() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2, 3])
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.setOnline(false)
        d.remove(.tmdb(2))
        d.engine.putAway()
        d.setOnline(true)
        d.engine.signIn("ann")
        await w.run(20)
        #expect(cloudMovies(w, "ann") == [1, 3])
        #expect(d.movies == [1, 3])
    }

    @Test func rankedWhileSignedOutThenBackIn() async {
        let w = World()
        w.docs["ann"] = CloudProfile(library: { var l = list([1, 2]); l.watchlist = [T(8), T(9)]; return l }(), rev: 0)
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.engine.putAway()
        d.add(8)       // the watchlist's title, ranked while signed out
        d.add(1, at: 1) // and one the account already has
        d.engine.signIn("ann")
        await w.run(20)
        #expect(Set(cloudMovies(w, "ann")) == [.tmdb(1), .tmdb(2), .tmdb(8)])
        #expect(cloudMovies(w, "ann").count == 3)
        #expect(w.docs["ann"]?.library.watchlist.map(\.id) == [.tmdb(9)])
        #expect(d.movies == cloudMovies(w, "ann"))
    }

    @Test func afterSigningOutTheNextAccountSeesNoneOfTheFirst() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2])
        w.docs["bob"] = cloud([7])
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.engine.putAway()
        d.engine.signIn("bob")
        await w.run(20)
        #expect(d.movies == [7])
        #expect(cloudMovies(w, "bob") == [7])
        d.engine.putAway()
        d.engine.signIn("ann")
        await w.run(20)
        #expect(d.movies == [1, 2])
        #expect(cloudMovies(w, "ann") == [1, 2])
    }

    @Test func puttingAwayListsThatBelongToNobodyLeavesThemBe() {
        let w = World()
        let d = Device(w, nil)
        d.storedLibrary = list([4])
        d.boot()
        d.engine.putAway()
        #expect(d.movies == [4])
    }

    @Test func aDeletedAccountsListsGoAndOnlyThose() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2])
        w.docs["bob"] = cloud([7])
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.close()
        d.engine.signIn("bob")
        await w.run(20)
        // Ann's are put away; forgetting them leaves Bob's alone.
        #expect(d.storedState.put["ann"] != nil)
        #expect(!d.engine.forget("ann"))
        #expect(d.storedState.put["ann"] == nil)
        #expect(!d.engine.forget("someone else"))
        #expect(d.movies == [7])
        // Bob's own, while signed in.
        let writes = w.writes
        #expect(d.engine.forget("bob"))
        #expect(d.storedLibrary == Library())
        #expect(d.storedState == SyncEngine.State())
        await w.run(60)
        #expect(w.writes == writes) // and nothing was saved over the cloud
        #expect(cloudMovies(w, "bob") == [7])
        // Nothing returns after a restart, and the next account starts clean.
        d.uid = nil
        d.boot()
        #expect(d.movies.isEmpty)
        d.add(5)
        d.engine.signIn("cat")
        await w.run(20)
        #expect(cloudMovies(w, "cat") == [5])
    }

    @Test func listsOfAnAccountDeletedElsewhereJoinTheNextOne() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2], rev: 3)
        w.docs["bob"] = cloud([7, 1], rev: 1)
        w.docs["bob"]?.library.removed.movies = [2]
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        d.remove(1)
        d.add(3)
        d.close()
        #expect(!d.engine.disown("bob"))
        #expect(d.engine.disown("ann"))
        #expect(d.movies == [3, 2])
        #expect(d.storedState == SyncEngine.State())
        // Still there after a restart, and nothing was taken off Bob's own list.
        d.uid = nil
        d.boot()
        #expect(d.movies == [3, 2])
        d.engine.signIn("bob")
        await w.run(20)
        #expect(Set(d.movies) == [1, 2, 3, 7] && d.movies.count == 4)
        #expect(cloudMovies(w, "bob") == d.movies)
    }

    @Test func aRestoreIsQuietAndOneThatChangesNothingDoesntSilenceTheNext() async {
        let w = World()
        w.docs["u"] = cloud([1, 2])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        a.engine.quietly()
        a.add(7)
        await w.run(20)
        #expect(cloudMovies(w) == [7, 1, 2])
        #expect(a.saves.isEmpty)
        a.engine.quietly()
        a.engine.update(a.engine.library)
        a.add(9)
        await w.run(20)
        #expect(a.saves.map(\.edits.addedMovies) == [[9]])
    }

    @Test(arguments: [0, 3]) func anImportUndoneBeforeItsSavedIsntNews(refusals: Int) async {
        let w = World(), before = Array(1...12), more = Array(101...120)
        w.docs["ann"] = cloud(before, rev: 1)
        let a = Device(w, "ann")
        a.boot()
        await w.run(5)
        a.refuse = refusals
        for id in more { a.add(id) }
        if refusals > 0 { await w.run(2.5) } // the first save has failed by now
        var back = a.engine.library
        back.movies.removeAll { title in more.contains { .tmdb($0) == title.id } }
        a.engine.recordRemoved(more.map { .tmdb($0) }, from: .movies)
        a.engine.quietly()
        a.engine.update(back)
        await w.run(120)
        #expect(cloudMovies(w, "ann") == before.map { .tmdb($0) })
        #expect(a.saves.allSatisfy { $0.edits.addedMovies.isEmpty && !$0.edits.topMoviesChanged })
    }

    @Test func listsThatBelongToNobodyAreNeverForgotten() async {
        let w = World(), d = Device(w, nil)
        d.boot()
        d.add(1)
        #expect(!d.engine.forget("ann"))
        #expect(d.movies == [1])
    }

    @Test func aSecondDeviceCantBringADeletedAccountBackAndKeepsItsCopy() async {
        let w = World()
        w.docs["ann"] = cloud([1, 2], rev: 3)
        let d = Device(w, "ann")
        d.boot()
        await w.run(5)
        // Gone, and the rules refuse to make it again.
        d.refuse = .max
        w.remove("ann")
        await w.run(120)
        d.add(3)
        await w.run(120)
        #expect(w.docs["ann"] == nil)
        #expect(d.movies == [3, 1, 2])
        #expect(d.statuses.contains(.waiting))
    }

    @Test func savesOnlyWhenThereIsSomethingToSave() async {
        let w = World()
        w.docs["u"] = cloud([1, 2])
        let a = Device(w, "u"), b = Device(w, "u")
        a.boot(); b.boot()
        await w.run(60)
        #expect(w.writes == 0)
        a.add(3)
        await w.run(600)
        #expect(w.writes == 1)
    }

    @Test func backupsComeBeforeChangesAndRefusalsAreHarmless() async {
        for refuse in [false, true] {
            let w = World()
            w.docs["u"] = cloud([1, 2])
            let a = Device(w, "u")
            a.refuseBackups = refuse
            a.boot()
            a.add(3)
            await w.run(60)
            #expect(cloudMovies(w) == [3, 1, 2])
            #expect(w.backups.map { $0.library.movies.map(\.id) } == (refuse ? [] : [[1, 2]]))
        }
    }

    @Test func clearAllGetsItsOwnBackup() async {
        let w = World()
        w.docs["u"] = cloud([1, 2, 3, 4, 5])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        a.add(9)
        a.engine.recordRemoved(a.movies, from: .movies)
        a.edit { $0 = [] }
        await w.run(20)
        #expect(cloudMovies(w).isEmpty)
        #expect(w.backups.last?.library.movies.map(\.id) == [9, 1, 2, 3, 4, 5])
        #expect(w.backups.last?.label.count == 19)
    }

    @Test func editsDuringASlowSaveAreSavedAfterwards() async {
        let w = World()
        w.docs["u"] = cloud([1])
        let a = Device(w, "u")
        a.slow = 10
        a.boot()
        await w.run(5)
        a.add(2)
        await w.run(3)
        a.add(3)
        a.remove(1)
        await w.run(90)
        #expect(a.movies == [3, 2])
        #expect(cloudMovies(w) == [3, 2])
    }

    @Test(arguments: [1, 4]) func losingARaceIsQuietButBeingOfflineWarns(refusals: Int) async {
        let w = World()
        w.docs["u"] = cloud([1])
        let a = Device(w, "u")
        a.refuse = refusals
        a.boot()
        await w.run(5)
        a.add(2)
        await w.run(60)
        #expect(cloudMovies(w) == [2, 1])
        #expect(a.statuses.contains(.waiting) == (refusals > 1))
        #expect(a.statuses.last == .synced)
        #expect(a.saves.map(\.edits.addedMovies) == [[2]])
    }

    @Test func startingOfflineSaysItIsWaitingThenCatchesUp() async {
        let w = World()
        w.docs["u"] = cloud([1])
        let a = Device(w, "u")
        a.online = false
        a.boot()
        a.add(2)
        await w.run(8)
        #expect(a.engine.status == .loading)
        await w.run(5)
        #expect(a.engine.status == .waiting)
        a.setOnline(true)
        await w.run(20)
        #expect(a.engine.status == .synced)
        #expect(a.movies == [2, 1])
        #expect(cloudMovies(w) == [2, 1])
    }

    @Test func onlyWhatTheUserDidHereIsAnnounced() async {
        let w = World()
        w.docs["u"] = cloud([1, 2])
        let a = Device(w, "u"), b = Device(w, "u")
        a.boot(); b.boot()
        await w.run(5)
        a.add(3)
        await w.run(20)
        w.put("u", cloud([1]))
        await w.run(20)
        b.move(3, to: 2)
        await w.run(20)
        #expect(a.saves.map(\.edits.addedMovies) == [[3]])
        #expect(b.saves.isEmpty)
    }

    // Leaving the app during a save has to wait for it, and for what came after.
    @Test func flushWaitsForTheSaveUnderWay() async {
        let w = World()
        w.docs["u"] = cloud([1])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        a.slow = 10
        a.add(2)
        await w.run(3)
        #expect(a.engine.status == .saving)
        a.add(3)
        var isBack = false
        let flush = Task { await a.engine.flush(); isBack = true }
        await w.run(3)
        #expect(!isBack)
        await w.run(30)
        await flush.value
        #expect(isBack && !a.engine.isPending)
        #expect(Set(cloudMovies(w)) == [1, 2, 3])
    }

    @Test func aSaveFromAnEarlierSignInNeverRunsInTheNext() async {
        let w = World()
        w.docs["u"] = cloud([1])
        w.docs["v"] = cloud([7])
        let a = Device(w, "u")
        a.boot()
        await w.run(5)
        a.slow = 5
        a.add(2)
        await w.run(2)
        a.engine.signOut()
        a.engine.signIn("v")
        await w.run(60)
        #expect(a.movies == [7])
        #expect(cloudMovies(w, "v") == [7])
        #expect(Set(cloudMovies(w)) == [1, 2])
    }

    @Test func stateSurvivesARestart() throws {
        var state = SyncEngine.State()
        state.owner = "u"
        state.base = list([1])
        state.removed.movies = [5, "custom_x"]
        state.put["v"] = .init(library: list([2]), base: nil, removed: Library.Removals())
        #expect(try JSONDecoder().decode(SyncEngine.State.self, from: JSONEncoder().encode(state)) == state)
        #expect(try JSONDecoder().decode(SyncEngine.State.self, from: Data("{}".utf8)) == SyncEngine.State())
    }

    @Test func labelsMatchTheWebsites() {
        let date = Date(timeIntervalSince1970: 1_796_096_578)
        #expect(SyncEngine.label(date, time: false) == "2026-12-01")
        #expect(SyncEngine.label(date, time: true) == "2026-12-01T03-42-58")
    }

    @Test func announcements() {
        var edits = SyncEdits()
        #expect(Announcement(edits: edits, library: list([1]), created: true) == .joined)
        #expect(Announcement(edits: edits, library: list([1]), created: false) == nil)
        edits.addedMovies = [5]
        #expect(Announcement(edits: edits, library: list([1, 5]), created: false) == .ranked(T(5), rank: 2, isTV: false))
        #expect(Announcement(edits: edits, library: list(Array(1...10)), created: false) == .milestone(10))
        edits.topMoviesChanged = true
        #expect(Announcement(edits: edits, library: list(Array(1...12)), created: false) == .topTen(isTV: false))
    }

    // MARK: Chaos

    private func chaos(_ seed: UInt64, disasters: Bool) async -> (w: World, devices: [Device], ranked: Set<TitleID>, removed: Set<TitleID>) {
        let w = World(seed: seed)
        func int(_ n: Int) -> Int { w.random!.int(n) }
        let start = Array(1..<(1 + int(15)))
        if int(4) > 0 { w.docs["u"] = cloud(start) }
        let devices = (0..<(2 + int(2))).map { _ in Device(w, "u", faults: 0.15) }
        devices.forEach { $0.boot() }
        var ranked = Set(w.docs["u"] == nil ? [] : start.map(TitleID.tmdb)), removed = Set<TitleID>(), addedOn: [TitleID: Int] = [:]
        var nextID = 100
        for _ in 0..<40 {
            let index = int(devices.count), d = devices[index], have = d.movies
            switch int(disasters ? 10 : 8) {
            case 0...2:
                d.add(nextID, at: int(have.count + 1))
                ranked.insert(.tmdb(nextID))
                addedOn[.tmdb(nextID)] = index
                nextID += 1
            case 3 where !have.isEmpty:
                let id = have[int(have.count)]
                d.remove(id)
                removed.insert(id)
            case 4 where !have.isEmpty: d.move(have[int(have.count)], to: int(have.count))
            case 5: d.setOnline(!d.online)
            case 6: d.close(); d.boot()
            case 8 where d.engine.state.base != nil:
                // Storage is cleared. Only a title that never left this phone can be lost.
                let safe = Set(cloudMovies(w)).union(devices.filter { $0 !== d }.flatMap(\.movies))
                have.filter { !safe.contains($0) }.forEach { ranked.remove($0) }
                d.close()
                d.storedLibrary = Library()
                if int(2) == 0 { d.storedState = SyncEngine.State() }
                d.boot()
            case 9:
                // An old tab saves a stale list, if some device can put it back.
                guard let doc = w.docs["u"] else { break }
                let held = Set(devices.flatMap(\.movies))
                let stale = doc.library.movies.filter { _ in w.roll() < 0.5 }
                let gone = Set(doc.library.movies.map(\.id)).subtracting(stale.map(\.id))
                guard gone.isSubset(of: held) else { break }
                var next = doc
                next.library.movies = stale
                w.put("u", next)
            default: break
            }
            await w.run(Double(int(4000)) / 1000)
        }
        devices.filter { !$0.online }.forEach { $0.setOnline(true) }
        await w.run(1200)
        for (index, d) in devices.enumerated() {
            let announced = d.saves.flatMap(\.edits.addedMovies)
            #expect(Set(announced).count == announced.count, "seed \(seed): announced twice")
            #expect(announced.allSatisfy { addedOn[$0] == index }, "seed \(seed): announced from elsewhere")
        }
        return (w, devices, ranked, removed)
    }

    @Test func chaosNeverLosesTitles() async {
        for seed in 1...UInt64(150) {
            let (w, devices, ranked, removed) = await chaos(seed, disasters: false)
            let end = cloudMovies(w)
            #expect(ranked.subtracting(removed).isSubset(of: end), "seed \(seed): lost a title")
            #expect(removed.isDisjoint(with: end), "seed \(seed): a removal came back")
            #expect(Set(end).count == end.count, "seed \(seed): duplicates")
            for d in devices { #expect(d.movies == end, "seed \(seed): devices disagree") }
        }
    }

    @Test func chaosWithClearedStorageAndOldTabsNeverLosesTitles() async {
        for seed in 1...UInt64(150) {
            let (w, devices, ranked, removed) = await chaos(seed, disasters: true)
            let end = cloudMovies(w)
            #expect(ranked.subtracting(removed).isSubset(of: end), "seed \(seed): lost a title")
            for d in devices { #expect(d.movies == end, "seed \(seed): devices disagree") }
        }
    }
}
