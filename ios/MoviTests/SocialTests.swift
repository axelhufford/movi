import Foundation
import MoviCore
import Testing
@testable import Movi

private final class FakeCloud: SocialBackend {
    var cards: [String: Person] = [:]
    var postsBy: [String: [Post]] = [:]
    var lists: [String: Rankings] = [:]
    var isDown = false, refused: Set<String> = []
    var asked: [(uids: [String], publicOnly: Bool)] = []
    var watching: [String: (Connections) -> Void] = [:]
    var sent: [String] = []
    /// Who the rules know to be private, when the cards are behind.
    var reallyPrivate: Set<String> = []
    var takenNames: [String: String] = [:], hasProfile = true
    var stopped: [String] = []
    /// Holds feed answers until told.
    var gate: AsyncStream<Void>?

    func watchConnections(_ uid: String, onChange: @escaping @MainActor (Connections) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        watching[uid] = onChange
        return { [weak self] in self?.stopped.append(uid) }
    }
    func people(_ uids: [String]) async throws -> [Person] {
        if isDown { throw URLError(.notConnectedToInternet) }
        return uids.compactMap { cards[$0] }
    }
    func posts(by uids: [String], publicOnly: Bool, limit: Int) async throws -> [Post] {
        asked.append((uids, publicOnly))
        let found = uids.flatMap { postsBy[$0] ?? [] }
        if let gate { for await _ in gate { break } }
        if isDown || !refused.isDisjoint(with: uids) { throw URLError(.noPermissionsToReadFile) }
        return found
    }
    func rankings(_ uid: String) async throws -> Rankings? { lists[uid] }
    func follows(of uid: String, _ side: FollowSide) async throws -> [String]? { refused.contains(uid) ? nil : ["ann"] }
    func search(_ text: String, limit: Int) async throws -> [Person] {
        if isDown { throw URLError(.notConnectedToInternet) }
        sent.append("search \(text)")
        return cards.values.sorted { $0.uid < $1.uid }
    }
    private func send(_ what: String) throws {
        if isDown { throw URLError(.notConnectedToInternet) }
        sent.append(what)
    }
    func follow(_ me: String, _ uid: String, pending: Bool) async throws {
        try send("follow \(uid) \(pending ? "pending" : "active")")
        if pending != reallyPrivate.contains(uid) { throw SocialError.refused }
    }
    func endFollow(by follower: String, of followee: String) async throws { try send("end \(follower)>\(followee)") }
    func approve(_ followers: [String], for me: String) async throws { try send("approve \(followers.joined(separator: ","))") }
    func isFree(_ username: String, for uid: String) async throws -> Bool { takenNames[username] == nil || takenNames[username] == uid }
    func claim(_ username: String, for uid: String, name: String, photo: String?, isPrivate: Bool) async throws -> Bool {
        if let owner = takenNames[username], owner != uid { throw SocialError.taken }
        try send("claim \(username) \(isPrivate ? "private" : "public")")
        cards[uid] = Person(uid: uid, username: username, displayName: name, isPrivate: isPrivate)
        return !hasProfile
    }
    func rename(_ uid: String, _ name: String) async throws { try send("rename \(name)") }
    func matchPosts(of uid: String, isPrivate: Bool) async throws { try send("posts \(isPrivate ? "followers" : "public")") }
}

@MainActor
struct SocialTests {
    private let cloud = FakeCloud()
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!

    private func person(_ uid: String, isPrivate: Bool = false) -> Person { Person(uid: uid, username: uid, displayName: uid, isPrivate: isPrivate) }
    private func post(_ id: String, by uid: String, _ time: Double) -> Post { Post(id: id, uid: uid, displayName: uid, event: .joined, date: Date(timeIntervalSince1970: time)) }
    private func connected(_ following: [String: Bool], followers: [String: Date] = [:], requests: [String: Date] = [:], blocked: Set<String> = []) -> Connections {
        Connections(following: Set(following.filter(\.value).keys), requested: Set(following.filter { !$0.value }.keys), followers: followers, requests: requests, blocked: blocked)
    }
    private func settle() async { for _ in 0..<20 { await Task.yield() } }

    private func signedIn(following: [String: Bool]) async -> Social {
        for uid in ["me", "ann", "pat", "cat"] { cloud.cards[uid] = person(uid, isPrivate: uid == "pat") }
        cloud.postsBy = ["me": [post("m", by: "me", 2)], "ann": [post("a", by: "ann", 3)], "pat": [post("p", by: "pat", 1)], "cat": [post("c", by: "cat", 9)]]
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("me")
        cloud.watching["me"]?(connected(following))
        await settle()
        return social
    }

