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
    /// The ways this account signs in: "google.com", "apple.com", "password".
    private(set) var providers: [String] = []
    /// Signed in with Apple to an account that didn't exist, and not yet asked whether
    /// they have another. Nothing is synced until then.
    private(set) var isUndecided = false
    let store: LibraryStore
    let social: Social
    let push: Push
    /// Something to tell someone who has just been signed out by a deletion.
    var notice: String?

    @ObservationIgnored private let backend: FirestoreBackend?
    @ObservationIgnored private let monitor = NWPathMonitor()
    @ObservationIgnored private var lastPost = Date.distantPast
    @ObservationIgnored private var isDeleting = false
    /// Signing in takes several steps, which aren't to be acted on one by one.
    @ObservationIgnored private var isHolding = false
    @ObservationIgnored private let defaults = UserDefaults.standard
    /// The account waiting for an answer. Kept, so quitting doesn't answer for them.
    private var undecided: String? {
        get { defaults.string(forKey: "undecided-account") }
        set { defaults.set(newValue, forKey: "undecided-account") }
    }
    @ObservationIgnored private var loadingCard: Task<Void, Never>?
    @ObservationIgnored private var posting: Task<Void, Never>?

    var canUseGoogle: Bool { isAvailable && FirebaseApp.app()?.options.clientID != nil }

    init() {
        isAvailable = FirebaseSetup.start()
        guard isAvailable else {
            backend = nil
            store = LibraryStore()
            social = Social(backend: nil)
            push = Push(isAvailable: false)
            return
        }
        let backend = FirestoreBackend()
        self.backend = backend
        final class Link { weak var account: Account? }
        let link = Link()
        store = LibraryStore(backend: backend) { link.account?.announce($0) }
        social = Social(backend: FirestoreSocial())
        push = Push(isAvailable: true, canMessage: !FirebaseSetup.isEmulator)
        link.account = self
        _ = Auth.auth().addStateDidChangeListener { [weak self] _, user in
            MainActor.assumeIsolated { self?.changed(to: user) }
        }
        monitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in
                await self?.store.flush()
                self?.reconnected()
                await self?.push.refresh()
            }
        }
        monitor.start(queue: .main)
    }

    private func changed(to signedIn: User?) {
        guard !isHolding else { return }
        isUndecided = signedIn != nil && signedIn?.uid == undecided
        let user = isUndecided ? nil : signedIn
        providers = user?.providerData.map(\.providerID) ?? []
        guard uid != user?.uid else { return }
        uid = user?.uid
        name = user?.displayName ?? (isRelayAddress(user?.email) ? "Signed in with Apple" : user?.email) ?? ""
        username = nil
        loadingCard = nil
        backend?.identity = .init(displayName: user?.displayName ?? "Anonymous", photoURL: user?.photoURL?.absoluteString)
        guard let user else {
            social.signOut()
            push.signedOut()
            return store.signOut()
        }
        store.signIn(user.uid)
        social.signIn(user.uid)
        push.signedIn(user.uid)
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
        // A post on its way would miss the change of who sees it. Without a connection it
        // never gets there, and nor would this.
        if let posting { await waitAtMost(.seconds(3)) { await posting.value } }
        let created = try await social.claim(username, name: shown, photo: backend.identity.photoURL, isPrivate: isPrivate, choice: choice)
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
            await social.loadMine()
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
        try await Auth.auth().signIn(withEmail: Self.trimmed(email), password: password)
    }

    /// Keyboards add a space after an address they suggest.
    private static func trimmed(_ email: String) -> String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    func signInWithGoogle() async throws {
        guard let credential = try await googleCredential() else { return }
        notice = nil
        try await Auth.auth().signIn(with: credential)
    }

    /// For an Apple Account Movi hasn't seen, asks before anything is made of it.
    func signInWithApple() async throws {
        let apple = try await AppleSignIn.ask()
        notice = nil
        try await holding {
            let result = try await Auth.auth().signIn(with: apple.credential)
            if result.additionalUserInfo?.isNewUser == true { self.undecided = result.user.uid }
        }
    }

    /// They're new to Movi.
    func startNew() {
        guard isUndecided else { return }
        undecided = nil
        changed(to: Auth.auth().currentUser)
    }

    enum Existing { case google, email(String, password: String) }

    enum JoinProblem: Error { case notFound, inUse }

    /// They have an account: signs in to that, and adds Apple to it. Throws
    /// `JoinProblem`, or another error when they didn't sign in. Then nothing changed.
    func join(_ existing: Existing) async throws {
        guard isUndecided, let new = Auth.auth().currentUser, new.uid == undecided else { return }
        var outcome = JoinExisting.Outcome.notFound
        try await holding {
            outcome = try await JoinExisting(
                isEmpty: { try await !Firestore.firestore().collection("profiles").document(new.uid).getDocument(source: .server).exists },
                signIn: {
                    let credential: AuthCredential
                    switch existing {
                    case .google:
                        guard let found = try await self.googleCredential() else { throw AppleSignIn.Cancelled() }
                        credential = found
                    case .email(let email, let password): credential = EmailAuthProvider.credential(withEmail: Self.trimmed(email), password: password)
                    }
                    return try await Auth.auth().signIn(with: credential).additionalUserInfo?.isNewUser != true
                },
                undo: {
                    try? await Auth.auth().currentUser?.delete()
                    GIDSignIn.sharedInstance.signOut()
                    try? await Self.wait { Auth.auth().updateCurrentUser(new, completion: $0) }
                },
                removeEmpty: { try await Self.wait { new.delete(completion: $0) } }).run()
            // Either way it isn't waiting any more.
            if outcome != .notFound { self.undecided = nil }
        }
        switch outcome {
        case .notFound: throw JoinProblem.notFound
        case .inUse: throw JoinProblem.inUse
        case .joined(let cleared):
            // Apple's answer is good for one use, so this asks once more. They're signed in
            // whatever comes of it.
            guard cleared else { return notice = Self.addLater }
            do { try await addApple() } catch { notice = Self.addLater }
        }
    }

    private static let addLater = "You’re signed in. You can add Apple under Sign-in methods."

    /// Back to being signed out. The question is asked again next time.
    func leaveUndecided() {
        guard isUndecided else { return }
        try? Auth.auth().signOut()
    }

    /// A user isn't safe to hand to another thread, as the async forms of these would.
    private static func wait(_ start: (@escaping ((any Error)?) -> Void) -> Void) async throws {
        try await withCheckedThrowingContinuation { (answer: CheckedContinuation<Void, any Error>) in
            start { error in if let error { answer.resume(throwing: error) } else { answer.resume() } }
        }
    }

    private func holding(_ steps: () async throws -> Void) async throws {
        isHolding = true
        defer {
            isHolding = false
            changed(to: Auth.auth().currentUser)
        }
        try await steps()
    }

    // MARK: Ways to sign in

    enum AddProblem: Error { case taken }

    /// Throws `AddProblem.taken` when that Apple Account is another account's.
    func addApple() async throws { try await add(AppleSignIn.ask(for: [.email]).credential) }

    func addGoogle() async throws {
        guard let credential = try await googleCredential() else { return }
        try await add(credential)
    }

    private func add(_ credential: AuthCredential) async throws {
        guard let user = Auth.auth().currentUser, user.uid == uid else { throw URLError(.userAuthenticationRequired) }
        do {
            try await user.link(with: credential)
        } catch let error as NSError where error.domain == AuthErrorDomain
            && [AuthErrorCode.credentialAlreadyInUse.rawValue, AuthErrorCode.emailAlreadyInUse.rawValue].contains(error.code) {
            throw AddProblem.taken
        }
        providers = user.providerData.map(\.providerID)
    }

    /// What is on top, whatever is open.
    private static var presenter: UIViewController? {
        var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }

    private func googleCredential() async throws -> AuthCredential? {
        guard let clientID = FirebaseApp.app()?.options.clientID,
              let presenter = Self.presenter else { return nil }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
        guard let idToken = result.user.idToken?.tokenString else { return nil }
        return GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString)
    }

    /// The copies kept of this account's lists, newest first.
    func backups() async throws -> [Backup] {
        guard let uid, let backend else { return [] }
        return try await backend.backups(uid)
    }

    /// The movies ranked as of each copy from the past week, oldest first.
    func rankedCopies() async throws -> [RankedCopy] {
        guard let uid, let backend else { return [] }
        var calendar = Calendar.stored
        calendar.timeZone = .gmt
        let since = daysBefore(dayOf(.now, calendar: calendar), lately + 1)
        return try await backend.backups(uid, since: since).reversed().compactMap { copy in
            copy.date.map { RankedCopy(day: dayOf($0), ids: copy.library.movies.map(\.id)) }
        }
    }

    /// Never says whether an account exists.
    func sendPasswordReset(to email: String) async throws {
        do {
            try await Auth.auth().sendPasswordReset(withEmail: Self.trimmed(email))
        } catch let error as NSError where error.domain == AuthErrorDomain && error.code == AuthErrorCode.userNotFound.rawValue {}
    }

    /// Gives unsaved changes a moment. What doesn't make it waits on this phone, put
    /// away with the lists, for this account's next sign-in. Takes about 3 seconds at
    /// most, without a connection too.
    func signOut() async {
        let leaving = Task { await push.signingOut() }
        Task { await store.flush() }
        for _ in 0..<30 where store.isPending { try? await Task.sleep(for: .milliseconds(100)) }
        await leaving.value
        guard (try? Auth.auth().signOut()) != nil else {
            if let uid { push.signedIn(uid) }
            return
        }
        GIDSignIn.sharedInstance.signOut()
        store.putAway()
    }

    // MARK: Deleting the account

    var proof: AccountProof { AccountProof(providers: providers) }

    enum NotConfirmed: Error { case cancelled, wrongPassword, wrongAccount, tooManyTries, noConnection }

    /// Throws `NotConfirmed` if it wasn't proved to be them, or another error if it
    /// couldn't be done. Either way the account is still there, lists and all.
    func delete(password: String?) async throws {
        guard let uid else { throw URLError(.userAuthenticationRequired) }
        isDeleting = true
        defer { isDeleting = false }
        appleCode = nil
        let outcome = try await deletion(of: uid, here: true) { [weak self] in try await self?.reauthenticate(password) }.run()
        appleCode = nil
        after(outcome, uid, here: true)
    }

    /// A deletion that lost its connection is finished on the next sign-in. Nothing is
    /// touched for an ordinary account, or when there's no telling.
    private func finishDeletion(_ uid: String) async {
        guard let outcome = try? await deletion(of: uid, here: false, reauthenticate: {}).finishIfStarted() else { return }
        after(outcome, uid, here: false)
    }

    /// A phone that can't save may hold an account deleted on another device. It is
    /// signed out and told; its lists stay.
    func stopIfDeleted() async {
        guard let uid, !isDeleting, (try? await FirestoreEraser(uid: uid).isErased()) == true, self.uid == uid, !isDeleting else { return }
        store.signOut()
        after(.unfinished, uid, here: false)
    }

    private func after(_ outcome: AccountDeletion.Outcome, _ uid: String, here: Bool) {
        GIDSignIn.sharedInstance.signOut()
        if undecided == uid { undecided = nil }
        switch outcome {
        case .deleted:
            notice = here ? "Your account has been deleted." : "This account has been deleted. Any rankings still on this phone are yours to keep or clear."
        case .unfinished:
            try? Auth.auth().signOut()
            notice = here ? "Your account’s rankings have been deleted. Sign in once more to finish."
                : "This account has been deleted. The rankings on this phone are still here. If you were deleting it, sign in once more to finish."
        }
        guard !here else { return }
        store.release(uid)
        social.forget(uid)
        tellSignedOut()
    }

    /// Says why at once, over whatever is open, for someone who didn't ask to be signed out.
    /// The Account screen goes on saying it.
    private func tellSignedOut() {
        guard let notice, let presenter = Self.presenter else { return }
        let alert = UIAlertController(title: "You’ve been signed out", message: notice, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        presenter.present(alert, animated: true)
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
            removeLogin: { [weak self] in
                guard let user = Auth.auth().currentUser, user.uid == uid else { throw URLError(.userAuthenticationRequired) }
                // Ends Apple's side. If Apple can't be reached the account still goes, and
                // Movi can still be taken off the list in Apple Account settings.
                if here, let code = self?.appleCode { try? await Auth.auth().revokeToken(withAuthorizationCode: code) }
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

    @ObservationIgnored private var appleCode: String?

    private func reauthenticate(_ password: String?) async throws {
        guard let user = Auth.auth().currentUser else { throw NotConfirmed.noConnection }
        do {
            if proof == .apple {
                let apple = try await AppleSignIn.ask(for: [])
                try await user.reauthenticate(with: apple.credential)
                appleCode = apple.code
            } else if let password {
                try await user.reauthenticate(with: EmailAuthProvider.credential(withEmail: user.email ?? "", password: password))
            } else {
                guard let credential = try await googleCredential() else { throw NotConfirmed.cancelled }
                try await user.reauthenticate(with: credential)
            }
        } catch let error as NotConfirmed {
            throw error
        } catch is AppleSignIn.Cancelled {
            throw NotConfirmed.cancelled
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
