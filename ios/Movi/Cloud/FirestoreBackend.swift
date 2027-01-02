import FirebaseFirestore
import Foundation
import MoviCore

/// The Firestore side of the sync engine. Mirrors src/cloud.mjs on the website.
final class FirestoreBackend: SyncBackend {
    /// Who a save is by, and whether their public card should be kept in step.
    nonisolated struct Identity: Sendable {
        var displayName = "Anonymous"
        var photoURL: String?
        /// Nil until it is known, which takes a connection. Until then `displayName` may
        /// not be the one they chose, so it mustn't be written over that.
        var hasCard: Bool?
    }
    var identity = Identity()

    private let db = Firestore.firestore()
    private nonisolated static let keepBackups = 30, maxRemoved = 5000

    private func profile(_ uid: String) -> DocumentReference { db.collection("profiles").document(uid) }

    func watch(_ uid: String, onProfile: @escaping @MainActor (CloudProfile?) -> Void,
               onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        let listener = profile(uid).addSnapshotListener(includeMetadataChanges: true) { snapshot, error in
            MainActor.assumeIsolated {
                if let error { return onError(error) }
                // Only what the server has confirmed. A cached "no profile" while offline
                // must never be mistaken for an account with nothing in it.
                guard let snapshot, !snapshot.metadata.isFromCache, !snapshot.metadata.hasPendingWrites else { return }
                do { onProfile(try Self.read(snapshot)) } catch { onError(error) }
            }
        }
        return { listener.remove() }
    }