    @Test func showsTheNewestFromPeopleFollowed() async {
        let social = await signedIn(following: ["ann": true, "pat": true, "cat": false])
        #expect(social.state == .ready)
        #expect(social.requested == ["cat"])
        await social.loadFeed()
        #expect(social.posts?.map(\.id) == ["a", "m", "p"])
        // Private people are asked for alone; a request still waiting isn't asked for.
        #expect(cloud.asked.filter(\.publicOnly).map(\.uids) == [["ann", "me"]])
        #expect(cloud.asked.filter { !$0.publicOnly }.map(\.uids) == [["pat"]])
    }

    @Test func onePersonRefusingKeepsTheRest() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        cloud.refused = ["pat"]
        await social.loadFeed()
        #expect(social.posts?.map(\.id) == ["a", "m"])
        #expect(!social.feedFailed)
    }

    @Test func offlineKeepsWhatIsShowing() async {
        let social = await signedIn(following: ["ann": true])
        await social.loadFeed()
        cloud.isDown = true
        await social.loadFeed(force: true)
        #expect(social.feedFailed)
        #expect(social.posts?.map(\.id) == ["a", "m"])
        cloud.isDown = false
        await social.loadFeed() // not skipped as fresh after a failure
        #expect(!social.feedFailed)
    }

    @Test func doesNotAskAgainRightAway() async {
        let social = await signedIn(following: ["ann": true])
        await social.loadFeed()
        let before = cloud.asked.count
        await social.loadFeed()
        #expect(cloud.asked.count == before)
        cloud.watching["me"]?(connected(["ann": true, "cat": true]))
        await social.loadFeed()
        #expect(social.posts?.first?.id == "c")
    }

    @Test func signingOutDropsEverything() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        await social.loadFeed()
        social.signOut()
        #expect(social.state == .signedOut)
        #expect(social.posts == nil && social.people.isEmpty && social.following.isEmpty && social.rankings == nil)
        #expect(cloud.stopped == ["me"])
        // A listener that speaks late is ignored.
        cloud.watching["me"]?(connected(["ann": true]))
        #expect(social.following.isEmpty)
    }

    @Test func aFeedThatArrivesAfterSwitchingAccountsIsDropped() async {
        let social = await signedIn(following: ["pat": true])
        let (gate, open) = AsyncStream<Void>.makeStream()
        cloud.gate = gate
        let load = Task { await social.loadFeed() }
        await settle()
        social.signIn("cat")
        cloud.gate = nil
        open.yield()
        open.finish()
        await load.value
        #expect(social.uid == "cat")
        #expect(social.posts == nil)
        #expect(social.people["pat"] == nil)
    }

    @Test func unfollowingWhileLoadingDropsTheirPosts() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        let (gate, open) = AsyncStream<Void>.makeStream()
        cloud.gate = gate
        let load = Task { await social.loadFeed() }
        await settle()
        cloud.watching["me"]?(connected(["ann": true]))
        cloud.gate = nil
        open.yield()
        open.finish()
        await load.value
        #expect(social.posts == nil)
        await social.loadFeed()
        #expect(social.posts?.map(\.id) == ["a", "m"])
    }

    @Test func unfollowingDropsWhatWasTheirsAtOnce() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        cloud.lists = ["ann": Rankings(), "pat": Rankings()]
        await social.loadFeed()
        await social.loadFollowing()
        cloud.watching["me"]?(connected(["ann": true]))
        #expect(social.posts?.map(\.id) == ["a", "m"])
        #expect(Set((social.rankings ?? [:]).keys) == ["ann"])
    }

    @Test func needsAUsernameFirst() async {
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("new")
        cloud.watching["new"]?(connected([:]))
        await settle()
        #expect(social.state == .needsUsername)
        cloud.cards["new"] = person("new")
        social.retry()
        cloud.watching["new"]?(connected([:]))
        await settle()
        #expect(social.state == .ready)
    }

    @Test func recoversFromStartingOffline() async {
        cloud.isDown = true
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("me")
        await settle()
        #expect(social.state == .failed)
        cloud.isDown = false
        cloud.cards["me"] = person("me")
        social.retry()
        cloud.watching["me"]?(connected([:]))
        await settle()
        #expect(social.state == .ready)
    }

    @Test func hiddenListsAreHidden() async throws {
        let social = await signedIn(following: [:])
        cloud.lists["ann"] = Rankings(movies: [Title(id: 1), Title(id: 2)])
        #expect(try await social.profile("ann").rankings?.movies.count == 2)
        let hidden = try await social.profile("pat")
        #expect(hidden.person?.isPrivate == true && hidden.rankings == nil)
    }

    @Test func comparesListsWithPeopleFollowed() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        let same = (1...5).map { Title(id: .tmdb($0)) }
        cloud.lists["ann"] = Rankings(movies: same)
        await social.loadFollowing()
        #expect(Set((social.rankings ?? [:]).keys) == ["ann"])
        var mine = Library()
        mine.movies = same
        #expect(Social.match(mine, social.rankings!["ann"]!) == 100)
        #expect(Social.match(Library(), social.rankings!["ann"]!) == nil)
    }

    // MARK: Following

    @Test func asksPrivatePeopleAndFollowsTheRest() async {
        let social = await signedIn(following: [:])
        cloud.reallyPrivate = ["pat"]
        #expect(await social.follow(person("ann")) == "Following ann")
        #expect(await social.follow(person("pat", isPrivate: true)) == "Asked to follow pat")
        #expect(cloud.sent == ["follow ann active", "follow pat pending"])
    }

    @Test func aCardBehindTheRulesIsTriedTheOtherWay() async {
        let social = await signedIn(following: [:])
        cloud.reallyPrivate = ["ann"] // went private a moment ago
        #expect(await social.follow(person("ann")) == "Asked to follow ann")
        #expect(cloud.sent == ["follow ann active", "follow ann pending"])
    }

    @Test func failuresAreSaidAndChangeNothing() async {
        let social = await signedIn(following: ["ann": true])
        cloud.isDown = true
        for said in [await social.follow(person("cat")), await social.unfollow(person("ann")) ?? "", await social.approve(person("cat")), await social.decline(person("cat")), await social.removeFollower(person("cat"))] {
            #expect(said.hasPrefix("That didn't work"))
        }
        #expect(cloud.sent.isEmpty)
        #expect(social.following == ["ann"])
    }

    @Test func requestsAndFollowersGoTheRightWay() async {
        let social = await signedIn(following: ["ann": true])
        _ = await social.approve(person("cat"))
        _ = await social.decline(person("cat"))
        _ = await social.removeFollower(person("cat"))
        _ = await social.unfollow(person("ann"))
        #expect(cloud.sent == ["approve cat", "end cat>me", "end cat>me", "end me>ann"])
    }

    @Test func searchLeavesOutYouAndPeopleYouBlocked() async throws {
        let social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], blocked: ["cat"]))
        #expect(try await social.search(" @AN ").map(\.uid) == ["ann", "pat"])
        #expect(cloud.sent == ["search an"])
        #expect(try await social.search("a").isEmpty)
        #expect(try await social.search("@a").isEmpty)
        #expect(cloud.sent.count == 1)
    }

    @Test func newFollowersAreCountedUntilSeen() async {
        // On a first visit nobody is new.
        var social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["ann": .now.addingTimeInterval(-60)]))
        #expect(social.newFollowers.isEmpty && social.badge == 0)
        // Someone follows before the next visit.
        social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["ann": .now.addingTimeInterval(-60), "cat": .now.addingTimeInterval(60)], requests: ["pat": .now]))
        #expect(social.newFollowers == ["cat"])
        #expect(social.badge == 2)
        social.markSeen()
        #expect(social.newFollowers == ["cat"]) // still listed on this visit
        // The next visit starts from there.
        social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["ann": .now.addingTimeInterval(-60)]))
        #expect(social.newFollowers.isEmpty)
    }

    // MARK: Username and privacy

    @Test func pickingAUsernameOpensTheFeed() async throws {
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("new")
        cloud.watching["new"]?(connected([:]))
        await settle()
        cloud.takenNames = ["ann": "ann"]
        cloud.hasProfile = false
        await #expect(throws: SocialError.taken) { try await social.claim("ann", name: "New", photo: nil, isPrivate: false) }
        #expect(social.state == .needsUsername)
        #expect(try await social.claim("newbie", name: "New", photo: nil, isPrivate: true))
        #expect(social.state == .ready)
        #expect(social.me?.username == "newbie")
        #expect(cloud.sent == ["claim newbie private"])
    }

    @Test func privacyIsSettledOncePerChange() async {
        let social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], requests: ["pat": .now]))
        await social.settlePrivacy(isPrivate: true)
        await social.settlePrivacy(isPrivate: true)
        #expect(cloud.sent == ["posts followers"])
        // Going public lets waiting requests in.
        await social.settlePrivacy(isPrivate: false)
        #expect(cloud.sent == ["posts followers", "posts public", "approve pat"])
    }

    @Test func unsettledPrivacyIsTriedAgain() async {
        let social = await signedIn(following: [:])
        cloud.isDown = true
        await social.settlePrivacy(isPrivate: true)
        cloud.isDown = false
        await social.settlePrivacy(isPrivate: true)
        #expect(cloud.sent == ["posts followers"])
    }

    @Test func switchingPrivacyTouchesNoList() {
        let store = LibraryStore(file: URL.temporaryDirectory.appending(path: UUID().uuidString))
        store.place(Title(id: 1, title: "A"), at: 0, in: .movies)
        let before = store.library
        store.setPrivate(true)
        #expect(store.library.isPrivate)
        store.setPrivate(false)
        #expect(store.library == before)
    }
}
