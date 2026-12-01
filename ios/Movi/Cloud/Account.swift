import FirebaseAuth
import FirebaseCore
import FirebaseFirestore
import Foundation
import GoogleSignIn
import MoviCore
import Network
import Observation
import UIKit

/// Who is signed in, and the store that syncs for them.
@Observable
final class Account {
    /// False when this build has no Firebase configuration.
    let isAvailable: Bool
    private(set) var uid: String?
    private(set) var name = ""
    private(set) var username: String?
    let store: LibraryStore
    let social: Social

    @ObservationIgnored private let backend: FirestoreBackend?
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var lastPost = Date.distantPast

    var canUseGoogle: Bool { isAvailable && FirebaseApp.app()?.options.clientID != nil }

    init() {
        isAvailable = FirebaseSetup.start()
        guard isAvailable else {
            backend = nil
            store = LibraryStore()
            social = Social(backend: nil)
            return
        }
        let backend = FirestoreBackend()
        self.backend = backend
        final class Link { weak var account: Account? }
        let link = Link()
        store = LibraryStore(backend: backend) { link.account?.announce($0) }
        social = Social(backend: FirestoreSocial())
        link.account = self
        _ = Auth.auth().addStateDidChangeListener { [weak self] _, user in
            MainActor.assumeIsolated { self?.changed(to: user) }
        }
        monitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in
                await self?.store.flush()
                if self?.social.state == .failed { self?.social.retry() }
            }
        }
        monitor.start(queue: .main)
    }

    private func changed(to user: User?) {
        guard uid != user?.uid else { return }
        uid = user?.uid
        name = user?.displayName ?? user?.email ?? ""
        username = nil
        backend?.identity = .init(displayName: user?.displayName ?? "Anonymous", photoURL: user?.photoURL?.absoluteString)
        guard let user else {
            social.signOut()
            return store.signOut()
        }
        store.signIn(user.uid)
        social.signIn(user.uid)
        Task { await loadCard(user.uid) }
    }

    /// The public card, if this account has picked a username.
    private func loadCard(_ uid: String) async {
        guard let card = try? await Firestore.firestore().collection("users").document(uid).getDocument(source: .server),
              card.exists, self.uid == uid else { return }
        username = card.get("username") as? String
        if let shown = card.get("displayName") as? String {
            name = shown
            backend?.identity.displayName = shown
        }
        backend?.identity.hasCard = true
    }

    /// The name Google or the website gave this account, to suggest one from.
    var suggestedName: String { backend?.identity.displayName ?? "" }

    /// Picks a username, or changes it and the name shown. `choice` is nil unless the
    /// person chose who can see their rankings just now: until then, the account's own
    /// setting may still be loading and must not be written over.
    /// Throws `SocialError.taken`.
    func claim(_ username: String, name: String, choice: Bool?) async throws {
        guard let uid, let backend else { throw URLError(.notConnectedToInternet) }
        let shown = name.trimmingCharacters(in: .whitespacesAndNewlines), isPrivate = choice ?? store.library.isPrivate
        let created = try await social.claim(username, name: shown, photo: backend.identity.photoURL, isPrivate: isPrivate)
        if created { Task { try? await backend.post(.joined, by: uid, isPrivate: isPrivate) } }
        if let choice, choice != store.library.isPrivate { store.setPrivate(choice) }
        await loadCard(uid)
    }

    func rename(_ name: String) async throws {
        guard let uid else { throw URLError(.notConnectedToInternet) }
        try await social.rename(name.trimmingCharacters(in: .whitespacesAndNewlines))
        await loadCard(uid)
    }

    private func announce(_ saved: SyncEngine.Saved) {
        guard let uid, let backend, Date().timeIntervalSince(lastPost) > 30,
              let news = Announcement(edits: saved.edits, library: saved.library, created: saved.created) else { return }
        lastPost = Date()
        Task {
            guard (try? await backend.post(news, by: uid, isPrivate: saved.library.isPrivate)) != nil else { return }
            // Your own news shows at once.
            if social.posts != nil { await social.loadFeed(force: true) }
        }
    }

    // MARK: Signing in and out

    func signIn(email: String, password: String) async throws {
        try await Auth.auth().signIn(withEmail: email, password: password)
    }

    func signInWithGoogle() async throws {
        guard let clientID = FirebaseApp.app()?.options.clientID,
              let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first,
              var presenter = window.rootViewController else { return }
        while let next = presenter.presentedViewController { presenter = next }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
        guard let idToken = result.user.idToken?.tokenString else { return }
        try await Auth.auth().signIn(with: GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString))
    }

    /// Gives unsaved changes a moment. What doesn't make it waits on this phone for
    /// this account's next sign-in.
    func signOut() async {
        Task { await store.flush() }
        for _ in 0..<30 where store.isPending { try? await Task.sleep(for: .milliseconds(100)) }
        try? Auth.auth().signOut()
        GIDSignIn.sharedInstance.signOut()
    }
}
