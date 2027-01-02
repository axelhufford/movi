import Foundation
import MoviCore
import Observation

/// Who the signed-in account is connected to, and what the people it follows have been
/// ranking. Kept in memory only, and dropped on sign-out so one account never sees
/// another's feed.
@Observable
final class Social {
    enum State: Equatable { case signedOut, loading, needsUsername, ready, failed }

    private(set) var state = State.signedOut
    private(set) var uid: String?
    private(set) var connections = Connections()
    var following: Set<String> { connections.following }
    var requested: Set<String> { connections.requested }
    /// When followers were last looked at, before this visit.
    private(set) var seenFollowersAt = Date.distantFuture
    private var countedAt = Date.distantPast
    /// Taken off the new-followers list here, with when each had followed: someone
    /// who unfollows and follows again shows up again. Kept on this phone only.
    private(set) var dismissedFollowers: [String: Date] = [:]
    /// Cards seen so far.
    private(set) var people: [String: Person] = [:]
    /// Nil until the feed has loaded.
    private(set) var posts: [Post]?
    private(set) var feedFailed = false
    /// Lists of the people followed, for comparing with yours. Nil until loaded.
    private(set) var rankings: [String: Rankings]?
    private(set) var followingFailed = false
    /// Who liked each post, by post id, loaded as posts come into view.
    private(set) var likes: [String: [Like]] = [:]
    /// Likes on this account's posts, newest first. Nil until loaded.
    private(set) var received: [ReceivedLike]?
    private(set) var activityFailed = false
    /// When Activity was last opened, and before that: what came after is new.
    private(set) var activitySeenAt = Date.distantFuture
    private(set) var activityShownSince = Date.distantFuture
    /// This account's diary, newest first. Nil until loaded.
    private(set) var diary: [DiaryEntry]?
    /// It couldn't be loaded, which isn't the same as an empty one.
    private(set) var diaryFailed = false

    /// Each person once, in the first list they fit.
    struct Suggestions: Equatable {
        /// People who follow you that you don't follow, newest first.
        var back: [String] = []
        var friends: [FriendSuggestion] = []
        /// People who follow two or more of the people you follow.
        var alike: [FriendSuggestion] = []
        var taste: [TasteSuggestion] = []
        /// Public accounts from the last 30 days, newest first.
        var fresh: [String] = []

        var all: [Suggested] {
            back.map { Suggested(uid: $0, kind: .back) } + friends.map { Suggested(uid: $0.uid, kind: .friends, via: $0.via) }
                + alike.map { Suggested(uid: $0.uid, kind: .alike, via: $0.via) } + taste.map { Suggested(uid: $0.uid, kind: .taste, shared: $0.shared) }
                + fresh.map { Suggested(uid: $0, kind: .fresh) }
        }
    }
    struct Suggested: Identifiable, Equatable {
        enum Kind: CaseIterable { case back, friends, alike, taste, fresh }
        let uid: String
        let kind: Kind
        var via: [String] = []
        var shared = 0
        var id: String { uid }
    }
    /// Not to be suggested again, with ✕. Kept on this phone only.
    private(set) var hiddenSuggestions: Set<String> = []
    /// Nil until loaded. Kept for the visit, so following someone doesn't reshuffle it.
    private(set) var suggestions: Suggestions?

    @ObservationIgnored private let backend: (any SocialBackend)?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var stopWatching: (@MainActor () -> Void)?
    @ObservationIgnored private var hasCard = false
    @ObservationIgnored private var hasConnections = false
    @ObservationIgnored private var settled: (uid: String, isPrivate: Bool)?
    @ObservationIgnored private var keysCheckedFor: String?
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var feedFor: (uids: Set<String>, at: Date)?
    @ObservationIgnored private var rankingsFor: Set<String>?
    @ObservationIgnored private var likesAsked: Set<String> = []
    @ObservationIgnored private var isLoadingActivity = false
    /// How often this account's own posts were loaded by themselves.
    @ObservationIgnored private var ownLoads = 0
    /// The order of the lists when the ranks on this account's reviews were last right.
    @ObservationIgnored private var ranksKept: [[TitleID]]?
    /// How often its reviews were changed here.
    @ObservationIgnored private var reviewChanges = 0
    @ObservationIgnored private var matched: (movies: [Title], tvShows: [Title], theirs: [String: Rankings], scores: [String: Int])?

    private static let feedLength = 60, mostCompared = 50

    init(backend: (any SocialBackend)?, defaults: UserDefaults = .standard) {
        self.backend = backend
        self.defaults = defaults
    }

    var me: Person? { uid.flatMap { people[$0] } }

    // MARK: Signing in and out

