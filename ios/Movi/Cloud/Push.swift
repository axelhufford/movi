import FirebaseCore
import FirebaseFirestore
import FirebaseMessaging
import Foundation
import Observation
import UIKit
import UserNotifications

/// Push notifications: asking for them, which kinds, and where this phone gets them.
/// firebase/functions sends them, reading notify/{uid} and its devices.
@Observable
final class Push: NSObject {
    /// The kinds someone can turn off, as notify/{uid} names them (src/core/push.mjs).
    enum Kind: String, CaseIterable, Identifiable {
        case followers, approvals, likes, reviews
        var id: Self { self }

        var label: String {
            switch self {
            case .followers: "New followers and requests"
            case .approvals: "Your follow requests approved"
            case .likes: "Likes on your posts"
            case .reviews: "Reviews of titles you’ve ranked"
            }
        }

        var detail: String? {
            self == .reviews ? "From the people you follow." : nil
        }
    }

    private(set) var permission: UNAuthorizationStatus = .notDetermined
    /// What's been turned off; anything missing is on.
    private(set) var settings: [Kind: Bool] = [:]
    @ObservationIgnored private var hasSettings = false
    /// Where a tapped notification goes. The app opens it, then clears it.
    var opened: URL?

    var isAllowed: Bool { [.authorized, .provisional, .ephemeral].contains(permission) }

    @ObservationIgnored private let isAvailable: Bool
    /// False on the practice server, whose made-up project Messaging refuses.
    @ObservationIgnored private let canMessage: Bool
    @ObservationIgnored private var uid: String?
    @ObservationIgnored private var token: String?
    /// Set while whoever was signed in before may still have this phone's address.
    private static let oldAddress = "push-old-address"
    @ObservationIgnored private var givingUp: Task<Bool, Never>?
    @ObservationIgnored private let defaults = UserDefaults.standard

    /// This install of the app: one device however often its token changes.
    private var device: String {
        if let id = defaults.string(forKey: "push-device") { return id }
        let id = UUID().uuidString
        defaults.set(id, forKey: "push-device")
        return id
    }

    init(isAvailable: Bool, canMessage: Bool = false) {
        self.isAvailable = isAvailable
        self.canMessage = isAvailable && canMessage
        super.init()
        guard isAvailable else { return }
        UNUserNotificationCenter.current().delegate = self
        if self.canMessage {
            Messaging.messaging().delegate = self
            Messaging.messaging().isAutoInitEnabled = true
        }
        Task { await refresh() }
    }

    func isOn(_ kind: Kind) -> Bool { settings[kind] ?? true }

    /// Asks the first time. After a no, only the Settings app can change it.
    func ask() async {
        guard isAvailable else { return }
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
        await refresh()
    }

    /// Whether notifications are allowed, which can change in Settings while the app is away.
    /// Also gets what couldn't be had without a connection.
    func refresh() async {
        guard isAvailable else { return }
        permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        if let uid, !hasSettings { await loadSettings(uid) }
        guard canMessage, await giveUpOldAddress(), let uid, isAllowed else { return }
        UIApplication.shared.registerForRemoteNotifications()
        // register() is newer, but gives an id that firebase/functions can't send to.
        if token == nil, let found = try? await Messaging.messaging().token(), self.uid == uid { received(found) }
    }

    /// Returns what went wrong, if anything; the switch goes back. A transaction, as those
    /// fail without a connection, where a plain write would wait and be lost on quitting.
    func set(_ kind: Kind, on: Bool) async -> String? {
        guard let uid else { return nil }
        let before = settings[kind]
        settings[kind] = on
        do {
            try await FirestoreSocial.transact { transaction in
                transaction.setData([kind.rawValue: on], forDocument: Firestore.firestore().collection("notify").document(uid), merge: true)
                return true
            }
            return nil
        } catch {
            guard self.uid == uid else { return nil }
            settings[kind] = before
            return "Couldn’t save that. Check your connection and try again."
        }
    }

