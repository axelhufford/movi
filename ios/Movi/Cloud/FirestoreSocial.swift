import FirebaseFirestore
import Foundation
import MoviCore

/// What the feed needs from the cloud; tests supply their own. Reading only.
@MainActor protocol SocialBackend: AnyObject, Sendable {
    /// Who this account follows: true once approved, false while waiting.
    func watchFollowing(_ uid: String, onChange: @escaping @MainActor ([String: Bool]) -> Void,
                        onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void
    func people(_ uids: [String]) async throws -> [Person]
    /// The newest posts by these people; only their public ones if asked.
    func posts(by uids: [String], publicOnly: Bool, limit: Int) async throws -> [Post]
    /// Someone's lists, or nil when this account may not see them.
    func rankings(_ uid: String) async throws -> Rankings?
}

nonisolated struct Rankings: Equatable, Sendable {
    var movies: [Title] = []
    var tvShows: [Title] = []
}

/// Mirrors the reading half of src/social.mjs. The rules decide what is allowed;
/// this only asks. Always the server, so nothing shows that has since been hidden.
final class FirestoreSocial: SocialBackend {
    func watchFollowing(_ uid: String, onChange: @escaping @MainActor ([String: Bool]) -> Void,
                        onError: @escaping @MainActor (any Error) -> Void) -> @MainActor () -> Void {
        let listener = Firestore.firestore().collection("follows").whereField("follower", isEqualTo: uid)
            .addSnapshotListener(includeMetadataChanges: true) { snapshot, error in
                MainActor.assumeIsolated {
                    if let error { return onError(error) }
                    guard let snapshot, !snapshot.metadata.isFromCache else { return }
                    var following: [String: Bool] = [:]
                    for document in snapshot.documents {
                        if let followee = document.get("followee") as? String { following[followee] = document.get("status") as? String == "active" }
                    }
                    onChange(following)
                }
            }
        return { listener.remove() }
    }

    nonisolated func people(_ uids: [String]) async throws -> [Person] {
        try await withThrowingTaskGroup(of: [Person].self) { group in
            for start in stride(from: 0, to: uids.count, by: 30) {
                let part = Array(uids[start..<min(start + 30, uids.count)])
                group.addTask {
                    let found = try await Firestore.firestore().collection("users").whereField(FieldPath.documentID(), in: part).getDocuments(source: .server)
                    return found.documents.compactMap { document in (try? document.data(as: StoredPerson.self))?.person(uid: document.documentID) }
                }
            }
            return try await group.reduce(into: []) { $0 += $1 }
        }
    }

    nonisolated func posts(by uids: [String], publicOnly: Bool, limit: Int) async throws -> [Post] {
        var query = Firestore.firestore().collection("activity").whereField("uid", in: uids)
        if publicOnly { query = query.whereField("visibility", isEqualTo: "public") }
        let found = try await query.order(by: "timestamp", descending: true).limit(to: limit).getDocuments(source: .server)
        return found.documents.compactMap { document in (try? document.data(as: StoredPost.self))?.post(id: document.documentID) }
    }

    nonisolated func rankings(_ uid: String) async throws -> Rankings? {
        do {
            let found = try await Firestore.firestore().collection("profiles").document(uid).getDocument(source: .server)
            return try FirestoreBackend.read(found).map { Rankings(movies: $0.library.movies, tvShows: $0.library.tvShows) }
        } catch let error as NSError where error.domain == FirestoreErrorDomain && error.code == FirestoreErrorCode.permissionDenied.rawValue {
            return nil
        }
    }
}
