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
            case .approvals: "Requests approved"
            case .likes: "Likes on your posts"
            case .reviews: "Reviews of titles you've ranked"
            }
        }

        var detail: String? {
            self == .reviews ? "From people you follow." : nil
        }
    }

    private(set) var permission: UNAuthorizationStatus = .notDetermined
    /// What's been turned off; anything missing is on.
    private(set) var settings: [Kind: Bool] = [:]
    /// Where a tapped notification goes. The app opens it, then clears it.
    var opened: URL?

    var isAllowed: Bool { [.authorized, .provisional, .ephemeral].contains(permission) }

    @ObservationIgnored private let isAvailable: Bool
    /// False on the practice server, whose made-up project Messaging refuses.
    @ObservationIgnored private let canMessage: Bool
    @ObservationIgnored private var uid: String?
    @ObservationIgnored private var token: String?
    @ObservationIgnored private let defaults = UserDefaults.standard

    /// This install of the app: one device however often its token changes.
    private var device: String {
        if let id = defaults.string(forKey: "push-device") { return id }
        let id = UUID().uuidString
        defaults.set(id, forKey: "push-device")
        return id
    }

    private var notify: DocumentReference? { uid.map { Firestore.firestore().collection("notify").document($0) } }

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
    func refresh() async {
        guard isAvailable else { return }
        permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        if isAllowed, canMessage { UIApplication.shared.registerForRemoteNotifications() }
    }

    /// Returns what went wrong, if anything; the switch goes back.
    func set(_ kind: Kind, on: Bool) async -> String? {
        guard let notify else { return nil }
        let before = settings[kind]
        settings[kind] = on
        do {
            try await notify.setData([kind.rawValue: on], merge: true)
            return nil
        } catch {
            settings[kind] = before
            return "Couldn't save that. Check your connection."
        }
    }

    func signedIn(_ uid: String) {
        guard isAvailable, self.uid != uid else { return }
        self.uid = uid
        settings = [:]
        Task {
            await loadSettings(uid)
            if token == nil, isAllowed, canMessage { token = try? await Messaging.messaging().token() }
            await saveDevice()
        }
    }

    /// Before signing out, while this phone can still remove itself: whoever signs in
    /// next mustn't get this account's notifications.
    func signingOut() async {
        guard let uid else { return }
        try? await Firestore.firestore().collection("notify").document(uid).collection("devices").document(device).delete()
        if canMessage { try? await Messaging.messaging().deleteToken() }
        token = nil
    }

    func signedOut() {
        uid = nil
        settings = [:]
    }

    private func loadSettings(_ uid: String) async {
        guard let snap = try? await Firestore.firestore().collection("notify").document(uid).getDocument(), self.uid == uid else { return }
        var loaded: [Kind: Bool] = [:]
        for kind in Kind.allCases { if let on = snap.get(kind.rawValue) as? Bool { loaded[kind] = on } }
        settings = loaded
    }

    private func saveDevice() async {
        guard let uid, let token else { return }
        try? await Firestore.firestore().collection("notify").document(uid).collection("devices").document(device)
            .setData(["token": token, "platform": "ios", "updatedAt": FieldValue.serverTimestamp()])
    }

    fileprivate func received(_ token: String?) {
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

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let link = (response.notification.request.content.userInfo["link"] as? String).flatMap(URL.init(string:))
        await MainActor.run { self.opened = link }
    }
}

/// Hands Firebase the phone's address for notifications.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        guard FirebaseApp.app() != nil, !FirebaseSetup.isEmulator else { return }
        Messaging.messaging().apnsToken = deviceToken
    }
}
