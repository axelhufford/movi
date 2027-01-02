import FirebaseFirestore
import Foundation
import MoviCore

/// What following needs from the cloud; tests supply their own.
@MainActor protocol SocialBackend: AnyObject, Sendable {
    /// Calls back once everything has arrived, and on every change after.
    func watchConnections(_ uid: String, onChange: @escaping @MainActor (Connections) -> Void,
                          onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void
    func people(_ uids: [String]) async throws -> [Person]
    /// The newest posts by these people; only their public ones if asked, and none from
    /// before `since`.
    func posts(by uids: [String], publicOnly: Bool, limit: Int, since: Date?) async throws -> [Post]
    /// Someone's lists, or nil when this account may not see them.
    func rankings(_ uid: String) async throws -> Rankings?
    /// Who follows someone, or whom they follow; nil when this account may not see.
    func follows(of uid: String, _ side: FollowSide) async throws -> [String]?
    /// How many `follows` would return, without fetching them.
    func followCount(of uid: String, _ side: FollowSide) async throws -> Int?
    func search(_ text: String, limit: Int) async throws -> [Person]

    /// Throws `SocialError.refused` when the rules don't allow it.
    func follow(_ me: String, _ uid: String, pending: Bool) async throws
    /// Ends a follow or a request.
    func endFollow(by follower: String, of followee: String) async throws
    func approve(_ followers: [String], for me: String) async throws
    func isFree(_ username: String, for uid: String) async throws -> Bool
    /// Whose a username is, if anyone's.
    func owner(of username: String) async throws -> String?
    /// Claims a username and makes the account's card, and an empty profile for a new
    /// account. Says whether it made the profile. Throws `SocialError.taken`.
    /// `choice` is who may see the account, if they were asked: true for private, nil if
    /// not. The profile, the card and the posts so far change in that same save, so a
    /// private account is never public after it. `isPrivate` is for a new profile.
    func claim(_ username: String, for uid: String, name: String, photo: String?, isPrivate: Bool, choice: Bool?) async throws -> Bool
    func rename(_ uid: String, _ name: String, username: String) async throws
    /// Gives a card from before name search its search keys.
    func keepSearchable(_ uid: String) async throws
    /// Blocks someone, and ends any follow or request between the two.
    func block(_ me: String, _ uid: String, ending: [Follow]) async throws
    func unblock(_ me: String, _ uid: String) async throws
    /// `post` is the review reported, when it's one.
    func report(_ me: String, _ uid: String, _ reason: ReportReason, details: String, post: String?) async throws
    /// Public people with any of these favorites.
    func sharing(_ top: [String], limit: Int) async throws -> [Person]
    /// The cards made most recently, newest first.
    func newest(limit: Int) async throws -> [Person]
    /// Who may see older posts follows the account's privacy.
    func matchPosts(of uid: String, isPrivate: Bool) async throws

    /// Who liked a post.
    func likes(on post: String) async throws -> [Like]
    func like(_ me: String, _ post: Post) async throws
    func unlike(_ me: String, _ post: String) async throws
    /// The newest likes on this account's posts, each with its post. Likes on posts
    /// that have since gone are left out.
    func likesOnMine(_ me: String, limit: Int) async throws -> [ReceivedLike]
    /// Takes away any likes either of the two gave the other.
    func clearLikes(between me: String, and uid: String) async throws

    /// Reviews of a title: everyone's public ones, and those of these people (this
    /// account, and private people it follows), one query each as the rules ask.
    func reviews(of title: TitleID, isTV: Bool, by uids: [String]) async throws -> [Post]
    /// This account's review of a title, if it wrote one.
    func myReview(_ me: String, of title: TitleID, isTV: Bool) async throws -> Post?
    /// Writes a new review, or rewords this account's.
    func saveReview(_ me: String, _ title: Title, isTV: Bool, _ review: Review, isNew: Bool, isPrivate: Bool, name: String, photo: String?) async throws
    /// Deletes a review with its likes, which would otherwise come back on a new one.
    func deleteReview(_ post: String) async throws
    /// This account's reviews, as far as keeping their ranks current goes.
    func myReviews(_ me: String) async throws -> [MyReview]
    /// Sets the rank on some of this account's reviews, without marking them edited.
    func moveRanks(_ changes: [ReviewRank]) async throws

    /// Someone's diary, newest day first.
    /// Throws `SocialError.refused` when this account may not see it.
    func diary(of uid: String, limit: Int) async throws -> [DiaryEntry]
    /// An id for a new watch, known before it's sent.
    func newWatchID(_ me: String) -> String
    func logWatch(_ me: String, _ entry: DiaryEntry) async throws
    func changeWatch(_ me: String, _ id: String, day: String, rewatch: Bool) async throws
    func deleteWatch(_ me: String, _ id: String) async throws
}

/// Someone's like on one of this account's posts.
nonisolated struct ReceivedLike: Equatable, Sendable {
    let liker: String
    let post: Post
    let at: Date
}

nonisolated enum FollowSide: Hashable, Sendable { case followers, following }
nonisolated struct Follow: Equatable, Sendable { let follower, followee: String }

/// What the rules accept.
nonisolated enum ReportReason: String, CaseIterable, Identifiable, Sendable {
    case review, name, photo, titles, harassment, other
    var id: Self { self }
    /// What to choose from: a review only when one is being reported.
    static func offered(forReview: Bool) -> [Self] { forReview ? allCases : allCases.filter { $0 != .review } }
    var text: String {
        switch self {
        case .review: "What this review says"
        case .name: "Their name or username"
        case .photo: "Their photo"
        case .titles: "Titles they added"
        case .harassment: "Harassment"
        case .other: "Something else"
        }
    }
}

nonisolated enum SocialError: Error { case taken, refused }

/// Who the signed-in account is connected to.
nonisolated struct Connections: Equatable, Sendable {
    var following: Set<String> = []
    var requested: Set<String> = []
    /// With when they followed, or asked to.
    var followers: [String: Date] = [:]
    var requests: [String: Date] = [:]
    var blocked: Set<String> = []
}

nonisolated struct Rankings: Equatable, Sendable {
    var movies: [Title] = []
    var tvShows: [Title] = []
    var watchlistCount = 0
    var tvWatchlistCount = 0

    init(movies: [Title] = [], tvShows: [Title] = []) {
        self.movies = movies
        self.tvShows = tvShows
    }

    init(_ library: Library) {
        movies = library.movies
        tvShows = library.tvShows
        watchlistCount = library.watchlist.count
        tvWatchlistCount = library.tvWatchlist.count
    }
}

/// Mirrors src/social.mjs. The rules decide what is allowed; this only asks. Always
/// the server, so nothing shows that has since been hidden.
final class FirestoreSocial: SocialBackend {
    private nonisolated static let mostPeople = 200
    private nonisolated static var db: Firestore { Firestore.firestore() }

