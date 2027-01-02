import Foundation
import MoviCore
import Testing
@testable import Movi

private final class FakeCloud: SocialBackend {
    var cards: [String: Person] = [:]
    var postsBy: [String: [Post]] = [:]
    var lists: [String: Rankings] = [:]
    var isDown = false, refused: Set<String> = []
    var asked: [(uids: [String], publicOnly: Bool, since: Date?)] = []
    /// Whose public posts can't be had, with everyone else's in the same question.
    var unanswered: String?
    var watching: [String: (Connections) -> Void] = [:]
    var fail: ((any Error) -> Void)?
    var unreachable: Set<String> = []
    var sent: [String] = []
    /// Who the rules know to be private, when the cards are behind.
    var reallyPrivate: Set<String> = []
    var takenNames: [String: String] = [:], hasProfile = true
    var stopped: [String] = []
    /// Holds feed answers until told.
    var gate: AsyncStream<Void>?

    func watchConnections(_ uid: String, onChange: @escaping @MainActor (Connections) -> Void, onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        watching[uid] = onChange
        fail = onError
        return { [weak self] in self?.stopped.append(uid) }
    }
    func people(_ uids: [String]) async throws -> [Person] {
        if isDown { throw URLError(.notConnectedToInternet) }
        return uids.compactMap { cards[$0] }
    }
    func posts(by uids: [String], publicOnly: Bool, limit: Int, since: Date?) async throws -> [Post] {
        asked.append((uids, publicOnly, since))
        let found = uids.filter { !publicOnly || cards[$0]?.isPrivate != true }.flatMap { postsBy[$0] ?? [] }
            .filter { $0.date >= since ?? .distantPast }.sorted { $0.date > $1.date }
        if let gate { for await _ in gate { break } }
        if isDown || (publicOnly ? uids.contains { $0 == unanswered } : !refused.isDisjoint(with: uids)) { throw URLError(.noPermissionsToReadFile) }
        return Array(found.prefix(limit))
    }
    func rankings(_ uid: String) async throws -> Rankings? {
        if unreachable.contains(uid) { throw URLError(.timedOut) }
        return lists[uid]
    }
    /// Who each person follows, and who follows them.
    var followedBy: [String: [String]] = [:], followersOf: [String: [String]] = [:]
    func follows(of uid: String, _ side: FollowSide) async throws -> [String]? {
        if isDown { throw URLError(.notConnectedToInternet) }
        listAsks += 1
        return refused.contains(uid) ? nil : (side == .following ? followedBy[uid] : followersOf[uid]) ?? []
    }
    var listAsks = 0, cannotCount = false
    func followCount(of uid: String, _ side: FollowSide) async throws -> Int? {
        if isDown || cannotCount { throw URLError(.notConnectedToInternet) }
        return refused.contains(uid) ? nil : ((side == .following ? followedBy[uid] : followersOf[uid]) ?? []).count
    }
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
    func owner(of username: String) async throws -> String? { takenNames[username] }
    func claim(_ username: String, for uid: String, name: String, photo: String?, isPrivate: Bool, choice: Bool?) async throws -> Bool {
        if let owner = takenNames[username], owner != uid { throw SocialError.taken }
        let hidden = choice ?? isPrivate
        try send("claim \(username) \(hidden ? "private" : "public")\(choice == nil ? "" : ", chosen")")
        cards[uid] = Person(uid: uid, username: username, displayName: name, isPrivate: hidden)
        return !hasProfile
    }
    func rename(_ uid: String, _ name: String, username: String) async throws { try send("rename \(name) @\(username)") }
    func keepSearchable(_ uid: String) async throws { try send("keys") }
    func block(_ me: String, _ uid: String, ending: [Follow]) async throws { try send("block \(uid) \(ending.map { "\($0.follower)>\($0.followee)" }.joined(separator: " "))") }
    func unblock(_ me: String, _ uid: String) async throws { try send("unblock \(uid)") }
    func report(_ me: String, _ uid: String, _ reason: ReportReason, details: String, post: String?) async throws {
        try send("report \(uid) \(reason.rawValue) \(details)\(post.map { " on \($0)" } ?? "")")
    }
    func newest(limit: Int) async throws -> [Person] {
        try send("newest")
        return cards.values.sorted { ($0.joined ?? .distantPast, $0.uid) > ($1.joined ?? .distantPast, $1.uid) }
    }
    func sharing(_ top: [String], limit: Int) async throws -> [Person] {
        try send("sharing \(top.count)")
        return cards.values.filter { !$0.isPrivate }.sorted { $0.uid < $1.uid }
    }
    func matchPosts(of uid: String, isPrivate: Bool) async throws { try send("posts \(isPrivate ? "followers" : "public")") }

    /// Likes by post, likes on my posts, and whose likes were cleared on blocking.
    var likesOn: [String: [Like]] = [:]
    var received: [ReceivedLike] = []
    var cleared: [String] = []
    var likeAsks = 0
    func likes(on post: String) async throws -> [Like] {
        likeAsks += 1
        if isDown { throw URLError(.notConnectedToInternet) }
        return likesOn[post] ?? []
    }
    func like(_ me: String, _ post: Post) async throws {
        if isDown { throw URLError(.notConnectedToInternet) }
        likesOn[post.id, default: []].append(Like(liker: me, at: .now))
    }
    func unlike(_ me: String, _ post: String) async throws {
        if isDown { throw URLError(.notConnectedToInternet) }
        likesOn[post]?.removeAll { $0.liker == me }
    }
    func likesOnMine(_ me: String, limit: Int) async throws -> [ReceivedLike] {
        if isDown { throw URLError(.notConnectedToInternet) }
        return received
    }
    func clearLikes(between me: String, and uid: String) async throws {
        if isDown { throw URLError(.notConnectedToInternet) }
        cleared.append(uid)
    }

