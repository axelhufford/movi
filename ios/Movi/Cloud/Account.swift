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
    /// Something to tell someone who has just been signed out by a deletion.
    var notice: String?

    @ObservationIgnored private let backend: FirestoreBackend?
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var lastPost = Date.distantPast
    @ObservationIgnored private var isDeleting = false
    @ObservationIgnored private var loadingCard: Task<Void, Never>?
    @ObservationIgnored private var posting: Task<Void, Never>?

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
                self?.reconnected()
            }
        }
        monitor.start(queue: .main)
    }

    private func changed(to user: User?) {
        guard uid != user?.uid else { return }
        uid = user?.uid
        name = user?.displayName ?? user?.email ?? ""
        username = nil
        loadingCard = nil
        backend?.identity = .init(displayName: user?.displayName ?? "Anonymous", photoURL: user?.photoURL?.absoluteString)
        guard let user else {
            social.signOut()
            return store.signOut()
        }
        store.signIn(user.uid)
        social.signIn(user.uid)
        Task { await findCard() }
        Task { await finishDeletion(user.uid) }
    }

    /// What couldn't be had without a connection.
    func reconnected() {
        if social.state == .failed { social.retry() }
        Task { await findCard() }
    }

    /// The public card, unless it is already known whether there is one.
    private func findCard() async {
        guard let uid, backend?.identity.hasCard == nil else { return }
        if let loadingCard { return await loadingCard.value }
        let task = Task { await loadCard(uid) }
        loadingCard = task
        await task.value
        if loadingCard == task { loadingCard = nil }
    }

    /// The public card, if this account has picked a username.
    private func loadCard(_ uid: String) async {
        guard let card = try? await Firestore.firestore().collection("users").document(uid).getDocument(source: .server),
              self.uid == uid else { return }
        guard card.exists else {
            backend?.identity.hasCard = false
            return
        }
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
        posting = Task {
            // The post carries the name on it.
            await findCard()
            guard (try? await backend.post(news, by: uid, isPrivate: saved.library.isPrivate)) != nil else { return }
            // Your own news shows at once.
            if social.posts != nil { await social.loadFeed(force: true) }
        }
    }

    /// Saves what is waiting, and what it has to say.
    func settle() async {
        await store.flush()
        await posting?.value
    }

    // MARK: Signing in and out

    func signIn(email: String, password: String) async throws {
        notice = nil
        try await Auth.auth().signIn(withEmail: email, password: password)
    }

    func signInWithGoogle() async throws {
        guard let credential = try await googleCredential() else { return }
        notice = nil
        try await Auth.auth().signIn(with: credential)
    }

    private func googleCredential() async throws -> AuthCredential? {
        guard let clientID = FirebaseApp.app()?.options.clientID,
              let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first,
              var presenter = window.rootViewController else { return nil }
        while let next = presenter.presentedViewController { presenter = next }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
        guard let idToken = result.user.idToken?.tokenString else { return nil }
        return GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString)
    }

    /// Never says whether an account exists.
    func sendPasswordReset(to email: String) async throws {
        do {
            try await Auth.auth().sendPasswordReset(withEmail: email)
        } catch let error as NSError where error.domain == AuthErrorDomain && error.code == AuthErrorCode.userNotFound.rawValue {}
    }

    /// Gives unsaved changes a moment. What doesn't make it waits on this phone for
    /// this account's next sign-in.
    func signOut() async {
        Task { await store.flush() }
        for _ in 0..<30 where store.isPending { try? await Task.sleep(for: .milliseconds(100)) }
        try? Auth.auth().signOut()
        GIDSignIn.sharedInstance.signOut()
    }

    // MARK: Deleting the account

    /// Proves itself with a password; any other account with Google.
    var hasPassword: Bool { Auth.auth().currentUser?.providerData.contains { $0.providerID == "password" } ?? false }

    enum NotConfirmed: Error { case cancelled, wrongPassword, wrongAccount, tooManyTries, noConnection }

    /// Throws `NotConfirmed` if it wasn't proved to be them, or another error if it
    /// couldn't be done. Either way the account is still there, lists and all.
    func delete(password: String?) async throws {
        guard let uid else { throw URLError(.userAuthenticationRequired) }
        isDeleting = true
        defer { isDeleting = false }
        let outcome = try await deletion(of: uid, here: true) { [weak self] in try await self?.reauthenticate(password) }.run()
        after(outcome, here: true)
    }

    /// A deletion that lost its connection is finished on the next sign-in. Nothing is
    /// touched for an ordinary account, or when there's no telling.
    private func finishDeletion(_ uid: String) async {
        guard let outcome = try? await deletion(of: uid, here: false, reauthenticate: {}).finishIfStarted() else { return }
        after(outcome, here: false)
    }

    /// A phone that can't save may hold an account deleted on another device. It is
    /// signed out and told; its lists stay.
    func stopIfDeleted() async {
        guard let uid, !isDeleting, (try? await FirestoreEraser(uid: uid).isErased()) == true, self.uid == uid, !isDeleting else { return }
        store.signOut()
        after(.unfinished, here: false)
    }

    private func after(_ outcome: AccountDeletion.Outcome, here: Bool) {
        GIDSignIn.sharedInstance.signOut()
        switch outcome {
        case .deleted:
            notice = here ? "Your account has been deleted." : "This account has been deleted. Any rankings still on this phone are yours to keep or clear."
        case .unfinished:
            try? Auth.auth().signOut()
            notice = here ? "Your account's rankings have been deleted. Sign in once more to finish."
                : "This account has been deleted. The rankings on this phone are still here. If you were deleting it, sign in once more to finish."
        }
    }

    private func deletion(of uid: String, here: Bool, reauthenticate: @escaping () async throws -> Void) -> AccountDeletion {
        let eraser = FirestoreEraser(uid: uid), store = store, social = social
        return AccountDeletion(
            reauthenticate: reauthenticate,
            pause: {
                store.signOut()
                social.signOut()
            },
            sweep: { try await eraser.sweep() },
            erase: { try await eraser.erase() },
            isErased: { try await eraser.isErased() },
            removeLogin: {
                guard let user = Auth.auth().currentUser, user.uid == uid else { throw URLError(.userAuthenticationRequired) }
                do {
                    try await user.delete()
                } catch let error as NSError where here && [AuthErrorCode.userNotFound.rawValue, AuthErrorCode.userTokenExpired.rawValue, AuthErrorCode.invalidUserToken.rawValue].contains(error.code) {
                    // Another device finished it first.
                }
            },
            forget: {
                store.forget(uid)
                social.forget(uid)
            },
            resume: {
                guard Auth.auth().currentUser?.uid == uid else { return }
                store.signIn(uid)
                social.signIn(uid)
            })
    }

    private func reauthenticate(_ password: String?) async throws {
        guard let user = Auth.auth().currentUser else { throw NotConfirmed.noConnection }
        do {
            if let password {
                try await user.reauthenticate(with: EmailAuthProvider.credential(withEmail: user.email ?? "", password: password))
            } else {
                guard let credential = try await googleCredential() else { throw NotConfirmed.cancelled }
                try await user.reauthenticate(with: credential)
            }
        } catch let error as NotConfirmed {
            throw error
        } catch let error as NSError {
            if error.domain == "com.google.GIDSignIn" { throw error.code == -5 ? NotConfirmed.cancelled : .noConnection }
            switch AuthErrorCode(rawValue: error.code) {
            case .wrongPassword, .invalidCredential: throw NotConfirmed.wrongPassword
            case .userMismatch: throw NotConfirmed.wrongAccount
            case .tooManyRequests: throw NotConfirmed.tooManyTries
            default: throw NotConfirmed.noConnection
            }
        }
    }
}