    // MARK: Reading

    func watchConnections(_ uid: String, onChange: @escaping @MainActor (Connections) -> Void,
                          onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        final class Progress { var connections = Connections(); var arrived: Set<String> = [] }
        let progress = Progress()
        func watch(_ name: String, _ query: Query, _ read: @escaping @MainActor (inout Connections, [QueryDocumentSnapshot]) -> Void) -> any ListenerRegistration {
            query.addSnapshotListener(includeMetadataChanges: true) { snapshot, error in
                MainActor.assumeIsolated {
                    if let error { return onError(error) }
                    guard let snapshot, !snapshot.metadata.isFromCache else { return }
                    read(&progress.connections, snapshot.documents)
                    progress.arrived.insert(name)
                    if progress.arrived.count == 3 { onChange(progress.connections) }
                }
            }
        }
        func split(_ documents: [QueryDocumentSnapshot], _ other: String) -> (active: [String: Date], pending: [String: Date]) {
            var active: [String: Date] = [:], pending: [String: Date] = [:]
            for document in documents {
                let fields = document.data(with: .estimate)
                guard let uid = fields[other] as? String else { continue }
                let when = (fields["createdAt"] as? Timestamp)?.dateValue() ?? .distantPast
                if fields["status"] as? String == "active" { active[uid] = when } else { pending[uid] = when }
            }
            return (active, pending)
        }
        let follows = Self.db.collection("follows")
        let listeners = [
            watch("out", follows.whereField("follower", isEqualTo: uid)) {
                let found = split($1, "followee")
                $0.following = Set(found.active.keys)
                $0.requested = Set(found.pending.keys)
            },
            watch("in", follows.whereField("followee", isEqualTo: uid)) {
                let found = split($1, "follower")
                $0.followers = found.active
                $0.requests = found.pending
            },
            watch("blocks", Self.db.collection("blocks").whereField("blocker", isEqualTo: uid)) {
                $0.blocked = Set($1.compactMap { $0.get("blocked") as? String })
            },
        ]
        return { listeners.forEach { $0.remove() } }
    }