    func signIn(_ uid: String) {
        guard let backend, self.uid != uid else { return }
        signOut()
        self.uid = uid
        state = .loading
        let mine = generation
        loadSeen(uid)
        stopWatching = backend.watchConnections(uid) { [weak self] found in
            guard let self, mine == self.generation else { return }
            connections = found
            hasConnections = true
            // Someone no longer followed may be private: drop what was theirs now.
            posts?.removeAll { $0.uid != uid && !self.following.contains($0.uid) }
            rankings = rankings?.filter { self.following.contains($0.key) }
            settle()
        } onError: { [weak self] _ in
            guard let self, mine == self.generation else { return }
            // That listener has ended; the others haven't.
            stopWatching?()
            stopWatching = nil
            hasConnections = false
            state = .failed
        }
        Task { await loadCard(uid, mine) }
    }

    private func loadCard(_ uid: String, _ mine: Int) async {
        do {
            let found = try await backend?.people([uid]) ?? []
            guard mine == generation else { return }
            remember(found)
            hasCard = true
            settle()
        } catch {
            if mine == generation { state = .failed }
        }
    }

    private func settle() {
        guard hasCard, hasConnections, let uid else { return }
        state = people[uid] == nil ? .needsUsername : .ready
        // For the tab's badge, before the Feed is ever opened.
        if state == .ready, received == nil, !activityFailed { Task { await loadActivity() } }
    }

    func signOut() {
        generation += 1
        stopWatching?()
        stopWatching = nil
        hasCard = false
        hasConnections = false
        feedFor = nil
        rankingsFor = nil
        ranksKept = nil
        matched = nil
        uid = nil
        connections = Connections()
        seenFollowersAt = .distantFuture
        countedAt = .distantPast
        dismissedFollowers = [:]
        hiddenSuggestions = []
        settled = nil
        people = [:]
        posts = nil
        diary = nil
        diaryEdits = []
        diaryFailed = false
        feedFailed = false
        followingFailed = false
        rankings = nil
        suggestions = nil
        likes = [:]
        likesAsked = []
        received = nil
        activityFailed = false
        isLoadingActivity = false
        activitySeenAt = .distantFuture
        activityShownSince = .distantFuture
        state = .signedOut
    }

    /// After this account has been deleted: nothing kept for it stays on this phone.
    func forget(_ uid: String) {
        if self.uid == uid { signOut() }
        for key in [seenKey(uid), dismissedKey(uid), hiddenKey(uid), activityKey(uid)] + DiaryFill.keys(uid) { defaults.removeObject(forKey: key) }
    }

    /// Starts over after a failure, or to see whether a username has been picked.
    func retry() {
        guard let uid, state == .failed || state == .needsUsername else { return }
        self.uid = nil
        signIn(uid)
    }

    // MARK: Feed

    /// Loads the newest posts, unless the same ones loaded a moment ago.
    func loadFeed(force: Bool = false) async {
        guard state == .ready, let uid, let backend else { return }
        let uids = following.union([uid])
        if !force, let feedFor, feedFor.uids == uids, feedFor.at.timeIntervalSinceNow > -30, !feedFailed { return }
        // Asked for before a follow or sign-out: what comes back is out of date.
        let mine = generation, loads = ownLoads
        do {
            let found = try await feedPosts(uids.sorted(), from: backend, mine)
            guard mine == generation, following.union([uid]) == uids else { return }
            // Something posted here in the meantime may be too new for these answers.
            let own = loads == ownLoads ? [] : (posts ?? []).filter { $0.uid == uid }
            posts = newest(own + found, limit: Self.feedLength)
            feedFailed = false
            feedFor = (uids, .now)
        } catch {
            if mine == generation { feedFailed = true }
        }
    }

    /// Everyone's cards and public posts, then what each private person has posted since the
    /// last of those that show. One person may just have gone private or blocked this
    /// account; the rest still show. Without the cards, or with everything else failing,
    /// it's a failure.
    private func feedPosts(_ uids: [String], from backend: any SocialBackend, _ mine: Int) async throws -> [Post] {
        func ask(_ uids: [String], publicOnly: Bool, since: Date? = nil) -> Task<[Post], any Error> {
            Task { try await backend.posts(by: uids, publicOnly: publicOnly, limit: Self.feedLength, since: since) }
        }
        var found: [Post] = [], problem: (any Error)?, worked = false
        func take(_ asked: [Task<[Post], any Error>]) async {
            for answer in asked {
                switch await answer.result {
                case .success(let posts):
                    found += posts
                    worked = true
                case .failure(let error): problem = error
                }
            }
        }
        let open = FeedPlan.open(uids).map { ask($0, publicOnly: true) }
        remember(try await backend.people(uids), for: mine)
        await take(open)
        let since = FeedPlan.since(found, limit: Self.feedLength)
        await take(FeedPlan.closed(uids, people: people).map { ask([$0], publicOnly: false, since: since) })
        if let problem, !worked { throw problem }
        return found
    }

