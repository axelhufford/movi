import FirebaseFirestore
import Foundation

/// The Firestore side of deleting an account. Mirrors src/account.mjs. Only ever
/// touches what belongs to `uid`; the rules allow nothing else. Blocks other people
/// made, and reports, aren't this account's to remove.
nonisolated struct FirestoreEraser: Sendable {
    let uid: String
    private static let batch = 200
    private static var db: Firestore { Firestore.firestore() }

    func isErased() async throws -> Bool {
        try await Self.db.collection("deleted").document(uid).getDocument(source: .server).exists
    }

    func sweep() async throws {
        let db = Self.db
        let mine: [Query] = [
            // Likes it gave, and likes on its posts (found even once the posts are gone).
            db.collectionGroup("likes").whereField("liker", isEqualTo: uid),
            db.collectionGroup("likes").whereField("owner", isEqualTo: uid),
            db.collection("activity").whereField("uid", isEqualTo: uid),
            db.collection("follows").whereField("follower", isEqualTo: uid),
            db.collection("follows").whereField("followee", isEqualTo: uid),
            db.collection("blocks").whereField("blocker", isEqualTo: uid),
            db.collection("profiles").document(uid).collection("backups"),
            db.collection("profiles").document(uid).collection("diary"),
            db.collection("notify").document(uid).collection("devices"),
        ]
        for query in mine {
            let paths = try await query.getDocuments(source: .server).documents.map(\.reference.path)
            for start in stride(from: 0, to: paths.count, by: Self.batch) {
                let part = Array(paths[start..<min(start + Self.batch, paths.count)])
                try await Self.transact { transaction in for path in part { transaction.deleteDocument(Self.db.document(path)) } }
            }
        }
    }

    /// In one commit, so there is never a mark beside rankings, or neither.
    func erase() async throws {
        let uid = uid
        try await Self.transact { transaction in
            let db = Self.db
            let mark = db.collection("deleted").document(uid), cardRef = db.collection("users").document(uid)
            guard try !transaction.getDocument(mark).exists else { return }
            let name = try transaction.getDocument(cardRef).get("username") as? String
            let held = try name.map { try transaction.getDocument(db.collection("usernames").document($0)) }
            transaction.setData(["at": FieldValue.serverTimestamp()], forDocument: mark)
            transaction.deleteDocument(db.collection("profiles").document(uid))
            transaction.deleteDocument(cardRef)
            transaction.deleteDocument(db.collection("notify").document(uid))
            if let held, held.exists, held.get("uid") as? String == uid { transaction.deleteDocument(held.reference) }
        }
    }

    /// A transaction fails without a connection; a plain write would wait in silence.
    private static func transact(_ block: @escaping @Sendable (Transaction) throws -> Void) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            db.runTransaction({ @Sendable transaction, errorPointer -> Any? in
                do {
                    try block(transaction)
                    return true
                } catch {
                    errorPointer?.pointee = error as NSError
                    return nil
                }
            }, completion: { @Sendable result, error in
                if result != nil { continuation.resume() } else { continuation.resume(throwing: error ?? CocoaError(.coderReadCorrupt)) }
            })
        }
    }
}