    nonisolated func people(_ uids: [String]) async throws -> [Person] {
        try await withThrowingTaskGroup(of: [Person].self) { group in
            for start in stride(from: 0, to: uids.count, by: 30) {
                let part = Array(uids[start..<min(start + 30, uids.count)])
                group.addTask { try await Self.cards(Self.db.collection("users").whereField(FieldPath.documentID(), in: part)) }
            }
            return try await group.reduce(into: []) { $0 += $1 }
        }
    }

    private nonisolated static func cards(_ query: Query) async throws -> [Person] {
        try await query.getDocuments(source: .server).documents.compactMap { document in
            (try? document.data(as: StoredPerson.self))?.person(uid: document.documentID)
        }
    }

    nonisolated func posts(by uids: [String], publicOnly: Bool, limit: Int, since: Date?) async throws -> [Post] {
        var query = Self.db.collection("activity").whereField("uid", in: uids)
        if publicOnly { query = query.whereField("visibility", isEqualTo: "public") }
        query = query.order(by: "timestamp", descending: true)
        if let since { query = query.end(at: [Timestamp(date: since)]) }
        return try await Self.found(query.limit(to: limit))
    }

    private nonisolated static func found(_ query: Query) async throws -> [Post] {
        try await query.getDocuments(source: .server).documents.compactMap { document in
            (try? document.data(as: StoredPost.self))?.post(id: document.documentID)
        }
    }

    nonisolated func rankings(_ uid: String) async throws -> Rankings? {
        do {
            let found = try await Self.db.collection("profiles").document(uid).getDocument(source: .server)
            return try FirestoreBackend.read(found).map { profile in
                var rankings = Rankings(profile.library)
                rankings.movies = rankings.movies.map(shownToOthers)
                rankings.tvShows = rankings.tvShows.map(shownToOthers)
                return rankings
            }
        } catch where Self.isRefusal(error) {
            return nil
        }
    }

    private nonisolated static func follows(_ uid: String, _ side: FollowSide) -> Query {
        db.collection("follows").whereField(side == .followers ? "followee" : "follower", isEqualTo: uid).whereField("status", isEqualTo: "active")
            .limit(to: mostPeople)
    }

    nonisolated func follows(of uid: String, _ side: FollowSide) async throws -> [String]? {
        do {
            let found = try await Self.follows(uid, side).getDocuments(source: .server)
            return found.documents.compactMap { $0.get(side == .followers ? "follower" : "followee") as? String }
        } catch where Self.isRefusal(error) {
            return nil
        }
    }

    nonisolated func followCount(of uid: String, _ side: FollowSide) async throws -> Int? {
        do {
            return try await Self.follows(uid, side).count.getAggregation(source: .server).count.intValue
        } catch where Self.isRefusal(error) {
            return nil
        }
    }