    /// Shows what this account has just posted, once the feed is there, without asking for
    /// everyone else's again.
    func loadMine() async {
        guard state == .ready, let uid, let backend, posts != nil else { return }
        let mine = generation
        guard let found = try? await backend.posts(by: [uid], publicOnly: false, limit: 5, since: nil), mine == generation, let shown = posts else { return }
        // The new copies first: the rank on a review may have moved.
        posts = newest(found + shown, limit: Self.feedLength)
        ownLoads += 1
    }

    // MARK: Likes

    /// Who liked a post, once. Again after a pull to refresh.
    func loadLikes(_ post: String) async {
        guard state == .ready, let backend, likesAsked.insert(post).inserted else { return }
        let mine = generation
        do {
            let found = try await backend.likes(on: post)
            if mine == generation { likes[post] = found }
        } catch {
            if mine == generation { likesAsked.remove(post) }
        }
    }

    /// The likes already shown, asked for again.
    func reloadLikes() async {
        let shown = Array(likes.keys)
        likesAsked.subtract(shown)
        let asked = shown.map { post in Task { await loadLikes(post) } }
        for answer in asked { await answer.value }
    }

    /// Who liked a post, newest first, but nobody this account blocked.
    func likers(of post: String) -> [String] { visibleLikers(likes[post] ?? [], blocked: connections.blocked) }

    func isLiked(_ post: String) -> Bool { uid.map { me in likes[post]?.contains { $0.liker == me } ?? false } ?? false }

    /// Likes a post, or takes the like back. Shown at once; put back if it fails, with
    /// what to say. Nobody likes their own.
    func toggleLike(_ post: Post) async -> String? {
        guard state == .ready, let uid, let backend, post.uid != uid else { return nil }
        let before = likes[post.id] ?? [], liked = isLiked(post.id), mine = generation
        likes[post.id] = liked ? before.filter { $0.liker != uid } : before + [Like(liker: uid, at: .now)]
        do {
            if liked { try await backend.unlike(uid, post.id) } else { try await backend.like(uid, post) }
            return nil
        } catch {
            guard mine == generation else { return nil }
            likes[post.id] = before
            return liked ? "Couldn’t take the like back. Check your connection and try again." : "Couldn’t like that. Check your connection and try again."
        }
    }

    // MARK: Activity

    /// Likes on this account's posts and people who started following it, newest
    /// first, without anyone blocked.
    var activity: [ActivityItem] {
        guard let uid else { return [] }
        return activityItems(likes: (received ?? []).map { ($0.liker, $0.post.id, $0.at) }, followers: connections.followers, me: uid,
                             blocked: connections.blocked)
    }

    /// The posts Activity mentions, by id.
    var likedPosts: [String: Post] { Dictionary((received ?? []).map { ($0.post.id, $0.post) }, uniquingKeysWith: { first, _ in first }) }

    /// For the Activity button: everything new since it was last opened.
    var activityBadge: Int { state == .ready && received != nil ? unseen(activity, since: activitySeenAt) : 0 }

    func loadActivity() async {
        guard state == .ready, let uid, let backend, !isLoadingActivity else { return }
        isLoadingActivity = true
        let mine = generation
        defer { if mine == generation { isLoadingActivity = false } }
        do {
            let found = try await backend.likesOnMine(uid, limit: 50)
            guard mine == generation else { return }
            received = found
            activityFailed = false
        } catch {
            if mine == generation { activityFailed = true }
        }
    }

    /// Activity is open: what's there now is no longer new, though it's marked as new
    /// until the next visit.
    func seeActivity() {
        guard let uid, state == .ready else { return }
        activityShownSince = activitySeenAt
        // Up to the newest too, in case the server's clock runs ahead of this one.
        activitySeenAt = max(.now, activity.first?.at ?? .distantPast)
        defaults.set(activitySeenAt, forKey: activityKey(uid))
    }

    private func remember(_ found: [Person], for mine: Int? = nil) {
        guard mine == nil || mine == generation else { return }
        for person in found { people[person.uid] = person }
    }

    // MARK: People

    /// Cards and lists of the people followed.
    func loadFollowing(force: Bool = false) async {
        guard state == .ready, let backend else { return }
        let uids = following, mine = generation
        if !force, rankingsFor == uids { return }
        rankingsFor = uids
        do {
            remember(try await backend.people(uids.sorted()), for: mine)
            let asked = uids.sorted().prefix(Self.mostCompared).map { uid in (uid, Task { try await backend.rankings(uid) }) }
            var found: [String: Rankings] = [:]
            var isWhole = true
            for (uid, answer) in asked {
                do { found[uid] = try await answer.value } catch { isWhole = false }
            }
            guard mine == generation, following == uids else { return }
            rankings = found
            followingFailed = false
            // Asks again next time for any that failed.
            if !isWhole { rankingsFor = nil }
        } catch {
            guard mine == generation else { return }
            rankingsFor = nil
            followingFailed = true
        }
    }