    /// Reviews, by id; and whose were asked for one at a time.
    var reviews: [String: Post] = [:]
    var reviewAsks: [[String]] = []
    func reviews(of title: TitleID, isTV: Bool, by uids: [String]) async throws -> [Post] {
        if isDown { throw URLError(.notConnectedToInternet) }
        reviewAsks.append(uids)
        let about = reviews.values.filter { $0.aboutTitle?.id == title && $0.isTV == isTV }
        return about.filter { !(cards[$0.uid]?.isPrivate ?? false) } + about.filter { uids.contains($0.uid) }
    }
    func myReview(_ me: String, of title: TitleID, isTV: Bool) async throws -> Post? {
        if isDown { throw URLError(.notConnectedToInternet) }
        return reviews.values.first { $0.uid == me && $0.aboutTitle?.id == title && $0.isTV == isTV }
    }
    func saveReview(_ me: String, _ title: Title, isTV: Bool, _ review: Review, isNew: Bool, isPrivate: Bool, name: String, photo: String?) async throws {
        try send("\(isNew ? "review" : "reword") \(title.title) \(isPrivate ? "followers" : "public")")
        let id = reviewID(uid: me, title: title.id, isTV: isTV)
        reviews[id] = Post(id: id, uid: me, displayName: name, event: .review(title, review), isTV: isTV, date: reviews[id]?.date ?? .now)
    }
    func deleteReview(_ post: String) async throws {
        try send("unreview \(post)")
        reviews[post] = nil
    }
    var rankLooks = 0
    /// Runs while this account's reviews are being read.
    var whileLooking: (() async -> Void)?
    func myReviews(_ me: String) async throws -> [MyReview] {
        if isDown { throw URLError(.notConnectedToInternet) }
        rankLooks += 1
        defer { whileLooking = nil }
        let reviews = reviews
        await whileLooking?()
        return reviews.values.filter { $0.uid == me }.sorted { $0.id < $1.id }.compactMap { post in
            guard case .review(let title, let review) = post.event else { return nil }
            return MyReview(id: post.id, title: title.id, isTV: post.isTV, rank: review.rank)
        }
    }
    var diaries: [String: [DiaryEntry]] = [:]
    var watchIDs = 0
    var whileLoadingDiary: (() async -> Void)?
    func diary(of uid: String, limit: Int) async throws -> [DiaryEntry] {
        if isDown { throw URLError(.notConnectedToInternet) }
        if refused.contains(uid) { throw URLError(.noPermissionsToReadFile) }
        let found = Array(sortDiary(diaries[uid] ?? []).prefix(limit))
        await whileLoadingDiary?()
        return found
    }
    func newWatchID(_ me: String) -> String {
        watchIDs += 1
        return "w\(watchIDs)"
    }
    func logWatch(_ me: String, _ entry: DiaryEntry) async throws {
        try send("log \(entry.title.title) \(entry.day)\(entry.rewatch ? " again" : "")")
        diaries[me, default: []].append(entry)
    }
    func changeWatch(_ me: String, _ id: String, day: String, rewatch: Bool) async throws {
        try send("move \(id) \(day)\(rewatch ? " again" : "")")
        diaries[me] = diaries[me]?.map { entry in
            guard entry.id == id else { return entry }
            var changed = entry
            changed.day = day
            changed.rewatch = rewatch
            return changed
        }
    }
    func deleteWatch(_ me: String, _ id: String) async throws {
        try send("unlog \(id)")
        diaries[me]?.removeAll { $0.id == id }
    }
    func moveRanks(_ changes: [ReviewRank]) async throws {
        try send("ranks " + changes.map { "\($0.id)=\($0.rank.map(String.init) ?? "none")" }.joined(separator: ","))
        for change in changes {
            guard let post = reviews[change.id], case .review(let title, let review) = post.event else { continue }
            reviews[change.id] = Post(id: post.id, uid: post.uid, displayName: post.displayName,
                                      event: .review(title, Review(text: review.text, spoilers: review.spoilers, rank: change.rank, edited: review.edited)),
                                      isTV: post.isTV, date: post.date)
        }
    }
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
        #expect(cloud.asked.filter(\.publicOnly).map(\.uids) == [["ann", "me", "pat"]])
        #expect(cloud.asked.filter { !$0.publicOnly }.map(\.uids) == [["pat"]])
    }

    /// Signed in, following this many people, every fourth of them private, each with
    /// some posts at random times. Returns the feed as asking everyone for everything has it.
    private func busy(_ people: Int, posts: Int) async -> (social: Social, whole: [String]) {
        cloud.cards = ["me": person("me")]
        cloud.postsBy = [:]
        cloud.asked = []
        for number in 0..<people {
            let uid = "p\(100 + number)"
            cloud.cards[uid] = person(uid, isPrivate: number % 4 == 0)
            cloud.postsBy[uid] = (0..<Int.random(in: 0...posts)).map { post("\(uid)-\($0)", by: uid, Double(Int.random(in: 0..<400))) }
        }
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("me")
        cloud.watching["me"]?(connected(cloud.cards.mapValues { _ in true }.filter { $0.key != "me" }))
        await settle()
        return (social, newest(cloud.postsBy.values.flatMap { $0 }, limit: 60).map(\.id))
    }

    @Test func privatePostsAreAskedForOnlyAsFarBackAsTheyShow() async {
        var asked = 0
        for people in [1, 4, 9, 30, 45] {
            for posts in [3, 20, 90] {
                let (social, whole) = await busy(people, posts: posts)
                await social.loadFeed()
                #expect(social.posts?.map(\.id) == whole)
                asked += cloud.asked.count { $0.since != nil }
            }
        }
        #expect(asked > 0)
    }

    @Test func aPrivatePostAtTheEndOfTheFeedStillShows() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        cloud.postsBy = ["ann": (101...170).map { post("a\($0)", by: "ann", Double($0)) },
                         // The same moment as Ann's 60th newest, and just before.
                         "pat": [post("p2", by: "pat", 111), post("p1", by: "pat", 110.5)]]
        await social.loadFeed()
        #expect(social.posts?.count == 60 && social.posts?.last?.id == "p2")
    }

    @Test func aFeedWithPartOfItMissingHidesNothingItHas() async {
        // Everyone fits two questions, of which one goes unanswered.
        let (social, _) = await busy(45, posts: 20)
        cloud.unanswered = "p140"
        await social.loadFeed()
        #expect(!social.feedFailed)
        let answered = cloud.asked.filter { $0.publicOnly && !$0.uids.contains("p140") }.flatMap(\.uids)
        let had = cloud.postsBy.filter { answered.contains($0.key) || cloud.cards[$0.key]?.isPrivate == true }
        #expect(social.posts?.map(\.id) == newest(had.values.flatMap { $0 }, limit: 60).map(\.id))
        // With no public posts at all, private ones still show, however old.
        let (other, _) = await busy(8, posts: 20)
        cloud.unanswered = "me"
        await other.loadFeed()
        #expect(!other.feedFailed)
        #expect(cloud.asked.allSatisfy { $0.since == nil })
        let theirs = cloud.postsBy.filter { cloud.cards[$0.key]?.isPrivate == true }.values.flatMap { $0 }
        #expect(other.posts?.map(\.id) == newest(theirs, limit: 60).map(\.id))
        // Everything failing is a failure.
        cloud.refused = Set(cloud.cards.keys)
        await other.loadFeed(force: true)
        #expect(other.feedFailed)
    }

    @Test func yourOwnNewsShowsWithoutLoadingTheFeedAgain() async {
        let social = await signedIn(following: ["ann": true, "pat": true])
        await social.loadMine()
        #expect(social.posts == nil) // the feed hasn't been opened
        await social.loadFeed()
        cloud.asked = []
        cloud.postsBy["me"]?.append(post("new", by: "me", 20))
        cloud.postsBy["ann"]?.append(post("later", by: "ann", 30))
        // A review whose rank has moved since it was loaded.
        let heat = Title(id: 949, title: "Heat")
        cloud.postsBy["me"]?[0] = Post(id: "m", uid: "me", displayName: "me", event: .review(heat, Review(text: "Yes.", rank: 4)), date: Date(timeIntervalSince1970: 2))
        await social.loadMine()
        #expect(social.posts?.map(\.id) == ["new", "a", "m", "p"])
        #expect(social.posts?[2].event == .review(heat, Review(text: "Yes.", rank: 4)))
        #expect(cloud.asked.map(\.uids) == [["me"]])
        cloud.isDown = true
        await social.loadMine()
        #expect(social.posts?.count == 4 && !social.feedFailed)
    }

    @Test func ownNewsPostedWhileTheFeedLoadsStays() async {
        let social = await signedIn(following: ["ann": true])
        await social.loadFeed()
        let (gate, open) = AsyncStream<Void>.makeStream()
        cloud.gate = gate
        let load = Task { await social.loadFeed(force: true) }
        await settle()
        cloud.gate = nil
        cloud.postsBy["me"]?.append(post("new", by: "me", 20))
        await social.loadMine()
        open.yield()
        open.finish()
        await load.value
        #expect(social.posts?.map(\.id) == ["new", "a", "m"])
    }

    @Test func followersAreCountedWithoutFetchingThem() async throws {
        let social = await signedIn(following: [:])
        cloud.followersOf["ann"] = ["me", "cat"]
        cloud.followedBy["ann"] = ["cat"]
        #expect(try await social.followCount(of: "ann", .followers) == 2)
        #expect(try await social.followCount(of: "ann", .following) == 1)
        #expect(cloud.listAsks == 0)
        cloud.refused = ["pat"]
        #expect(try await social.followCount(of: "pat", .followers) == nil)
        // When counting doesn't work, the list still says.
        cloud.cannotCount = true
        #expect(try await social.followCount(of: "ann", .followers) == 2)
        #expect(try await social.followCount(of: "pat", .followers) == nil)
        cloud.isDown = true
        await #expect(throws: (any Error).self) { try await social.followCount(of: "ann", .followers) }
    }

    @Test func aPageLoadsAgainOnlyWhenSomethingChanged() async {
        let social = await signedIn(following: ["ann": true])
        var ann = Loaded<Social.Standing>(), mine = Loaded<Social.Standing>()
        #expect(!ann.isFresh(social.standing(with: "ann")))
        ann.note(social.standing(with: "ann"))
        mine.note(social.standing(with: "me"))
        #expect(ann.isFresh(social.standing(with: "ann")) && !ann.isFresh(social.standing(with: "ann"), now: .now.addingTimeInterval(301)))
        // Following someone else changes this account's own lists, not Ann's.
        cloud.watching["me"]?(connected(["ann": true, "cat": true]))
        #expect(ann.isFresh(social.standing(with: "ann")) && !mine.isFresh(social.standing(with: "me")))
        cloud.watching["me"]?(connected(["cat": true]))
        #expect(!ann.isFresh(social.standing(with: "ann")))
        ann.note(social.standing(with: "ann"))
        social.signOut()
        social.signIn("me")
        cloud.watching["me"]?(connected(["cat": true]))
        #expect(!ann.isFresh(social.standing(with: "ann")))
        ann.note(social.standing(with: "ann"))
        ann.forget()
        #expect(!ann.isFresh(social.standing(with: "ann")))
    }

    @Test func aFailedListenerTakesTheOthersWithIt() async {
        let social = await signedIn(following: ["ann": true])
        cloud.fail?(URLError(.networkConnectionLost))
        #expect(social.state == .failed)
        #expect(cloud.stopped == ["me"])
        social.retry()
        cloud.watching["me"]?(connected(["ann": true]))
        await settle()
        #expect(social.state == .ready)
    }

    @Test func listsThatCouldNotBeHadAreAskedForAgain() async {
        let social = await signedIn(following: ["ann": true, "cat": true])
        cloud.lists = ["ann": Rankings(), "cat": Rankings()]
        cloud.unreachable = ["cat"]
        await social.loadFollowing()
        #expect(social.rankings.map { Set($0.keys) } == ["ann"])
        cloud.unreachable = []
        await social.loadFollowing()
        #expect(social.rankings.map { Set($0.keys) } == ["ann", "cat"])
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

        // Everyone's at once, kept only until a list changes.
        #expect(social.matches(mine) == ["ann": 100])
        mine.movies = same.reversed()
        mine.tvShows = [Title(id: 1), Title(id: 2)]
        #expect(social.matches(mine) == ["ann": Social.match(mine, social.rankings!["ann"]!)!])
        cloud.lists = ["ann": Rankings(movies: same.reversed()), "pat": Rankings(tvShows: mine.tvShows)]
        await social.loadFollowing(force: true)
        #expect(social.matches(mine) == ["ann": 100, "pat": 100])
        cloud.watching["me"]?(connected(["pat": true]))
        #expect(social.matches(mine) == ["pat": 100])
        #expect(social.matches(Library()).isEmpty)
        social.signOut()
        #expect(social.matches(mine).isEmpty)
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
            #expect(said.hasPrefix("That didn’t work"))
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
        #expect(try await social.search(" @AN ").map(\.uid) == ["ann"])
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

    @Test func aDismissedFollowerLeavesTheListButStillFollows() async {
        var social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: [:]))
        social = await signedIn(following: [:])
        let cat = Date.now.addingTimeInterval(60)
        cloud.watching["me"]?(connected([:], followers: ["cat": cat, "dot": .now.addingTimeInterval(90)]))
        #expect(social.newFollowers == ["dot", "cat"])
        #expect(social.badge == 2)
        social.dismissFollower("cat")
        #expect(social.newFollowers == ["dot"])
        #expect(social.badge == 1)
        #expect(social.followers == ["dot", "cat"]) // still a follower
        // Remembered on the next visit.
        social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["cat": cat]))
        #expect(social.dismissedFollowers["cat"] == cat)
        // Unfollowing and following again makes them new again.
        let again = Date.now.addingTimeInterval(120)
        #expect(social.newFollowers.isEmpty)
        cloud.watching["me"]?(connected([:], followers: ["cat": again]))
        #expect(social.newFollowers == ["cat"])
    }

    @Test func theFollowersPageClearsWhoIsNew() async {
        var social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: [:]))
        social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["cat": .now.addingTimeInterval(60)], requests: ["pat": .now]))
        #expect(social.newFollowers == ["cat"])
        social.seeAllFollowers()
        #expect(social.newFollowers.isEmpty)
        #expect(social.badge == 1) // the request still waits
        #expect(social.followers == ["cat"])
    }

    @Test func theMatchIsExplainedWithTheirName() {
        #expect(MatchBadge.explanation("Nora").hasPrefix("How alike your rankings and Nora"))
        #expect(MatchBadge.explanation(nil).hasPrefix("How alike your rankings are."))
    }

    // MARK: Username and privacy

    @Test func pickingAUsernameOpensTheFeed() async throws {
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("new")
        cloud.watching["new"]?(connected([:]))
        await settle()
        cloud.takenNames = ["ann": "ann"]
        cloud.hasProfile = false
        await #expect(throws: SocialError.taken) { try await social.claim("ann", name: "New", photo: nil, isPrivate: false, choice: nil) }
        #expect(social.state == .needsUsername)
        #expect(try await social.claim("newbie", name: "New", photo: nil, isPrivate: true, choice: nil))
        #expect(social.state == .ready)
        #expect(social.me?.username == "newbie")
        #expect(cloud.sent == ["claim newbie private"])
    }

    /// Who can see the rankings is saved with the username, not a moment after.
    @Test func whoCanSeeGoesInWithTheUsername() async throws {
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("new")
        cloud.watching["new"]?(connected([:]))
        await settle()
        _ = try await social.claim("newbie", name: "New", photo: nil, isPrivate: false, choice: true)
        #expect(cloud.sent == ["claim newbie private, chosen"])
        #expect(social.me?.isPrivate == true)
    }

    @Test func privacyIsSettledOncePerChange() async {
        let social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], requests: ["pat": .now]))
        await social.settlePrivacy(isPrivate: true)
        await social.settlePrivacy(isPrivate: true)
        // The card's search keys are checked once.
        #expect(cloud.sent == ["posts followers", "keys"])
        // Going public lets waiting requests in.
        await social.settlePrivacy(isPrivate: false)
        #expect(cloud.sent == ["posts followers", "keys", "posts public", "approve pat"])
    }

    @Test func unsettledPrivacyIsTriedAgain() async {
        let social = await signedIn(following: [:])
        cloud.isDown = true
        await social.settlePrivacy(isPrivate: true)
        cloud.isDown = false
        await social.settlePrivacy(isPrivate: true)
        #expect(cloud.sent == ["posts followers", "keys"])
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

    // MARK: Likes

    @Test func aLikeShowsAtOnceAndCanBeTakenBack() async {
        let social = await signedIn(following: ["ann": true])
        let theirs = post("a", by: "ann", 3), mine = post("m", by: "me", 2)
        await social.loadLikes("a")
        #expect(social.likers(of: "a").isEmpty)
        #expect(await social.toggleLike(theirs) == nil)
        #expect(social.isLiked("a") && social.likers(of: "a") == ["me"])
        #expect(cloud.likesOn["a"]?.map(\.liker) == ["me"])
        #expect(await social.toggleLike(theirs) == nil)
        #expect(!social.isLiked("a") && cloud.likesOn["a"]?.isEmpty == true)
        // Put back when it doesn't go through.
        cloud.isDown = true
        #expect(await social.toggleLike(theirs)?.hasPrefix("Couldn’t like that") == true)
        #expect(!social.isLiked("a"))
        cloud.isDown = false
        // Nobody likes their own.
        #expect(await social.toggleLike(mine) == nil)
        #expect(cloud.likesOn["m"] == nil)
    }

    @Test func likesAreAskedForOnceAndBlockedPeopleDontShow() async {
        let social = await signedIn(following: ["ann": true])
        let at = { (n: Double) in Date(timeIntervalSince1970: n) }
        cloud.likesOn["a"] = [Like(liker: "cat", at: at(1)), Like(liker: "pat", at: at(2))]
        await social.loadLikes("a")
        await social.loadLikes("a")
        #expect(cloud.likeAsks == 1)
        #expect(social.likers(of: "a") == ["pat", "cat"])
        cloud.watching["me"]?(connected(["ann": true], blocked: ["cat"]))
        #expect(social.likers(of: "a") == ["pat"])
        cloud.likesOn["a"]?.append(Like(liker: "ann", at: at(3)))
        await social.reloadLikes()
        #expect(cloud.likeAsks == 2)
        #expect(social.likers(of: "a") == ["ann", "pat"])
    }

    @Test func activityShowsLikesAndFollowersAndWhatsNew() async {
        let later = Date.now.addingTimeInterval(60)
        cloud.received = [ReceivedLike(liker: "ann", post: post("m", by: "me", 2), at: later), ReceivedLike(liker: "pat", post: post("m", by: "me", 2), at: .distantPast)]
        let social = await signedIn(following: ["ann": true])
        cloud.watching["me"]?(connected(["ann": true], followers: ["cat": later.addingTimeInterval(-30)]))
        await settle()
        #expect(social.activity.map(\.uid) == ["ann", "cat", "pat"])
        #expect(social.activity.map(\.kind) == [.like, .follow, .like])
        #expect(social.likedPosts["m"] != nil)
        // One new like, one new follower.
        #expect(social.activityBadge == 2)
        #expect(social.badge == 2)
        social.seeActivity()
        #expect(social.activityBadge == 0)
        #expect(social.activityShownSince < later)
        // The follower is still new on the Feed until seen there.
        #expect(social.badge == 1)
        // Blocking takes their likes away, here and in the cloud.
        _ = await social.block(person("ann"))
        #expect(cloud.cleared == ["ann"])
        #expect(social.activity.map(\.uid) == ["cat", "pat"])
        social.signOut()
        #expect(social.received == nil && social.likes.isEmpty)
    }

    // MARK: Blocking, reporting and suggestions

    @Test func blockingEndsOnlyTheFollowsThereAre() async {
        let social = await signedIn(following: ["ann": true, "pat": false])
        cloud.watching["me"]?(connected(["ann": true, "pat": false], followers: ["ann": .now], requests: ["cat": .now]))
        #expect(await social.block(person("ann")) == "Blocked ann")
        _ = await social.block(person("pat"))
        _ = await social.block(person("cat"))
        _ = await social.block(person("eve"))
        #expect(cloud.sent == ["block ann me>ann ann>me", "block pat me>pat", "block cat cat>me", "block eve "])
        #expect(await social.unblock(person("ann")) == "Unblocked ann")
        cloud.isDown = true
        #expect(await social.block(person("ann")).hasPrefix("That didn’t work"))
    }

    @Test func reportsAreTrimmedToWhatTheRulesTake() async {
        let social = await signedIn(following: [:])
        #expect(await social.report(person("ann"), .photo, details: "  rude \n") == nil)
        #expect(await social.report(person("ann"), .other, details: String(repeating: "x", count: 900)) == nil)
        #expect(cloud.sent == ["report ann photo rude", "report ann other " + String(repeating: "x", count: 500)])
        // Counted as the website and the rules count, never cutting a character in two.
        #expect(await social.report(person("ann"), .other, details: String(repeating: "👩‍👩‍👧", count: 90)) == nil)
        #expect(cloud.sent.last == "report ann other " + String(repeating: "👩‍👩‍👧", count: 62))
        cloud.isDown = true
        #expect(await social.report(person("ann"), .name, details: "") == "Couldn’t send the report. Check your connection and try again.")
    }

    @Test func suggestsFriendsOfFriendsAndSharedTaste() async {
        let social = await signedIn(following: ["ann": true])
        cloud.followedBy = ["ann": ["me", "cat", "pat", "dan", "gone"]]
        cloud.cards["dan"] = Person(uid: "dan", displayName: "dan", top: ["m1", "m2"])
        cloud.cards["gil"] = Person(uid: "gil", displayName: "gil", top: ["m3", "m4"])
        cloud.watching["me"]?(connected(["ann": true], blocked: ["cat"]))
        var library = Library()
        library.movies = (1...5).map { Title(id: .tmdb($0)) }
        await social.loadSuggestions(library)
        // Not me, people I follow, blocked, private, or people with no card.
        #expect(social.suggestions?.friends.map(\.uid) == ["dan"])
        // Dan is suggested once, as a friend of a friend.
        #expect(social.suggestions?.taste.map { [$0.uid, String($0.shared)] } == [["gil", "2"]])
        // Following someone doesn't reshuffle them.
        let before = cloud.sent.count
        cloud.watching["me"]?(connected(["ann": true, "dan": true]))
        await social.loadSuggestions(library)
        #expect(cloud.sent.count == before)
        social.signOut()
        #expect(social.suggestions == nil)
    }

    @Test func searchFindsAnyWordOfAName() async throws {
        let social = await signedIn(following: [:])
        cloud.cards["ax"] = Person(uid: "ax", username: "movifan", displayName: "Axel Hufford")
        cloud.cards["hu"] = Person(uid: "hu", username: "huffy", displayName: "Zoë Brown")
        cloud.cards["zo"] = Person(uid: "zo", username: "zoe_b", displayName: "Someone")
        // The username match first, then any word of a name.
        #expect(try await social.search("huf").map(\.uid) == ["hu", "ax"])
        #expect(try await social.search("hufford axel").map(\.uid) == ["ax"])
        #expect(try await social.search("zoe").map(\.uid) == ["zo", "hu"])
        #expect(try await social.search("brown x").isEmpty)
    }

    @Test func suggestsFollowingBackAndPeopleWhoFollowTheSamePeople() async {
        let social = await signedIn(following: ["ann": true, "cat": true])
        for uid in ["dan", "eve", "fay"] { cloud.cards[uid] = person(uid) }
        cloud.followersOf = ["ann": ["me", "dan", "eve", "pat"], "cat": ["dan", "eve", "pat", "fay"]]
        cloud.followedBy = ["ann": ["fay"]]
        let old = Date.now.addingTimeInterval(-600)
        cloud.watching["me"]?(connected(["ann": true, "cat": true], followers: ["fay": old, "eve": old.addingTimeInterval(60), "ann": old]))
        await social.loadSuggestions(Library())
        // Newest follower first; each person once, in the first list they fit; private people only if they follow you.
        #expect(social.suggestions?.back == ["eve", "fay"])
        #expect(social.suggestions?.friends.isEmpty == true)
        #expect(social.suggestions?.alike.map(\.uid) == ["dan"])
        #expect(social.shownSuggestions.map(\.uid) == ["eve", "fay", "dan"])
        #expect(social.note(for: social.shownSuggestions[2]) == "Follows ann and cat too")
        // ✕ hides someone here and in Find, and stays hidden.
        social.hideSuggestion("dan")
        #expect(social.shownSuggestions.map(\.uid) == ["eve", "fay"])
        // A follower dismissed from the new-followers list isn't suggested back.
        social.dismissFollower("eve")
        #expect(social.feedSuggestions.map(\.uid) == ["fay"])
        social.signOut()
        social.signIn("me")
        cloud.watching["me"]?(connected(["ann": true, "cat": true], followers: ["fay": old, "eve": old.addingTimeInterval(60)]))
        await settle()
        await social.loadSuggestions(Library())
        #expect(social.shownSuggestions.map(\.uid) == ["fay"])
    }

    @Test func tooFewRankingsAskForNoTaste() async {
        let social = await signedIn(following: [:])
        await social.loadSuggestions(Library())
        #expect(social.suggestions == Social.Suggestions())
        #expect(cloud.sent == ["newest"])
    }

    @Test func suggestsPublicAccountsNewThisMonth() async {
        let social = await signedIn(following: ["ann": true])
        let day: TimeInterval = 86_400
        cloud.cards["new"] = Person(uid: "new", username: "new", displayName: "new", joined: .now.addingTimeInterval(-day))
        cloud.cards["newer"] = Person(uid: "newer", username: "newer", displayName: "newer", joined: .now.addingTimeInterval(-60))
        cloud.cards["old"] = Person(uid: "old", username: "old", displayName: "old", joined: .now.addingTimeInterval(-40 * day))
        cloud.cards["shy"] = Person(uid: "shy", username: "shy", displayName: "shy", isPrivate: true, joined: .now)
        cloud.cards["ann"]?.joined = .now
        await social.loadSuggestions(Library())
        // Not old accounts, private ones, or people already followed.
        #expect(social.suggestions?.fresh == ["newer", "new"])
        #expect(social.shownSuggestions.map { social.note(for: $0) } == ["Joined today", "Joined yesterday"])
    }

    @Test func reviewsOfATitle() async throws {
        let social = await signedIn(following: ["ann": true, "pat": true])
        cloud.cards["zed"] = person("zed")
        let heat = Title(id: 949, title: "Heat")
        let review = { (uid: String, time: Double) in
            Post(id: reviewID(uid: uid, title: 949, isTV: false), uid: uid, displayName: uid, event: .review(heat, Review(text: "Yes.")), date: Date(timeIntervalSince1970: time))
        }
        for (uid, time) in [("ann", 1.0), ("pat", 5), ("zed", 9), ("cat", 3)] { cloud.reviews[reviewID(uid: uid, title: 949, isTV: false)] = review(uid, time) }
        cloud.watching["me"]?(connected(["ann": true, "pat": true], blocked: ["cat"]))
        await settle()
        // Private people followed are asked for one at a time, along with me.
        #expect(try await social.reviews(of: 949, isTV: false).map(\.uid) == ["pat", "ann", "zed"])
        #expect(cloud.reviewAsks.last == ["me", "pat"])

        #expect(await social.saveReview(heat, isTV: false, text: "  Still great.\n\n\n\nYes.  ", spoilers: true, rank: 2, isNew: true, isPrivate: false) == nil)
        let mine = try #require(try await social.reviews(of: 949, isTV: false).first)
        #expect(try await social.myReview(of: 949, isTV: false) == mine)
        #expect(try await social.myReview(of: 949, isTV: true) == nil)
        #expect(mine.uid == "me")
        #expect(mine.event == .review(heat, Review(text: "Still great.\n\nYes.", spoilers: true, rank: 2)))
        #expect(await social.saveReview(heat, isTV: false, text: "Better.", spoilers: false, rank: 1, isNew: false, isPrivate: true) == nil)
        #expect(await social.saveReview(heat, isTV: false, text: "   ", spoilers: false, rank: 1, isNew: false, isPrivate: false) == "Write something first.")
        #expect(await social.report(person("zed"), .review, details: "", post: reviewID(uid: "zed", title: 949, isTV: false)) == nil)
        #expect(await social.deleteReview(mine) == nil)
        #expect(cloud.sent.suffix(4) == ["review Heat public", "reword Heat followers", "report zed review  on zed_review_m949", "unreview me_review_m949"])
        cloud.isDown = true
        // Not the same as there being none.
        await #expect(throws: (any Error).self) { try await social.myReview(of: 949, isTV: false) }
        #expect(await social.saveReview(heat, isTV: false, text: "Hi", spoilers: false, rank: 1, isNew: true, isPrivate: false) != nil)
    }

    @Test func reviewRanksFollowMyLists() async throws {
        let social = await signedIn(following: [:])
        let heat = Title(id: 949, title: "Heat"), alien = Title(id: 348, title: "Alien"), lost = Title(id: 4607, title: "Lost")
        #expect(await social.saveReview(heat, isTV: false, text: "Yes.", spoilers: false, rank: 3, isNew: true, isPrivate: false) == nil)
        #expect(await social.saveReview(alien, isTV: false, text: "Yes.", spoilers: false, rank: 1, isNew: true, isPrivate: false) == nil)
        #expect(await social.saveReview(lost, isTV: true, text: "Yes.", spoilers: false, rank: 1, isNew: true, isPrivate: false) == nil)
        cloud.reviews["zed_review_m949"] = Post(id: "zed_review_m949", uid: "zed", displayName: "zed", event: .review(heat, Review(text: "No.", rank: 9)), date: .now)
        await social.keepReviewRanks(movies: [heat, alien], tv: [])
        // Heat moved up, Alien moved down, Lost left the list; nobody else's changes.
        #expect(cloud.sent.last == "ranks me_review_m348=2,me_review_m949=1,me_review_t4607=none")
        let rank = { (id: String) -> Int? in if case .review(_, let review) = self.cloud.reviews[id]?.event { review.rank } else { nil } }
        #expect(rank("me_review_m949") == 1 && rank("me_review_m348") == 2 && rank("me_review_t4607") == nil && rank("zed_review_m949") == 9)
        // Nothing to move, nothing sent, and nothing even read.
        let sent = cloud.sent.count, looks = cloud.rankLooks
        await social.keepReviewRanks(movies: [heat, alien], tv: [])
        #expect(cloud.sent.count == sent && cloud.rankLooks == looks)
        // The next move is found.
        await social.keepReviewRanks(movies: [alien, heat], tv: [])
        #expect(cloud.sent.last == "ranks me_review_m348=1,me_review_m949=2")
    }

    @Test func aReviewWrittenDuringALookAtRanksIsNotMissed() async {
        let social = await signedIn(following: [:])
        let heat = Title(id: 949, title: "Heat"), alien = Title(id: 348, title: "Alien")
        // Written with its rank from just before the lists changed, and too late to be read.
        cloud.whileLooking = { _ = await social.saveReview(heat, isTV: false, text: "Yes.", spoilers: false, rank: 1, isNew: true, isPrivate: false) }
        await social.keepReviewRanks(movies: [alien, heat], tv: [])
        #expect(cloud.sent.last == "review Heat public")
        await social.keepReviewRanks(movies: [alien, heat], tv: [])
        #expect(cloud.sent.last == "ranks me_review_m949=2")
        // One that couldn't be sent is tried again.
        cloud.isDown = true
        await social.keepReviewRanks(movies: [heat, alien], tv: [])
        cloud.isDown = false
        await social.keepReviewRanks(movies: [heat, alien], tv: [])
        #expect(cloud.sent.last == "ranks me_review_m949=1")
    }

    @Test func keepingADiary() async throws {
        let social = await signedIn(following: ["ann": true])
        let heat = Title(id: 949, title: "Heat", year: "1995", genre: "Crime", poster: "/h.jpg", rating: 8)
        let today = dayOf(.now)
        #expect(await social.logWatch(heat, isTV: false, day: "2026-11-30", rewatch: false) == nil)
        #expect(await social.logWatch(heat, isTV: false, day: today, rewatch: true) == nil)
        // Only what a post keeps about the title.
        #expect(social.diary?.map(\.day) == [today, "2026-11-30"])
        #expect(social.diary?.first?.title == Title(id: 949, title: "Heat", year: "1995", poster: "/h.jpg"))
        #expect(await social.logWatch(heat, isTV: false, day: "2999-01-01", rewatch: false) == "Pick a day up to today.")
        let first = try #require(social.diary?.last)
        #expect(await social.changeWatch(first, day: "2026-11-29", rewatch: true) == nil)
        #expect(social.diary?.last?.day == "2026-11-29" && social.diary?.last?.rewatch == true)
        #expect(await social.deleteWatch(first) == nil)
        #expect(social.diary?.count == 1)
        #expect(cloud.sent.suffix(4) == ["log Heat 2026-11-30", "log Heat \(today) again", "move w1 2026-11-29 again", "unlog w1"])

        // Someone else's, unless they're private and not followed.
        cloud.diaries["ann"] = [DiaryEntry(id: "a", title: heat, isTV: false, day: "2026-10-01", rewatch: false, at: .now)]
        #expect(try await social.diary(of: "ann").map(\.id) == ["a"])
        cloud.refused = ["ann"]
        await #expect(throws: (any Error).self) { try await social.diary(of: "ann") }

        // A failed write doesn't stay.
        cloud.isDown = true
        let kept = try #require(social.diary), problem = "Couldn’t update your diary. Check your connection and try again."
        #expect(await social.logWatch(heat, isTV: false, day: today, rewatch: true) == problem)
        #expect(await social.changeWatch(kept[0], day: "2026-11-01", rewatch: false) == problem)
        #expect(await social.deleteWatch(kept[0]) == problem)
        #expect(social.diary == kept)
        social.signOut()
        #expect(social.diary == nil)
    }

    @Test func aDiaryThatCouldNotBeLoadedDoesNotLookEmpty() async {
        let social = await signedIn(following: [:])
        let heat = Title(id: 949, title: "Heat")
        cloud.diaries["me"] = [DiaryEntry(id: "old", title: heat, isTV: false, day: "2026-10-01", rewatch: false, at: .now)]
        cloud.isDown = true
        await social.loadDiary()
        #expect(social.diary == nil && social.diaryFailed)
        #expect(await social.logWatch(heat, isTV: false, day: "2026-11-30", rewatch: true) != nil)
        #expect(social.diary == nil)
        cloud.isDown = false
        await social.loadDiary()
        #expect(social.diary?.map(\.id) == ["old"] && !social.diaryFailed)
    }

    // MARK: The diary, filled in by ranking

    private func ranking(_ count: Int, _ social: Social) -> (Ranker, LibraryStore) {
        let store = LibraryStore(file: URL.temporaryDirectory.appending(path: UUID().uuidString + ".json"))
        for id in 0..<count { store.place(Title(id: .tmdb(1000 + id), title: "Old \(id)"), at: 0, in: .movies) }
        let ranker = Ranker(store: store, defaults: defaults)
        ranker.social = social
        return (ranker, store)
    }
    private func logged() -> [String] { cloud.diaries["me"]?.map { "\($0.title.title) \($0.day)" } ?? [] }

    @Test func newMoviesGoInTheDiaryOnceExplained() async throws {
        let social = await signedIn(following: [:]), today = dayOf(.now)
        let (ranker, _) = ranking(10, social)
        ranker.finish(Title(id: 1, title: "A"), at: 0, in: .movies)
        #expect(ranker.note?.step == .explain && ranker.explaining == nil) // not over the matchup
        ranker.matchupClosed()
        await settle()
        let note = try #require(ranker.explaining)
        #expect(logged().isEmpty)
        ranker.explaining = nil
        ranker.answerDiary(.on, for: note)
        await settle()
        #expect(logged() == ["A \(today)"])
        #expect(ranker.notice == "A ranked #1 (10.0). Added to your diary for today.")
        #expect(ranker.note?.entry != nil && ranker.shareable != nil && ranker.reviewable != nil)
        // The second by itself, the third only if asked.
        ranker.finish(Title(id: 2, title: "B"), at: 0, in: .movies)
        await settle()
        ranker.finish(Title(id: 3, title: "C"), at: 0, in: .movies)
        await settle()
        #expect(logged() == ["A \(today)", "B \(today)"])
        #expect(ranker.note?.step == .ask && ranker.notice == "C ranked #1 (10.0).")
    }

    @Test func onlyAsksAboutFirstListsShowsAndReRanking() async {
        let social = await signedIn(following: [:])
        let (ranker, _) = ranking(9, social)
        ranker.fill.choose(.on, for: "me")
        ranker.finish(Title(id: 1, title: "Tenth"), at: 0, in: .movies)
        #expect(ranker.note?.step == .ask)
        ranker.finish(Title(id: 1, title: "Tenth"), at: 3, in: .movies)
        #expect(ranker.note?.step == .ask)
        ranker.finish(Title(id: 2, title: "Show"), at: 0, in: .tv)
        #expect(ranker.note?.step == .ask)
        ranker.fill.choose(.off, for: "me")
        ranker.finish(Title(id: 3, title: "Eleventh"), at: 0, in: .movies)
        #expect(ranker.note?.step == .ask)
        await settle()
        #expect(logged().isEmpty)
    }

    @Test func aWatchLoggedAlreadyIsNotDoubled() async {
        let social = await signedIn(following: [:])
        cloud.diaries["me"] = [DiaryEntry(id: "old", title: Title(id: 1, title: "A"), isTV: false, day: "2026-12-01", rewatch: false, at: .now)]
        let (ranker, _) = ranking(10, social)
        ranker.fill.choose(.on, for: "me")
        ranker.finish(Title(id: 1, title: "A"), at: 0, in: .movies)
        await settle()
        #expect(logged() == ["A 2026-12-01"] && ranker.note?.entry == nil && ranker.notice == "A ranked #1 (10.0).")
        // Nor one logged on another device since the diary loaded here.
        cloud.diaries["me"]?.append(DiaryEntry(id: "web", title: Title(id: 2, title: "B"), isTV: false, day: "2026-12-02", rewatch: false, at: .now))
        ranker.finish(Title(id: 2, title: "B"), at: 0, in: .movies)
        await settle()
        #expect(logged() == ["A 2026-12-01", "B 2026-12-02"])
    }

    @Test func aWatchLoggedAlreadyIsNotExplained() async {
        let social = await signedIn(following: [:])
        cloud.diaries["me"] = [DiaryEntry(id: "old", title: Title(id: 1, title: "A"), isTV: false, day: "2026-12-01", rewatch: false, at: .now)]
        let (ranker, _) = ranking(10, social)
        ranker.finish(Title(id: 1, title: "A"), at: 0, in: .movies)
        ranker.matchupClosed()
        await settle()
        #expect(ranker.explaining == nil && ranker.fill.choice("me") == nil)
    }

    @Test func aWatchAddedWhileTheDiaryLoadsStays() async {
        let social = await signedIn(following: [:])
        await social.loadDiary()
        cloud.whileLoadingDiary = { [cloud] in
            cloud.whileLoadingDiary = nil
            #expect(await social.logWatch(Title(id: 1, title: "A"), isTV: false, day: "2026-12-01", rewatch: false) == nil)
        }
        await social.loadDiary()
        #expect(social.diary?.map(\.title.title) == ["A"])
        // Once nothing is loading, what comes back is right as it is.
        cloud.diaries["me"] = []
        await social.loadDiary()
        #expect(social.diary?.isEmpty == true)
    }

    @Test func aMovieTakenOutIsNotOfferedAgain() async throws {
        let social = await signedIn(following: [:])
        let (ranker, _) = ranking(10, social)
        ranker.fill.choose(.on, for: "me")
        ranker.finish(Title(id: 1, title: "A"), at: 0, in: .movies)
        await settle()
        #expect(await ranker.takeOut(try #require(ranker.note?.entry)) == nil)
        #expect(logged().isEmpty && ranker.fill.leftOut("me") == ["1"])
        social.forget("me") // the account was deleted
        #expect(ranker.fill.choice("me") == nil && ranker.fill.leftOut("me").isEmpty && ranker.fill.ranked("me", day: dayOf(.now)) == 0)
    }

    @Test func anAnswerChangedKeepsItsOneWatch() async throws {
        let social = await signedIn(following: [:])
        let (ranker, store) = ranking(10, social)
        ranker.fill.choose(.on, for: "me")
        func answer(_ preferNew: Bool) throws {
            let matchup = try #require(ranker.matchup)
            var session = matchup.session
            while !session.isDone { session.choose(preferNew: preferNew) }
            ranker.finish(session, in: matchup.kind)
        }
        ranker.start(Title(id: 1, title: "A"), in: .movies)
        try answer(true)
        await settle()
        ranker.changeAnswer()
        try answer(false)
        await settle()
        #expect(logged().count == 1 && store.ranked(.movies).count == 11)
        #expect(ranker.note?.entry != nil && ranker.notice?.hasSuffix("Added to your diary for today.") == true)
        #expect(ranker.fill.ranked("me", day: dayOf(.now)) == 1)
    }

    @Test func saysWhenTheDiaryCouldNotBeUpdated() async {
        let social = await signedIn(following: [:])
        let (ranker, store) = ranking(10, social)
        ranker.fill.choose(.on, for: "me")
        await social.loadDiary()
        cloud.isDown = true
        ranker.finish(Title(id: 1, title: "A"), at: 0, in: .movies)
        await settle()
        #expect(store.ranked(.movies).first?.id == 1) // ranked all the same
        #expect(ranker.note?.entry == nil && social.diary?.isEmpty == true)
        #expect(ranker.notice == "A ranked #1 (10.0). Couldn’t update your diary. Check your connection and try again.")
    }

    @Test func eachAccountHasItsOwnDiaryChoices() {
        let fill = DiaryFill(defaults: defaults)
        fill.choose(.off, for: "me")
        fill.leaveOut(.tmdb(5), for: "me")
        #expect(fill.countNew("me", day: "2027-01-02") == 0 && fill.countNew("me", day: "2027-01-02") == 1)
        #expect(fill.choice("me") == .off && fill.choice("ann") == nil)
        #expect(fill.leftOut("me") == ["5"] && fill.leftOut("ann").isEmpty)
        #expect(fill.ranked("ann", day: "2027-01-02") == 0 && fill.ranked("me", day: "2027-01-03") == 0)
    }

    @Test func aDiaryNeedsNoUsername() async {
        let social = Social(backend: cloud, defaults: defaults)
        social.signIn("new")
        cloud.watching["new"]?(connected([:]))
        await settle()
        #expect(social.state == .needsUsername)
        #expect(await social.logWatch(Title(id: 949, title: "Heat"), isTV: false, day: "2026-11-30", rewatch: false) == nil)
        #expect(social.diary?.count == 1)
    }

    @Test func rudeTitlesInADiaryAreHiddenFromOthersOnly() async throws {
        let rude = Title(id: "custom_1", title: "Shit show")
        try #require(shownToOthers(rude) != rude)
        let entry = DiaryEntry(id: "a", title: rude, isTV: false, day: "2026-10-01", rewatch: false, at: .now)
        cloud.diaries = ["me": [entry], "ann": [entry]]
        let social = await signedIn(following: ["ann": true])
        #expect(try await social.diary(of: "ann").map(\.title.title) == ["Hidden title"])
        #expect(try await social.diary(of: "me").map(\.title) == [rude])
    }

    @Test func nothingStaysForADeletedAccount() async {
        let social = await signedIn(following: [:])
        cloud.watching["me"]?(connected([:], followers: ["cat": .now.addingTimeInterval(60)]))
        social.dismissFollower("cat")
        social.hideSuggestion("ann")
        let mine = { self.defaults.dictionaryRepresentation().keys.filter { $0.hasSuffix("-me") } }
        #expect(mine().count == 4)
        social.forget("me")
        #expect(mine().isEmpty)
    }

    @Test func waitingHasALimit() async {
        let start = ContinuousClock.now
        await waitAtMost(.milliseconds(100)) { try? await Task.sleep(for: .seconds(20)) }
        #expect(ContinuousClock.now - start < .seconds(10))
        var isDone = false
        await waitAtMost(.seconds(20)) { isDone = true }
        #expect(isDone && ContinuousClock.now - start < .seconds(15))
    }

    @Test func awardsComeFromTheWebsitesCode() async {
        func lists(_ from: Int, _ count: Int, _ genre: String) -> Rankings {
            Rankings(movies: (from..<from + count).map { Title(id: .tmdb($0), title: "T\($0)", year: "1994", genre: genre, rating: 7) })
        }
        var mine = lists(1, 20, "Horror")
        mine.watchlistCount = 3
        // Titles can hold anything someone types.
        mine.movies[0].title = "\"); throw 1; (\" ‘é’ \u{2028}"
        let awards = await Awards.among(["ann": lists(5, 12, "Comedy")], me: "me", mine)
        #expect(awards?.trophies.first { $0.name == "Film Buff" }?.winners == ["me"])
        #expect(awards?.trophies.first { $0.name == "Comedy King" }?.winners == ["ann"])
        #expect(awards?.trophies.first { $0.name == "Taste Twins" }?.winners.count == 2)
        #expect(awards?.trophies.allSatisfy { !$0.about.isEmpty } == true)
        #expect(Set((awards?.badges ?? [:]).keys) == ["me", "ann"])
        #expect(await Awards.among([:], me: "me", mine)?.trophies.isEmpty == true)
        // A tie goes to the other person, as on the website.
        let same = lists(1, 12, "Drama")
        #expect(await Awards.among(["zed": same], me: "me", same)?.trophies.first?.winners == ["zed"])
    }
}