    /// Cards whose username or whole name starts with `text`, and cards with a word
    /// of the name or username starting with its longest word. Each once, unsorted.
    nonisolated func search(_ text: String, limit: Int) async throws -> [Person] {
        func starting(_ field: String) -> Query {
            Self.db.collection("users").whereField(field, isGreaterThanOrEqualTo: text).whereField(field, isLessThan: text + "\u{F8FF}").limit(to: limit)
        }
        async let byUsername = Self.cards(starting("username"))
        async let byName = Self.cards(starting("nameLower"))
        async let byWord = Self.byWord(text, limit: limit * 3)
        var seen = Set<String>()
        return try await (byUsername + byName + byWord).filter { seen.insert($0.uid).inserted }
    }

    /// Cards from before name search have no keys yet; the other two queries still find those.
    private nonisolated static func byWord(_ text: String, limit: Int) async -> [Person] {
        guard let key = searchKey(text) else { return [] }
        return (try? await cards(db.collection("users").whereField("nameKeys", arrayContains: key).limit(to: limit))) ?? []
    }

    nonisolated func newest(limit: Int) async throws -> [Person] {
        try await Self.cards(Self.db.collection("users").order(by: "createdAt", descending: true).limit(to: limit))
    }

    nonisolated func sharing(_ top: [String], limit: Int) async throws -> [Person] {
        try await Self.cards(Self.db.collection("users").whereField("isPrivate", isEqualTo: false)
            .whereField("top", arrayContainsAny: Array(top.prefix(30))).limit(to: limit))
    }

    // MARK: Writing

    /// A change to one document. Sent as a transaction: those fail without a
    /// connection, where a plain write would wait in silence and go out later.
    private enum Change: Sendable {
        case follow(String, String, status: String)
        case approve(String, String)
        case endFollow(String, String)
        case visibility(String, String)
        case rename(String, String, username: String)
        case block(String, String)
        case unblock(String, String)
        case report(String, String, String, String, post: String?)
        case like(String, post: String, owner: String)
        case delete(path: String)
    }

    private nonisolated static func send(_ changes: [Change]) async throws {
        try await transact { transaction in
            for change in changes {
                switch change {
                case .follow(let follower, let followee, let status):
                    transaction.setData(["follower": follower, "followee": followee, "status": status, "createdAt": FieldValue.serverTimestamp()],
                                        forDocument: db.collection("follows").document("\(follower)_\(followee)"))
                case .approve(let follower, let followee):
                    transaction.updateData(["status": "active"], forDocument: db.collection("follows").document("\(follower)_\(followee)"))
                case .endFollow(let follower, let followee):
                    transaction.deleteDocument(db.collection("follows").document("\(follower)_\(followee)"))
                case .visibility(let post, let visibility):
                    transaction.updateData(["visibility": visibility], forDocument: db.collection("activity").document(post))
                case .rename(let uid, let name, let username):
                    transaction.updateData(["displayName": name, "nameLower": name.lowercased(), "nameKeys": nameKeys(displayName: name, username: username)],
                                           forDocument: db.collection("users").document(uid))
                case .block(let me, let uid):
                    transaction.setData(["blocker": me, "blocked": uid, "createdAt": FieldValue.serverTimestamp()], forDocument: db.collection("blocks").document("\(me)_\(uid)"))
                case .unblock(let me, let uid):
                    transaction.deleteDocument(db.collection("blocks").document("\(me)_\(uid)"))
                case .report(let me, let uid, let reason, let details, let post):
                    var fields: [String: Any] = ["reporter": me, "reported": uid, "reason": reason, "details": details, "createdAt": FieldValue.serverTimestamp()]
                    if let post { fields["post"] = post }
                    transaction.setData(fields, forDocument: db.collection("reports").document())
                case .like(let me, let post, let owner):
                    transaction.setData(["liker": me, "owner": owner, "createdAt": FieldValue.serverTimestamp()],
                                        forDocument: db.collection("activity").document(post).collection("likes").document(me))
                case .delete(let path):
                    transaction.deleteDocument(db.document(path))
                }
            }
            return true
        }
    }