    struct Profile: Equatable {
        var person: Person?
        /// Nil when this account may not see them.
        var rankings: Rankings?
    }

    func profile(_ uid: String) async throws -> Profile {
        guard let backend else { throw URLError(.notConnectedToInternet) }
        let mine = generation
        async let cards = backend.people([uid])
        async let lists = backend.rankings(uid)
        let found = try await Profile(person: cards.first, rankings: lists)
        guard mine == generation else { throw CancellationError() }
        if let person = found.person { remember([person]) }
        return found
    }

    /// How alike two people's rankings are, out of 100.
    static func match(_ library: Library, _ theirs: Rankings) -> Int? {
        compatibility(myMovies: library.movies.map(\.id), myTV: library.tvShows.map(\.id),
                      theirMovies: theirs.movies.map(\.id), theirTV: theirs.tvShows.map(\.id))
    }

    /// `match` for everyone followed. Kept until a list changes, as the Following page asks
    /// each time it's drawn.
    func matches(_ library: Library) -> [String: Int] {
        let theirs = rankings ?? [:]
        if let matched, matched.movies == library.movies, matched.tvShows == library.tvShows, matched.theirs == theirs { return matched.scores }
        let movies = ListPlaces(library.movies.map(\.id)), tv = ListPlaces(library.tvShows.map(\.id))
        let scores = theirs.compactMapValues { lists in
            compatibility(myMovies: movies, myTV: tv, theirMovies: ListPlaces(lists.movies.map(\.id)), theirTV: ListPlaces(lists.tvShows.map(\.id)))
        }
        matched = (library.movies, library.tvShows, theirs, scores)
        return scores
    }

    /// What decides what a page about someone shows, as far as is known here: the sign-in,
    /// whether they follow each other, and on this account's own pages, everyone it does.
    struct Standing: Equatable {
        let visit: Int, isFollowing, followsMe: Bool, mine: Connections?
    }

    func standing(with person: String) -> Standing {
        Standing(visit: generation, isFollowing: following.contains(person), followsMe: connections.followers[person] != nil,
                 mine: person == uid ? connections : nil)
    }

    // MARK: Following

    /// Each says what happened, to show for a moment.
    func follow(_ person: Person) async -> String {
        guard let uid, let backend else { return Self.failed }
        do {
            // The card may be a moment behind what the rules know, so try the other way
            // if refused.
            let isPrivate = try await backend.people([person.uid]).first?.isPrivate ?? person.isPrivate
            do {
                try await backend.follow(uid, person.uid, pending: isPrivate)
                return Self.followed(person, pending: isPrivate)
            } catch SocialError.refused {
                try await backend.follow(uid, person.uid, pending: !isPrivate)
                return Self.followed(person, pending: !isPrivate)
            }
        } catch {
            return Self.failed
        }
    }

    static let failed = "That didn’t work. Check your connection and try again."
    private static func followed(_ person: Person, pending: Bool) -> String {
        pending ? "Asked to follow \(person.displayName)" : "Following \(person.displayName)"
    }

    /// Nothing to say when it works: the button shows it.
    func unfollow(_ person: Person) async -> String? {
        await attempt { me, backend in try await backend.endFollow(by: me, of: person.uid) }
    }

    func approve(_ person: Person) async -> String {
        await attempt { me, backend in try await backend.approve([person.uid], for: me) } ?? "\(person.displayName) now follows you"
    }

    func decline(_ person: Person) async -> String {
        await attempt { me, backend in try await backend.endFollow(by: person.uid, of: me) } ?? "Request declined"
    }

    func removeFollower(_ person: Person) async -> String {
        await attempt { me, backend in try await backend.endFollow(by: person.uid, of: me) } ?? "\(person.displayName) no longer follows you"
    }

    private func attempt(_ action: (String, any SocialBackend) async throws -> Void) async -> String? {
        guard let uid, let backend else { return Self.failed }
        do { try await action(uid, backend) } catch { return Self.failed }
        return nil
    }

    // MARK: Finding people

    /// Never this account, or anyone it has blocked.
    func search(_ text: String) async throws -> [Person] {
        var query = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if query.hasPrefix("@") { query.removeFirst() }
        guard query.count >= 2, let backend else { return [] }
        let mine = generation
        let found = try await backend.search(query, limit: 12)
        guard mine == generation else { throw CancellationError() }
        remember(found)
        // Usernames that start with it first, then whole names, then any word of a name.
        func rank(_ person: Person) -> Int {
            person.username.hasPrefix(query) ? 0 : person.displayName.lowercased().hasPrefix(query) ? 1 : 2
        }
        return Array(found.filter { $0.uid != uid && !connections.blocked.contains($0.uid) }
            .filter { rank($0) < 2 || matchesSearch(query, displayName: $0.displayName, username: $0.username) }
            .sorted { (rank($0), $0.displayName.lowercased(), $0.uid) < (rank($1), $1.displayName.lowercased(), $1.uid) }
            .prefix(12))
    }