    func signedIn(_ uid: String) {
        guard isAvailable, self.uid != uid else { return }
        self.uid = uid
        settings = [:]
        hasSettings = false
        Task {
            await refresh()
            await saveDevice()
        }
    }

    /// Before signing out, while this phone can still remove itself: whoever signs in
    /// next mustn't get this account's notifications. Without a connection this gives up
    /// after 3 seconds, and the old address goes before anyone else gets one here.
    func signingOut() async {
        guard let uid else { return }
        let mine = Firestore.firestore().collection("notify").document(uid).collection("devices").document(device)
        signedOut()
        await waitAtMost(.seconds(3)) {
            let removing = Task { try? await mine.delete() }
            _ = await self.giveUpOldAddress()
            await removing.value
        }
    }

    /// Notifications stop coming to this phone at once, with or without a connection.
    func signedOut() {
        uid = nil
        settings = [:]
        hasSettings = false
        guard canMessage else { return }
        if token != nil { defaults.set(true, forKey: Self.oldAddress) }
        token = nil
        UIApplication.shared.unregisterForRemoteNotifications()
    }

    /// False if the last account's address couldn't be given up yet. Until it is, a new
    /// one could bring their notifications here too.
    private func giveUpOldAddress() async -> Bool {
        if let givingUp { return await givingUp.value }
        guard defaults.bool(forKey: Self.oldAddress) else { return true }
        let task = Task {
            guard (try? await Messaging.messaging().deleteToken()) != nil else { return false }
            defaults.removeObject(forKey: Self.oldAddress)
            return true
        }
        givingUp = task
        defer { givingUp = nil }
        return await task.value
    }

    private func loadSettings(_ uid: String) async {
        guard let snap = try? await Firestore.firestore().collection("notify").document(uid).getDocument(), self.uid == uid else { return }
        var loaded: [Kind: Bool] = [:]
        for kind in Kind.allCases { if let on = snap.get(kind.rawValue) as? Bool { loaded[kind] = on } }
        settings = loaded
        hasSettings = true
    }

    private func saveDevice() async {
        guard let uid, let token else { return }
        try? await Firestore.firestore().collection("notify").document(uid).collection("devices").document(device)
            .setData(["token": token, "platform": "ios", "updatedAt": FieldValue.serverTimestamp()])
    }

    fileprivate func received(_ token: String?) {
        guard !defaults.bool(forKey: Self.oldAddress) else { return }
        self.token = token
        Task { await saveDevice() }
    }
}

extension Push: MessagingDelegate {
    nonisolated func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
        Task { @MainActor in self.received(fcmToken) }
    }
}

extension Push: UNUserNotificationCenterDelegate {
    /// Shown even while the app is open.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    /// Not the async form of this: that one answers iOS away from the main thread, which
    /// closes the app unless it was already open.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        nonisolated(unsafe) let done = completionHandler // called once, on the main thread
        tapped((response.notification.request.content.userInfo["link"] as? String).flatMap(URL.init(string:))) { done() }
    }

    /// Keeps where a tapped notification goes, then answers iOS, both on the main thread.
    nonisolated func tapped(_ link: URL?, done: @escaping @MainActor @Sendable () -> Void) {
        Task { @MainActor in
            self.opened = link
            done()
        }
    }
}

/// Waits for some work, but no longer than this. It goes on by itself after that.
func waitAtMost(_ limit: Duration, for work: @escaping () async -> Void) async {
    await withCheckedContinuation { (answer: CheckedContinuation<Void, Never>) in
        var isOver = false
        func finish() {
            guard !isOver else { return }
            isOver = true
            answer.resume()
        }
        let timer = Task {
            try? await Task.sleep(for: limit)
            finish()
        }
        Task {
            await work()
            timer.cancel()
            finish()
        }
    }
}

/// Hands Firebase the phone's address for notifications.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        guard FirebaseApp.app() != nil, !FirebaseSetup.isEmulator else { return }
        Messaging.messaging().apnsToken = deviceToken
    }
}