    /// Firestore runs the block on a thread of its own.
    @discardableResult
    nonisolated static func transact(_ block: @escaping @Sendable (Transaction) throws -> Bool) async throws -> Bool {
        do {
            return try await withCheckedThrowingContinuation { continuation in
                db.runTransaction({ @Sendable transaction, errorPointer -> Any? in
                    do { return try block(transaction) } catch {
                        errorPointer?.pointee = error as NSError
                        return nil
                    }
                }, completion: { @Sendable result, error in
                    if let result = result as? Bool { continuation.resume(returning: result) }
                    else { continuation.resume(throwing: error ?? CocoaError(.coderReadCorrupt)) }
                })
            }
        } catch where isRefusal(error) {
            throw SocialError.refused
        } catch let error as NSError where error.domain == takenDomain {
            throw SocialError.taken
        }
    }

    private nonisolated static let takenDomain = "movi.taken"

    private nonisolated static func isRefusal(_ error: any Error) -> Bool {
        let error = error as NSError
        return error.domain == FirestoreErrorDomain && error.code == FirestoreErrorCode.permissionDenied.rawValue
    }

    nonisolated func follow(_ me: String, _ uid: String, pending: Bool) async throws {
        try await Self.send([.follow(me, uid, status: pending ? "pending" : "active")])
    }

    nonisolated func endFollow(by follower: String, of followee: String) async throws { try await Self.send([.endFollow(follower, followee)]) }

    nonisolated func approve(_ followers: [String], for me: String) async throws {
        for start in stride(from: 0, to: followers.count, by: 400) {
            try await Self.send(followers[start..<min(start + 400, followers.count)].map { .approve($0, me) })
        }
    }

    nonisolated func rename(_ uid: String, _ name: String, username: String) async throws { try await Self.send([.rename(uid, name, username: username)]) }

    /// Writes only when the keys are missing or out of date.
    nonisolated func keepSearchable(_ uid: String) async throws {
        _ = try await Self.transact { transaction in
            let card = try transaction.getDocument(Self.db.collection("users").document(uid))
            guard let name = card.get("displayName") as? String, let username = card.get("username") as? String else { return false }
            let keys = nameKeys(displayName: name, username: username)
            guard card.get("nameKeys") as? [String] != keys else { return false }
            transaction.updateData(["nameKeys": keys], forDocument: card.reference)
            return true
        }
    }

    nonisolated func block(_ me: String, _ uid: String, ending: [Follow]) async throws {
        try await Self.send([.block(me, uid)] + ending.map { .endFollow($0.follower, $0.followee) })
    }

    nonisolated func unblock(_ me: String, _ uid: String) async throws { try await Self.send([.unblock(me, uid)]) }

    nonisolated func report(_ me: String, _ uid: String, _ reason: ReportReason, details: String, post: String?) async throws {
        try await Self.send([.report(me, uid, reason.rawValue, details, post: post)])
    }

    nonisolated func matchPosts(of uid: String, isPrivate: Bool) async throws {
        while true {
            let wrong = try await Self.db.collection("activity").whereField("uid", isEqualTo: uid)
                .whereField("visibility", isEqualTo: isPrivate ? "public" : "followers").limit(to: 200).getDocuments(source: .server)
            if wrong.isEmpty { return }
            try await Self.send(wrong.documents.map { .visibility($0.documentID, isPrivate ? "followers" : "public") })
        }
    }

    // MARK: Likes

    /// One per person, at activity/{post}/likes/{liker}. The rules check the rest.
    private nonisolated static func likedAt(_ document: QueryDocumentSnapshot) -> Date {
        (document.data(with: .estimate)["createdAt"] as? Timestamp)?.dateValue() ?? .distantPast
    }

