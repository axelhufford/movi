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

    struct Suggestions: Equatable {
        var friends: [FriendSuggestion] = []
        var taste: [TasteSuggestion] = []
    }
    /// Nil until loaded. Kept for the visit, so following someone doesn't reshuffle it.
    private(set) var suggestions: Suggestions?

    @ObservationIgnored private let backend: (any SocialBackend)?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var stopWatching: (@MainActor () -> Void)?
    @ObservationIgnored private var hasCard = false
    @ObservationIgnored private var hasConnections = false
    @ObservationIgnored private var settled: (uid: String, isPrivate: Bool)?
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var feedFor: (uids: Set<String>, at: Date)?
    @ObservationIgnored private var rankingsFor: Set<String>?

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
    }

    func signOut() {
        generation += 1
        stopWatching?()
        stopWatching = nil
        hasCard = false
        hasConnections = false
        feedFor = nil
        rankingsFor = nil
        uid = nil
        connections = Connections()
        seenFollowersAt = .distantFuture
        countedAt = .distantPast
        dismissedFollowers = [:]
        settled = nil
        people = [:]
        posts = nil
        feedFailed = false
        rankings = nil
        suggestions = nil
        state = .signedOut
    }

    /// After this account has been deleted.
    func forget(_ uid: String) {
        if self.uid == uid { signOut() }
        defaults.removeObject(forKey: seenKey(uid))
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
        let mine = generation
        do {
            remember(try await backend.people(Array(uids).sorted()), for: mine)
            let found = try await Self.posts(FeedPlan(uids.sorted(), people: people), from: backend)
            guard mine == generation, following.union([uid]) == uids else { return }
            posts = newest(found, limit: Self.feedLength)
            feedFailed = false
            feedFor = (uids, .now)
        } catch {
            if mine == generation { feedFailed = true }
        }
    }

    /// One person may just have gone private or blocked this account; the rest still
    /// show. Only everything failing is a failure.
    private static func posts(_ plan: FeedPlan, from backend: any SocialBackend) async throws -> [Post] {
        let questions = plan.open.map { (uids: $0, publicOnly: true) } + plan.closed.map { (uids: [$0], publicOnly: false) }
        let asked = questions.map { question in
            Task { try await backend.posts(by: question.uids, publicOnly: question.publicOnly, limit: feedLength) }
        }
        var found: [Post] = [], problem: (any Error)?, worked = false
        for answer in asked {
            switch await answer.result {
            case .success(let posts):
                found += posts
                worked = true
            case .failure(let error): problem = error
            }
        }
        if let problem, !worked { throw problem }
        return found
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
            // Asks again next time for any that failed.
            if !isWhole { rankingsFor = nil }
        } catch {
            if mine == generation { rankingsFor = nil }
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

    private static let failed = "That didn't work. Check your connection and try again."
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
        return found.filter { $0.uid != uid && !connections.blocked.contains($0.uid) }
    }

    /// Nil when this account may not see.
    func follows(of uid: String, _ side: FollowSide) async throws -> [String]? {
        guard let backend else { return nil }
        return try await backend.follows(of: uid, side)
    }

    func load(_ uids: some Collection<String>) async {
        let missing = uids.filter { people[$0] == nil }.sorted(), mine = generation
        guard !missing.isEmpty, let backend, let found = try? await backend.people(missing) else { return }
        remember(found, for: mine)
    }

    /// Friends of friends, and people with favorites in common.
    func loadSuggestions(_ library: Library, force: Bool = false) async {
        guard state == .ready, let uid, let backend, force || suggestions == nil else { return }
        let mine = generation, known = following.union(requested), hidden = connections.blocked
        let asked = following.sorted().prefix(15).map { friend in (friend, Task { try await backend.follows(of: friend, .following) ?? [] }) }
        var pairs: [(follower: String, followee: String)] = []
        for (friend, answer) in asked { pairs += (try? await answer.value)?.map { (friend, $0) } ?? [] }
        let friends = Array(friendsOfFriends(pairs, me: uid, following: known, hidden: hidden).prefix(24))
        await load(Set(friends.map(\.uid) + friends.flatMap(\.via)))
        let top = CardFields(library).top
        // Too few to go on.
        let sharing = top.count < 3 ? [] : (try? await backend.sharing(top, limit: 60)) ?? []
        guard mine == generation else { return }
        remember(sharing)
        suggestions = Suggestions(
            friends: Array(friends.filter { people[$0.uid]?.isPrivate == false }.prefix(12)),
            taste: Array(similarTaste(top, sharing, me: uid, following: known, hidden: hidden).prefix(12)))
    }

    // MARK: Blocking and reporting

    func block(_ person: Person) async -> String {
        let ending = [Follow(follower: uid ?? "", followee: person.uid)].filter { _ in following.contains(person.uid) || requested.contains(person.uid) }
            + [Follow(follower: person.uid, followee: uid ?? "")].filter { _ in connections.followers[person.uid] != nil || connections.requests[person.uid] != nil }
        return await attempt { me, backend in try await backend.block(me, person.uid, ending: ending) } ?? "Blocked \(person.displayName)"
    }

    func unblock(_ person: Person) async -> String {
        await attempt { me, backend in try await backend.unblock(me, person.uid) } ?? "Unblocked \(person.displayName)"
    }

    /// Nil when it was sent.
    func report(_ person: Person, _ reason: ReportReason, details: String) async -> String? {
        let details = String(details.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        return await attempt { me, backend in try await backend.report(me, person.uid, reason, details: details) }
    }

    // MARK: New followers

    private func seenKey(_ uid: String) -> String { "seen-followers-\(uid)" }
    private func dismissedKey(_ uid: String) -> String { "dismissed-followers-\(uid)" }

    private func loadSeen(_ uid: String) {
        let stored = defaults.dictionary(forKey: dismissedKey(uid)) as? [String: Double] ?? [:]
        dismissedFollowers = stored.mapValues { Date(timeIntervalSinceReferenceDate: $0) }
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

    /// For the tab's badge: requests waiting, and followers not looked at yet.
    var badge: Int {
        guard state == .ready else { return 0 }
        return connections.requests.count + connections.followers.count { $0.value > max(seenFollowersAt, countedAt) && !isDismissed($0.key, followedAt: $0.value) }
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

    func isFree(_ username: String) async throws -> Bool {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        return try await backend.isFree(username, for: uid)
    }

    /// Takes a username, or changes to another. Says whether the account is new.
    func claim(_ username: String, name: String, photo: String?, isPrivate: Bool) async throws -> Bool {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        let mine = generation
        let created = try await backend.claim(username, for: uid, name: name, photo: photo, isPrivate: isPrivate)
        guard mine == generation else { throw CancellationError() }
        try await reloadCard()
        return created
    }

    func rename(_ name: String) async throws {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        try await backend.rename(uid, name)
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
    }
}