    /// Nil when this account may not see.
    func follows(of uid: String, _ side: FollowSide) async throws -> [String]? {
        guard let backend else { return nil }
        return try await backend.follows(of: uid, side)
    }

    /// How many that is, up to the 200 a list shows.
    func followCount(of uid: String, _ side: FollowSide) async throws -> Int? {
        guard let backend else { return nil }
        do { return try await backend.followCount(of: uid, side) } catch { return try await backend.follows(of: uid, side)?.count }
    }

    /// Cards not seen yet. False if they couldn't be had.
    @discardableResult
    func load(_ uids: some Collection<String>) async -> Bool {
        let missing = uids.filter { people[$0] == nil }.sorted(), mine = generation
        guard !missing.isEmpty else { return true }
        guard let backend, let found = try? await backend.people(missing) else { return false }
        remember(found, for: mine)
        return true
    }

    /// People who follow you, friends of friends, people who follow the same people
    /// you do, people with favorites in common, and people new to Movirank.
    func loadSuggestions(_ library: Library, force: Bool = false) async {
        guard state == .ready, let uid, let backend, force || suggestions == nil else { return }
        let mine = generation, known = following.union(requested), hidden = connections.blocked
        let back = Array(followBack(connections.followers, me: uid, following: known, hidden: hidden).prefix(30))
        // Who each of the first 15 people I follow follows, and who follows them.
        let friendsAsked = following.sorted().prefix(15).map { friend in (friend, Task { try await backend.follows(of: friend, .following) ?? [] }) }
        let followersAsked = following.sorted().prefix(15).map { friend in (friend, Task { try await backend.follows(of: friend, .followers) ?? [] }) }
        let top = CardFields(library).top
        // Too few to go on.
        async let sharingAsked = top.count < 3 ? [] : (try? await backend.sharing(top, limit: 60)) ?? []
        async let newestAsked = (try? await backend.newest(limit: 60)) ?? []
        var pairs: [(follower: String, followee: String)] = [], theirs: [(follower: String, followee: String)] = []
        for (friend, answer) in friendsAsked { pairs += (try? await answer.value)?.map { (friend, $0) } ?? [] }
        for (friend, answer) in followersAsked { theirs += (try? await answer.value)?.map { ($0, friend) } ?? [] }
        let friends = Array(friendsOfFriends(pairs, me: uid, following: known, hidden: hidden).prefix(24))
        let alike = Array(similarFollows(theirs, me: uid, following: known, hidden: hidden).prefix(24))
        await load(Set(back + (friends + alike).flatMap { [$0.uid] + $0.via }))
        let (sharing, newest) = await (sharingAsked, newestAsked)
        guard mine == generation else { return }
        remember(sharing)
        remember(newest)
        // Only cards that loaded, and only public ones unless they follow you.
        var seen = Set<String>()
        let isPublic = { (uid: String) in self.people[uid]?.isPrivate == false }
        suggestions = Suggestions(
            back: back.filter { people[$0] != nil && seen.insert($0).inserted },
            friends: Array(friends.filter { isPublic($0.uid) && seen.insert($0.uid).inserted }.prefix(12)),
            alike: Array(alike.filter { isPublic($0.uid) && seen.insert($0.uid).inserted }.prefix(12)),
            taste: Array(similarTaste(top, sharing, me: uid, following: known, hidden: hidden).filter { seen.insert($0.uid).inserted }.prefix(12)),
            fresh: Array(newcomers(newest, me: uid, following: known, hidden: hidden).filter { seen.insert($0).inserted }.prefix(12)))
    }

    /// The suggestions to show now: nobody blocked or hidden since they loaded, and
    /// no follower dismissed from the new-followers list.
    var shownSuggestions: [Suggested] {
        (suggestions?.all ?? []).filter { item in
            item.uid != uid && !connections.blocked.contains(item.uid) && !hiddenSuggestions.contains(item.uid)
                && !(item.kind == .back && connections.followers[item.uid].map { isDismissed(item.uid, followedAt: $0) } == true)
        }
    }

    /// A few for the top of the feed. New followers are listed there already.
    var feedSuggestions: [Suggested] {
        let new = Set(newFollowers)
        return Array(shownSuggestions.filter { $0.kind != .back || !new.contains($0.uid) }.prefix(3))
    }

    func hideSuggestion(_ person: String) {
        guard let uid else { return }
        hiddenSuggestions.insert(person)
        defaults.set(hiddenSuggestions.sorted(), forKey: hiddenKey(uid))
    }

    // MARK: Blocking and reporting