    nonisolated func likes(on post: String) async throws -> [Like] {
        try await Self.db.collection("activity").document(post).collection("likes").getDocuments(source: .server).documents
            .map { Like(liker: $0.documentID, at: Self.likedAt($0)) }
    }

    nonisolated func like(_ me: String, _ post: Post) async throws { try await Self.send([.like(me, post: post.id, owner: post.uid)]) }

    nonisolated func unlike(_ me: String, _ post: String) async throws { try await Self.send([.delete(path: "activity/\(post)/likes/\(me)")]) }

    nonisolated func likesOnMine(_ me: String, limit: Int) async throws -> [ReceivedLike] {
        let found = try await Self.db.collectionGroup("likes").whereField("owner", isEqualTo: me)
            .order(by: "createdAt", descending: true).limit(to: limit).getDocuments(source: .server).documents
        let ids = Set(found.compactMap { $0.reference.parent.parent?.documentID })
        let posts = await withTaskGroup(of: (String, Post?).self) { group in
            for id in ids {
                group.addTask {
                    let document = try? await Self.db.collection("activity").document(id).getDocument(source: .server)
                    return (id, (try? document?.data(as: StoredPost.self))?.post(id: id))
                }
            }
            return await group.reduce(into: [String: Post]()) { $0[$1.0] = $1.1 }
        }
        return found.compactMap { document in
            guard let id = document.reference.parent.parent?.documentID, let post = posts[id], let liker = document.get("liker") as? String else { return nil }
            return ReceivedLike(liker: liker, post: post, at: Self.likedAt(document))
        }
    }

    nonisolated func clearLikes(between me: String, and uid: String) async throws {
        let likes = Self.db.collectionGroup("likes")
        async let theirs = likes.whereField("owner", isEqualTo: me).whereField("liker", isEqualTo: uid).getDocuments(source: .server)
        async let mine = likes.whereField("liker", isEqualTo: me).whereField("owner", isEqualTo: uid).getDocuments(source: .server)
        let paths = try await (theirs.documents + mine.documents).map(\.reference.path)
        for start in stride(from: 0, to: paths.count, by: 400) {
            try await Self.send(paths[start..<min(start + 400, paths.count)].map { .delete(path: $0) })
        }
    }

    // MARK: Reviews

    /// A review is a post of type "review" at reviewID(...), so likes, privacy and
    /// deleting an account already cover it.
    private nonisolated static func stored(_ id: TitleID) -> Any {
        switch id {
        case .tmdb(let number): number
        case .custom(let string): string
        }
    }

    private nonisolated static func reviews(of title: TitleID, isTV: Bool) -> Query {
        db.collection("activity").whereField("type", isEqualTo: "review").whereField("movie.id", isEqualTo: stored(title))
            .whereField("isTV", isEqualTo: isTV)
    }

    nonisolated func reviews(of title: TitleID, isTV: Bool, by uids: [String]) async throws -> [Post] {
        let of = Self.reviews(of: title, isTV: isTV)
        async let open = Self.found(of.whereField("visibility", isEqualTo: "public").limit(to: 100))
        let closed = await withTaskGroup(of: [Post].self) { group in
            // One person may have just gone private or blocked this account; keep the rest.
            for uid in uids { group.addTask { (try? await Self.found(of.whereField("uid", isEqualTo: uid))) ?? [] } }
            return await group.reduce(into: []) { $0 += $1 }
        }
        return try await open + closed
    }

    /// Asked for rather than opened by its id: the rules refuse one that isn't there.
    nonisolated func myReview(_ me: String, of title: TitleID, isTV: Bool) async throws -> Post? {
        try await Self.found(Self.reviews(of: title, isTV: isTV).whereField("uid", isEqualTo: me).limit(to: 1)).first
    }

