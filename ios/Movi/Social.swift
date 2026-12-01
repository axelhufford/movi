import Foundation
import MoviCore
import Observation

/// Who the signed-in account follows, and what they've been ranking. Kept in memory
/// only, and dropped on sign-out so one account never sees another's feed.
@Observable
final class Social {
    enum State: Equatable { case signedOut, loading, needsUsername, ready, failed }

    private(set) var state = State.signedOut
    private(set) var uid: String?
    private(set) var following: Set<String> = []
    private(set) var requested: Set<String> = []
    /// Cards seen so far.
    private(set) var people: [String: Person] = [:]
    /// Nil until the feed has loaded.
    private(set) var posts: [Post]?
    private(set) var feedFailed = false
    /// Lists of the people followed, for comparing with yours. Nil until loaded.
    private(set) var rankings: [String: Rankings]?

    @ObservationIgnored private let backend: (any SocialBackend)?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var stopWatching: (@MainActor () -> Void)?
    @ObservationIgnored private var hasCard = false
    @ObservationIgnored private var hasFollowing = false
    @ObservationIgnored private var feedFor: (uids: Set<String>, at: Date)?
    @ObservationIgnored private var rankingsFor: Set<String>?

    private static let feedLength = 60, mostCompared = 50

    init(backend: (any SocialBackend)?) { self.backend = backend }

    // MARK: Signing in and out

    func signIn(_ uid: String) {
        guard let backend, self.uid != uid else { return }
        signOut()
        self.uid = uid
        state = .loading
        let mine = generation
        stopWatching = backend.watchFollowing(uid) { [weak self] found in
            guard let self, mine == self.generation else { return }
            following = Set(found.filter(\.value).keys)
            requested = Set(found.filter { !$0.value }.keys)
            hasFollowing = true
            // Someone no longer followed may be private: drop what was theirs now.
            posts?.removeAll { $0.uid != uid && !self.following.contains($0.uid) }
            rankings = rankings?.filter { self.following.contains($0.key) }
            settle()
        } onError: { [weak self] _ in
            guard let self, mine == self.generation else { return }
            // Listeners end on an error.
            stopWatching = nil
            hasFollowing = false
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
        guard hasCard, hasFollowing, let uid else { return }
        state = people[uid] == nil ? .needsUsername : .ready
    }

    func signOut() {
        generation += 1
        stopWatching?()
        stopWatching = nil
        hasCard = false
        hasFollowing = false
        feedFor = nil
        rankingsFor = nil
        uid = nil
        following = []
        requested = []
        people = [:]
        posts = nil
        feedFailed = false
        rankings = nil
        state = .signedOut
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
        if !force, let feedFor, feedFor.uids == uids, feedFor.at.timeIntervalSinceNow > -120, !feedFailed { return }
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
            for (uid, answer) in asked { found[uid] = try? await answer.value }
            guard mine == generation, following == uids else { return }
            rankings = found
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
}