    /// Also takes away likes either gave the other. (Those are hidden anyway if that
    /// part fails.)
    func block(_ person: Person) async -> String {
        let ending = [Follow(follower: uid ?? "", followee: person.uid)].filter { _ in following.contains(person.uid) || requested.contains(person.uid) }
            + [Follow(follower: person.uid, followee: uid ?? "")].filter { _ in connections.followers[person.uid] != nil || connections.requests[person.uid] != nil }
        if let failed = await attempt({ me, backend in try await backend.block(me, person.uid, ending: ending) }) { return failed }
        if let uid, let backend {
            try? await backend.clearLikes(between: uid, and: person.uid)
            if self.uid == uid {
                likes = likes.mapValues { $0.filter { $0.liker != person.uid } }
                received?.removeAll { $0.liker == person.uid }
            }
        }
        return "Blocked \(person.displayName)"
    }

    func unblock(_ person: Person) async -> String {
        await attempt { me, backend in try await backend.unblock(me, person.uid) } ?? "Unblocked \(person.displayName)"
    }

    /// The most a report's details can hold, in UTF-16 units as on the website.
    static let reportLimit = 500

    /// Nil when it was sent. `post` is the review reported, when it's one.
    func report(_ person: Person, _ reason: ReportReason, details: String, post: String? = nil) async -> String? {
        var details = details.trimmingCharacters(in: .whitespacesAndNewlines)
        while details.utf16.count > Self.reportLimit { details.removeLast() }
        let sent = details
        let failed = await attempt { me, backend in try await backend.report(me, person.uid, reason, details: sent, post: post) }
        return failed == nil ? nil : "Couldn’t send the report. Check your connection and try again."
    }

    // MARK: Reviews

    /// Reviews of a title: this account's first, then people it follows, then
    /// everyone else, leaving out anyone it blocked.
    func reviews(of title: TitleID, isTV: Bool) async throws -> [Post] {
        guard let backend else { return [] }
        await load(following)
        let closed = following.filter { people[$0]?.isPrivate ?? false }.sorted()
        let found = try await backend.reviews(of: title, isTV: isTV, by: (uid.map { [$0] } ?? []) + closed)
        await load(Set(found.map(\.uid)))
        return titleReviews(found, me: uid, following: following, blocked: connections.blocked)
    }

    /// This account's own review of a title, or nil if it hasn't written one.
    func myReview(of title: TitleID, isTV: Bool) async throws -> Post? {
        guard let uid, let backend else { return nil }
        return try await backend.myReview(uid, of: title, isTV: isTV)
    }

    /// Writes a new review or rewords this account's. Nil when saved.
    func saveReview(_ title: Title, isTV: Bool, text: String, spoilers: Bool, rank: Int?, isNew: Bool, isPrivate: Bool) async -> String? {
        let me = self.me, review = Review(text: cleanReview(text), spoilers: spoilers, rank: rank)
        if let problem = reviewProblem(review.text) { return problem }
        let failed = await attempt { uid, backend in
            try await backend.saveReview(uid, title, isTV: isTV, review, isNew: isNew, isPrivate: isPrivate,
                                         name: me?.displayName ?? "Someone", photo: me?.photo?.absoluteString)
        }
        // Its rank is looked at again with the next change, in case the lists moved meanwhile.
        reviewChanges += 1
        ranksKept = nil
        if failed != nil { return "Couldn’t save the review. Check your connection and try again." }
        // The feed shows it on its next look.
        feedFor = nil
        return nil
    }

    /// Moves the rank on this account's reviews to where their titles stand in its lists
    /// now. Quietly tries again on the next change if it can't.
    func keepReviewRanks(movies: [Title], tv: [Title]) async {
        // Nothing has moved since the last look, as after a change to a watchlist.
        let order = [movies.map(\.id), tv.map(\.id)]
        guard state == .ready, let uid, let backend, order != ranksKept else { return }
        let mine = generation, before = reviewChanges
        guard let reviews = try? await backend.myReviews(uid) else { return }
        let changes = reviewRankChanges(reviews, movies: movies, tv: tv)
        if !changes.isEmpty {
            guard (try? await backend.moveRanks(changes)) != nil, mine == generation else { return }
            // Reviews already loaded show the new ranks on their next look.
            feedFor = nil
        }
        // Not if a review was changed meanwhile, which this look may have missed.
        if mine == generation, before == reviewChanges { ranksKept = order }
        if !changes.isEmpty { reviewChanges += 1 }
    }

    // MARK: Diary

    /// Whether this account can keep a diary, which takes no username, as on the website.
    var keepsDiary: Bool { state == .ready || state == .needsUsername }

    private static let diaryProblem = "Couldn’t update your diary. Check your connection and try again."

    /// A change that's being saved, or was while the diary loaded: what loads may be from
    /// before it.
    private struct DiaryEdit: Identifiable {
        let id = UUID()
        let apply: ([DiaryEntry]) -> [DiaryEntry]
        var isSaved = false
    }

    @ObservationIgnored private var diaryEdits: [DiaryEdit] = []
    @ObservationIgnored private var diaryLoads = 0