    nonisolated func saveReview(_ me: String, _ title: Title, isTV: Bool, _ review: Review, isNew: Bool, isPrivate: Bool, name: String, photo: String?) async throws {
        try await Self.transact { transaction in
            let ref = Self.db.collection("activity").document(reviewID(uid: me, title: title.id, isTV: isTV))
            var fields: [String: Any] = ["displayName": name, "photoURL": photo.map { $0 as Any } ?? NSNull(), "text": review.text, "spoilers": review.spoilers,
                                         "rank": review.rank.map { $0 as Any } ?? NSNull()]
            if isNew {
                fields.merge(["uid": me, "timestamp": FieldValue.serverTimestamp(), "type": "review",
                              "movie": ["id": Self.stored(title.id), "title": title.title, "poster": title.poster.map { $0 as Any } ?? NSNull()] as [String: Any],
                              "count": NSNull(), "isTV": isTV, "visibility": isPrivate ? "followers" : "public"]) { a, _ in a }
                transaction.setData(fields, forDocument: ref)
            } else {
                fields["editedAt"] = FieldValue.serverTimestamp()
                transaction.updateData(fields, forDocument: ref)
            }
            return true
        }
    }

    nonisolated func deleteReview(_ post: String) async throws {
        let likes = try await Self.db.collection("activity").document(post).collection("likes").getDocuments(source: .server).documents
        try await Self.send(likes.map { .delete(path: $0.reference.path) } + [.delete(path: "activity/\(post)")])
    }

    nonisolated func myReviews(_ me: String) async throws -> [MyReview] {
        let found = try await Self.db.collection("activity").whereField("uid", isEqualTo: me).whereField("type", isEqualTo: "review")
            .getDocuments(source: .server)
        return found.documents.compactMap { document in
            guard let post = (try? document.data(as: StoredPost.self))?.post(id: document.documentID),
                  case .review(let title, let review) = post.event else { return nil }
            return MyReview(id: post.id, title: title.id, isTV: post.isTV, rank: review.rank)
        }
    }

    nonisolated func moveRanks(_ changes: [ReviewRank]) async throws {
        for start in stride(from: 0, to: changes.count, by: 400) {
            let batch = Self.db.batch()
            for change in changes[start..<min(start + 400, changes.count)] {
                batch.updateData(["rank": change.rank.map { $0 as Any } ?? NSNull()], forDocument: Self.db.collection("activity").document(change.id))
            }
            try await batch.commit()
        }
    }

    // MARK: Diary

    private nonisolated static func diary(_ uid: String) -> CollectionReference { db.collection("profiles").document(uid).collection("diary") }

    nonisolated func diary(of uid: String, limit: Int) async throws -> [DiaryEntry] {
        let found: QuerySnapshot
        do {
            found = try await Self.diary(uid).order(by: "day", descending: true).limit(to: limit).getDocuments(source: .server)
        } catch where Self.isRefusal(error) {
            throw SocialError.refused
        }
        return found.documents.compactMap { document in
            let data = document.data(with: .estimate)
            let id: TitleID? = (data["titleId"] as? NSNumber).map { .tmdb($0.intValue) } ?? (data["titleId"] as? String).map { .custom($0) }
            guard let id, let name = data["title"] as? String, let day = data["day"] as? String else { return nil }
            return DiaryEntry(id: document.documentID, title: Title(id: id, title: name, year: data["year"] as? String ?? "", poster: data["poster"] as? String),
                              isTV: data["isTV"] as? Bool ?? false, day: day, rewatch: data["rewatch"] as? Bool ?? false,
                              at: (data["at"] as? Timestamp)?.dateValue() ?? .now)
        }
    }

    nonisolated func newWatchID(_ me: String) -> String { Self.diary(me).document().documentID }