    func transact(_ uid: String, decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome {
        guard identity.hasCard != false else { return try await Self.run(uid, identity, withCard: false, decide) }
        do {
            return try await Self.run(uid, identity, withCard: true, decide)
        } catch let error as NSError where error.domain == FirestoreErrorDomain && error.code == FirestoreErrorCode.permissionDenied.rawValue {
            // Never let a card that can't be written hold up someone's rankings. (It may
            // also have been another device saving first; either way, go again.)
            return try await Self.run(uid, identity, withCard: false, decide)
        }
    }

    /// Firestore runs the block on a thread of its own, so nothing here belongs to
    /// the main actor.
    private nonisolated static func run(_ uid: String, _ identity: Identity, withCard: Bool,
                                        _ decide: @escaping @Sendable (CloudProfile?) -> SyncOutcome) async throws -> SyncOutcome {
        try await withCheckedThrowingContinuation { continuation in
            let db = Firestore.firestore()
            let profile = db.collection("profiles").document(uid)
            let cardRef = db.collection("users").document(uid)
            db.runTransaction({ @Sendable transaction, errorPointer -> Any? in
                do {
                    let found = try transaction.getDocument(profile)
                    let card = withCard ? try transaction.getDocument(cardRef) : nil
                    let outcome = decide(try read(found))
                    guard outcome.writes else { return outcome }
                    var fields = fields(outcome.merged)
                    fields["rev"] = outcome.rev
                    fields["removed"] = removed(outcome.merged.removed)
                    if identity.hasCard != nil || outcome.created {
                        fields["displayName"] = identity.displayName
                        fields["photoURL"] = identity.photoURL ?? NSNull()
                    }
                    fields["updatedAt"] = FieldValue.serverTimestamp()
                    transaction.setData(fields, forDocument: profile, merge: true)
                    if let card, card.exists {
                        let next = CardFields(outcome.merged)
                        // Search keys too, so cards from before name search can be found by any word.
                        let keys = nameKeys(displayName: card.get("displayName") as? String ?? "", username: card.get("username") as? String ?? "")
                        transaction.setData(["isPrivate": next.isPrivate, "movieCount": next.movieCount, "tvShowCount": next.tvShowCount,
                                             "top": next.top, "nameKeys": keys, "photoURL": identity.photoURL ?? NSNull()], forDocument: cardRef, merge: true)
                    }
                    return outcome
                } catch {
                    errorPointer?.pointee = error as NSError
                    return nil
                }
            }, completion: { @Sendable result, error in
                if let outcome = result as? SyncOutcome { continuation.resume(returning: outcome) }
                else { continuation.resume(throwing: error ?? CocoaError(.coderReadCorrupt)) }
            })
        }
    }

    /// Labels are dates, or dates with a time, so they sort oldest first.
    func backup(_ uid: String, library: Library, label: String) async throws {
        let backups = profile(uid).collection("backups")
        if try await !backups.document(label).getDocument(source: .server).exists {
            var fields = Self.fields(library)
            fields["savedAt"] = FieldValue.serverTimestamp()
            try await backups.document(label).setData(fields)
        }
        // Counted rather than fetched: each one is a whole copy of the lists.
        let extra = try await backups.count.getAggregation(source: .server).count.intValue - Self.keepBackups
        guard extra > 0 else { return }
        let oldest = try await backups.order(by: FieldPath.documentID()).limit(to: extra).getDocuments(source: .server)
        guard let newest = oldest.documents.last else { return }
        // Another device may have taken some away since the count, and these would then
        // reach into the ones to keep. Only ones with enough newer than them may go, and
        // once that is so it stays so.
        let newer = try await backups.whereField(FieldPath.documentID(), isGreaterThan: newest.documentID).count.getAggregation(source: .server).count.intValue
        guard newer >= Self.keepBackups else { return }
        for old in oldest.documents { try await old.reference.delete() }
    }

    /// The copies kept of this account's lists, newest first. One that can't be read is
    /// left out rather than failing the rest. Labels start with a day in UTC.
    func backups(_ uid: String, since label: String? = nil) async throws -> [Backup] {
        let all = profile(uid).collection("backups")
        let found = try await (label.map { all.whereField(FieldPath.documentID(), isGreaterThanOrEqualTo: $0) } ?? all).getDocuments(source: .server)
        return found.documents.compactMap { document in
            (try? document.data(as: Library.self)).map {
                Backup(label: document.documentID, library: $0, savedAt: (document.get("savedAt") as? Timestamp)?.dateValue())
            }
        }
        .sorted { $0.label > $1.label }
    }

    func post(_ announcement: Announcement, by uid: String, isPrivate: Bool) async throws {
        var event: [String: Any] = [
            "uid": uid, "displayName": identity.displayName, "photoURL": identity.photoURL ?? NSNull(),
            "visibility": isPrivate ? "followers" : "public", "timestamp": FieldValue.serverTimestamp(),
            "movie": NSNull(), "rank": NSNull(), "count": NSNull(),
        ]
        switch announcement {
        case .joined: event["type"] = "joined"
        case .milestone(let count):
            event["type"] = "milestone"
            event["count"] = count
        case .topTen(let isTV):
            event["type"] = "top10"
            if isTV { event["isTV"] = true }
        case .ranked(let title, let rank, let isTV):
            event["type"] = "ranked"
            event["rank"] = rank
            event["movie"] = ["id": Self.value(title.id), "title": title.title, "poster": title.poster ?? NSNull()] as [String: Any]
            if isTV { event["isTV"] = true }
        }
        try await db.collection("activity").addDocument(data: event)
    }

    // MARK: Reading and writing

    /// Nil only when there really is no profile. One that can't be read throws:
    /// taking it for empty is how lists get lost.
    nonisolated static func read(_ snapshot: DocumentSnapshot) throws -> CloudProfile? {
        guard snapshot.exists else { return nil }
        struct Rev: Decodable { let rev: Int? }
        return CloudProfile(library: try snapshot.data(as: Library.self), rev: try snapshot.data(as: Rev.self).rev ?? 0)
    }

    private nonisolated static func value(_ id: TitleID) -> Any {
        switch id {
        case .tmdb(let number): number
        case .custom(let string): string
        }
    }

    nonisolated static func fields(_ library: Library) -> [String: Any] {
        func titles(_ list: [Title]) -> [[String: Any]] {
            list.map { ["id": value($0.id), "title": $0.title, "year": $0.year, "genre": $0.genre, "poster": $0.poster ?? NSNull(), "rating": $0.rating ?? NSNull()] }
        }
        return [
            "movies": titles(library.movies), "movieCount": library.movies.count,
            "tvShows": titles(library.tvShows), "tvShowCount": library.tvShows.count,
            "watchlist": titles(library.watchlist), "watchlistCount": library.watchlist.count,
            "tvWatchlist": titles(library.tvWatchlist), "tvWatchlistCount": library.tvWatchlist.count,
            "isPrivate": library.isPrivate,
        ]
    }

    private nonisolated static func removed(_ removed: Library.Removals) -> [String: Any] {
        func ids(_ list: [TitleID]) -> [String] { list.suffix(maxRemoved).map(\.description) }
        return ["movies": ids(removed.movies), "tvShows": ids(removed.tvShows), "watchlist": ids(removed.watchlist), "tvWatchlist": ids(removed.tvWatchlist)]
    }
}