    /// Shows a change at once, and takes it back if it couldn't be saved. Nil when saved.
    private func editDiary(_ apply: @escaping ([DiaryEntry]) -> [DiaryEntry], undo: ([DiaryEntry]) -> [DiaryEntry], save: () async throws -> Void) async -> String? {
        let mine = generation, edit = DiaryEdit(apply: apply)
        // One that couldn't be loaded stays that way, rather than seem to hold only this.
        diary = diary.map(apply)
        diaryEdits.append(edit)
        do {
            try await save()
        } catch {
            diaryEdits.removeAll { $0.id == edit.id }
            if mine == generation { diary = diary.map(undo) }
            return Self.diaryProblem
        }
        if let index = diaryEdits.firstIndex(where: { $0.id == edit.id }) { diaryEdits[index].isSaved = true }
        forgetSavedEdits()
        return nil
    }

    private func forgetSavedEdits() {
        if diaryLoads == 0 { diaryEdits.removeAll(where: \.isSaved) }
    }

    /// Loads this account's diary again.
    func loadDiary() async {
        guard keepsDiary, let uid, let backend else { return }
        let mine = generation
        diaryLoads += 1
        defer {
            diaryLoads -= 1
            forgetSavedEdits()
        }
        do {
            let found = try await backend.diary(of: uid, limit: 1000)
            guard mine == generation else { return }
            diary = diaryEdits.reduce(sortDiary(found)) { $1.apply($0) }
            diaryFailed = false
        } catch {
            if mine == generation { diaryFailed = true }
        }
    }

    /// Someone's diary, newest first, as they or others may see it. Throws when this
    /// account may not.
    func diary(of uid: String) async throws -> [DiaryEntry] {
        if uid == self.uid {
            if diary == nil { await loadDiary() }
            if let diary { return diary }
        }
        guard let backend else { return [] }
        let found = try await backend.diary(of: uid, limit: 500)
        guard uid != self.uid else { return sortDiary(found) }
        return sortDiary(found.map { DiaryEntry(id: $0.id, title: shownToOthers($0.title), isTV: $0.isTV, day: $0.day, rewatch: $0.rewatch, at: $0.at) })
    }

    /// For a watch that's pointed to before it's saved.
    func newWatchID() -> String? { uid.flatMap { backend?.newWatchID($0) } }

    /// Nil when it's in the diary. Shows at once; taken back if it couldn't be sent.
    func logWatch(_ title: Title, isTV: Bool, day: String, rewatch: Bool, id: String? = nil) async -> String? {
        guard let uid else { return "Sign in to keep a diary." }
        guard keepsDiary, let backend else { return Self.diaryProblem }
        guard validDay(day, today: dayOf(.now)) else { return "Pick a day up to today." }
        if diary == nil { await loadDiary() }
        let entry = DiaryEntry(id: id ?? backend.newWatchID(uid), title: Title(id: title.id, title: title.title, year: title.year, poster: title.poster),
                               isTV: isTV, day: day, rewatch: rewatch, at: .now)
        return await editDiary { withWatch($0, entry) } undo: { withoutWatch($0, entry.id) } save: { try await backend.logWatch(uid, entry) }
    }

    /// Moves a watch to another day, or says whether it was seen before. Nil when saved.
    func changeWatch(_ entry: DiaryEntry, day: String, rewatch: Bool) async -> String? {
        guard let uid, let backend else { return Self.failed }
        guard validDay(day, today: dayOf(.now)) else { return "Pick a day up to today." }
        return await editDiary { withChange($0, entry.id, day: day, rewatch: rewatch) }
            undo: { withChange($0, entry.id, day: entry.day, rewatch: entry.rewatch) }
            save: { try await backend.changeWatch(uid, entry.id, day: day, rewatch: rewatch) }
    }

    /// Nil when it's gone.
    func deleteWatch(_ entry: DiaryEntry) async -> String? {
        guard let uid, let backend else { return Self.failed }
        return await editDiary { withoutWatch($0, entry.id) } undo: { withWatch($0, entry) } save: { try await backend.deleteWatch(uid, entry.id) }
    }

    /// Nil when deleted.
    func deleteReview(_ post: Post) async -> String? {
        if await attempt({ _, backend in try await backend.deleteReview(post.id) }) != nil { return "Couldn’t delete the review. Check your connection and try again." }
        posts?.removeAll { $0.id == post.id }
        likes[post.id] = nil
        return nil
    }

    // MARK: New followers

    private func seenKey(_ uid: String) -> String { "seen-followers-\(uid)" }
    private func dismissedKey(_ uid: String) -> String { "dismissed-followers-\(uid)" }
    private func hiddenKey(_ uid: String) -> String { "hidden-suggestions-\(uid)" }
    private func activityKey(_ uid: String) -> String { "seen-activity-\(uid)" }