    nonisolated func logWatch(_ me: String, _ entry: DiaryEntry) async throws {
        try await Self.transact { transaction in
            transaction.setData([
                "titleId": Self.stored(entry.title.id), "isTV": entry.isTV, "title": entry.title.title,
                "poster": entry.title.poster.map { $0 as Any } ?? NSNull(), "year": entry.title.year,
                "day": entry.day, "rewatch": entry.rewatch, "at": FieldValue.serverTimestamp(),
            ], forDocument: Self.diary(me).document(entry.id))
            return true
        }
    }

    nonisolated func changeWatch(_ me: String, _ id: String, day: String, rewatch: Bool) async throws {
        try await Self.transact { transaction in
            transaction.updateData(["day": day, "rewatch": rewatch], forDocument: Self.diary(me).document(id))
            return true
        }
    }

    nonisolated func deleteWatch(_ me: String, _ id: String) async throws {
        try await Self.transact { transaction in
            transaction.deleteDocument(Self.diary(me).document(id))
            return true
        }
    }

    nonisolated func owner(of username: String) async throws -> String? {
        try await Self.db.collection("usernames").document(username).getDocument(source: .server).get("uid") as? String
    }

    nonisolated func isFree(_ username: String, for uid: String) async throws -> Bool {
        let found = try await Self.db.collection("usernames").document(username).getDocument(source: .server)
        return !found.exists || found.get("uid") as? String == uid
    }

    nonisolated func claim(_ username: String, for uid: String, name: String, photo: String?, isPrivate: Bool, choice: Bool?) async throws -> Bool {
        let shownToAll = choice == true
            ? try await Self.db.collection("activity").whereField("uid", isEqualTo: uid).whereField("visibility", isEqualTo: "public")
                .limit(to: 200).getDocuments(source: .server).documents.map(\.documentID) : []
        return try await Self.transact { transaction in
            let db = Self.db, usernames = db.collection("usernames")
            let cardRef = db.collection("users").document(uid), profileRef = db.collection("profiles").document(uid)
            let taken = try transaction.getDocument(usernames.document(username))
            let card = try transaction.getDocument(cardRef), found = try transaction.getDocument(profileRef)
            if taken.exists && taken.get("uid") as? String != uid { throw NSError(domain: Self.takenDomain, code: 1) }
            let profile = try FirestoreBackend.read(found)
            var library = profile?.library ?? Library()
            // Unless they chose just now, a profile already there says whether it is private.
            let before = library.isPrivate
            library.isPrivate = choice ?? (profile == nil ? isPrivate : before)
            if let profile {
                if library.isPrivate != before {
                    transaction.setData(["isPrivate": library.isPrivate, "rev": profile.rev + 1, "updatedAt": FieldValue.serverTimestamp()],
                                        forDocument: profileRef, merge: true)
                }
            } else {
                var fields = FirestoreBackend.fields(library)
                fields["displayName"] = name
                fields["photoURL"] = photo ?? NSNull()
                fields["rev"] = 1
                fields["removed"] = [String: Any]()
                fields["updatedAt"] = FieldValue.serverTimestamp()
                transaction.setData(fields, forDocument: profileRef)
            }
            for post in shownToAll { transaction.updateData(["visibility": "followers"], forDocument: db.collection("activity").document(post)) }
            if !taken.exists { transaction.setData(["uid": uid], forDocument: usernames.document(username)) }
            let shown = CardFields(library)
            transaction.setData(["username": username, "displayName": name, "nameLower": name.lowercased(),
                                 "nameKeys": nameKeys(displayName: name, username: username), "photoURL": photo ?? NSNull(),
                                 "isPrivate": shown.isPrivate, "movieCount": shown.movieCount, "tvShowCount": shown.tvShowCount, "top": shown.top,
                                 "createdAt": card.get("createdAt") as? Timestamp ?? FieldValue.serverTimestamp()], forDocument: cardRef)
            if let old = card.get("username") as? String, old != username { transaction.deleteDocument(usernames.document(old)) }
            return profile == nil
        }
    }
}
