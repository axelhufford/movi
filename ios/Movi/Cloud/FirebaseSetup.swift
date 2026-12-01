import FirebaseAuth
import FirebaseCore
import FirebaseFirestore
import Foundation

/// Starts Firebase if the app has a configuration for it.
enum FirebaseSetup {
    /// False when there is nothing to connect to: the app then works on its own.
    static func start() -> Bool {
        #if DEBUG
        // The app's own tests must never touch a real account.
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return false }
        if ProcessInfo.processInfo.environment["MOVI_EMULATOR"] == "1" { return startEmulator() }
        #endif
        guard let path = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist"),
              let options = FirebaseOptions(contentsOfFile: path) else { return false }
        FirebaseApp.configure(options: options)
        useMemoryCache()
        return true
    }

    /// The app keeps its own copy of the lists, so Firestore needn't keep another
    /// that could answer in the cloud's place.
    private static func useMemoryCache() {
        let settings = Firestore.firestore().settings
        settings.cacheSettings = MemoryCacheSettings()
        Firestore.firestore().settings = settings
    }

    #if DEBUG
    /// "demo-" projects can't reach real services.
    private static func startEmulator() -> Bool {
        let options = FirebaseOptions(googleAppID: "1:1234567890:ios:0123456789abcdef", gcmSenderID: "1234567890")
        options.projectID = "demo-movi"
        options.apiKey = "demo-key-for-the-local-emulator-only-000"
        FirebaseApp.configure(options: options)
        Auth.auth().useEmulator(withHost: "127.0.0.1", port: 9099)
        let settings = FirestoreSettings()
        settings.host = "127.0.0.1:8085"
        settings.isSSLEnabled = false
        settings.cacheSettings = MemoryCacheSettings()
        Firestore.firestore().settings = settings
        return true
    }
    #endif
}