    private func loadSeen(_ uid: String) {
        let stored = defaults.dictionary(forKey: dismissedKey(uid)) as? [String: Double] ?? [:]
        dismissedFollowers = stored.mapValues { Date(timeIntervalSinceReferenceDate: $0) }
        hiddenSuggestions = Set(defaults.stringArray(forKey: hiddenKey(uid)) ?? [])
        // On a first visit nothing is new.
        activitySeenAt = defaults.object(forKey: activityKey(uid)) as? Date ?? .now
        activityShownSince = activitySeenAt
        defaults.set(activitySeenAt, forKey: activityKey(uid))
        if let seen = defaults.object(forKey: seenKey(uid)) as? Date {
            seenFollowersAt = seen
        } else {
            // On a first visit nobody is new: everyone is.
            seenFollowersAt = .now
            defaults.set(seenFollowersAt, forKey: seenKey(uid))
        }
    }

    private func isDismissed(_ uid: String, followedAt: Date) -> Bool {
        dismissedFollowers[uid].map { $0 >= followedAt } ?? false
    }

    /// Followed since the last visit and not dismissed, newest first.
    var newFollowers: [String] {
        connections.followers.filter { $0.value > seenFollowersAt && !isDismissed($0.key, followedAt: $0.value) }
            .sorted { ($0.value, $0.key) > ($1.value, $1.key) }.map(\.key)
    }

    /// Everyone who follows you, newest first.
    var followers: [String] {
        connections.followers.sorted { ($0.value, $0.key) > ($1.value, $1.key) }.map(\.key)
    }

    /// For the tab's badge: requests waiting, followers not looked at yet, and likes
    /// since Activity was last opened.
    var badge: Int {
        guard state == .ready else { return 0 }
        return connections.requests.count + connections.followers.count { $0.value > max(seenFollowersAt, countedAt) && !isDismissed($0.key, followedAt: $0.value) }
            + activity.count { $0.kind == .like && $0.at > activitySeenAt }
    }

    /// Takes one person off the new-followers list. They still follow you.
    func dismissFollower(_ follower: String) {
        guard let uid, let at = connections.followers[follower] else { return }
        dismissedFollowers[follower] = at
        // Only people who still follow are worth remembering.
        dismissedFollowers = dismissedFollowers.filter { connections.followers[$0.key] != nil }
        defaults.set(dismissedFollowers.mapValues(\.timeIntervalSinceReferenceDate), forKey: dismissedKey(uid))
    }

    /// Everyone has been looked at, on the Followers page: nobody is new any more.
    func seeAllFollowers() {
        guard let uid, state == .ready else { return }
        // Up to the newest follow too, in case the server's clock runs ahead of this one.
        seenFollowersAt = max(.now, connections.followers.values.max() ?? .distantPast)
        countedAt = seenFollowersAt
        defaults.set(countedAt, forKey: seenKey(uid))
    }

    func markSeen() {
        guard let uid, state == .ready else { return }
        countedAt = .now
        defaults.set(countedAt, forKey: seenKey(uid))
    }

    // MARK: Username and privacy

    /// Whose a username is, for a link to a profile. Works signed out too.
    func uid(of username: String) async throws -> String? {
        guard let backend else { throw URLError(.notConnectedToInternet) }
        return try await backend.owner(of: username)
    }

    func isFree(_ username: String) async throws -> Bool {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        return try await backend.isFree(username, for: uid)
    }

    /// Takes a username, or changes to another. Says whether the account is new.
    func claim(_ username: String, name: String, photo: String?, isPrivate: Bool, choice: Bool?) async throws -> Bool {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        let mine = generation
        let created = try await backend.claim(username, for: uid, name: name, photo: photo, isPrivate: isPrivate, choice: choice)
        guard mine == generation else { throw CancellationError() }
        try await reloadCard()
        return created
    }

    func rename(_ name: String) async throws {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        try await backend.rename(uid, name, username: me?.username ?? "")
        try await reloadCard()
    }

    private func reloadCard() async throws {
        guard let uid, let backend else { return }
        let mine = generation
        let found = try await backend.people([uid])
        guard mine == generation else { return }
        remember(found)
        settle()
    }

    /// Once a save is through: older posts match the privacy setting, and going public
    /// lets waiting requests in.
    func settlePrivacy(isPrivate: Bool) async {
        guard state == .ready, let uid, let backend else { return }
        if let settled, settled == (uid, isPrivate) { return }
        settled = (uid, isPrivate)
        do {
            try await backend.matchPosts(of: uid, isPrivate: isPrivate)
            let waiting = connections.requests.keys.sorted()
            if !isPrivate, !waiting.isEmpty { try await backend.approve(waiting, for: uid) }
            try await reloadCard()
        } catch {
            if self.uid == uid { settled = nil }
        }
        // Cards from before name search get their keys once someone signs in here.
        if keysCheckedFor != uid, (try? await backend.keepSearchable(uid)) != nil { keysCheckedFor = uid }
    }
}
