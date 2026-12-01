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
    var watching: [String: ([String: Bool]) -> Void] = [:]
    var stopped: [String] = []
    /// Holds feed answers until told.
    var gate: AsyncStream<Void>?

    func watchFollowing(_ uid: String, onChange: @escaping @MainActor ([String: Bool]) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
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
}

@MainActor
struct SocialTests {
    private let cloud = FakeCloud()

    private func person(_ uid: String, isPrivate: Bool = false) -> Person { Person(uid: uid, username: uid, displayName: uid, isPrivate: isPrivate) }
    private func post(_ id: String, by uid: String, _ time: Double) -> Post { Post(id: id, uid: uid, displayName: uid, event: .joined, date: Date(timeIntervalSince1970: time)) }
    private func settle() async { for _ in 0..<20 { await Task.yield() } }

    private func signedIn(following: [String: Bool]) async -> Social {
        for uid in ["me", "ann", "pat", "cat"] { cloud.cards[uid] = person(uid, isPrivate: uid == "pat") }
        cloud.postsBy = ["me": [post("m", by: "me", 2)], "ann": [post("a", by: "ann", 3)], "pat": [post("p", by: "pat", 1)], "cat": [post("c", by: "cat", 9)]]
        let social = Social(backend: cloud)
        social.signIn("me")
        cloud.watching["me"]?(following)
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
        cloud.watching["me"]?(["ann": true, "cat": true])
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
        cloud.watching["me"]?(["ann": true])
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
        cloud.watching["me"]?(["ann": true])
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
        cloud.watching["me"]?(["ann": true])
        #expect(social.posts?.map(\.id) == ["a", "m"])
        #expect(Set((social.rankings ?? [:]).keys) == ["ann"])
    }

    @Test func needsAUsernameFirst() async {
        let social = Social(backend: cloud)
        social.signIn("new")
        cloud.watching["new"]?([:])
        await settle()
        #expect(social.state == .needsUsername)
        cloud.cards["new"] = person("new")
        social.retry()
        cloud.watching["new"]?([:])
        await settle()
        #expect(social.state == .ready)
    }

    @Test func recoversFromStartingOffline() async {
        cloud.isDown = true
        let social = Social(backend: cloud)
        social.signIn("me")
        await settle()
        #expect(social.state == .failed)
        cloud.isDown = false
        cloud.cards["me"] = person("me")
        social.retry()
        cloud.watching["me"]?([:])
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
}
