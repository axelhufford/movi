import AuthenticationServices
import CryptoKit
import FirebaseAuth
import SwiftUI

/// What Apple's sheet gives back. Good for one use, within minutes.
struct AppleSignIn {
    struct Cancelled: Error {}
    struct Failed: Error {}

    let idToken: String
    let nonce: String
    /// Only the first time someone signs in.
    let name: PersonNameComponents?
    /// For ending Apple's side of it when the account is deleted.
    let code: String?

    var credential: AuthCredential { OAuthProvider.appleCredential(withIDToken: idToken, rawNonce: nonce, fullName: name) }

    static func ask(for scopes: [ASAuthorization.Scope] = [.fullName, .email]) async throws -> AppleSignIn {
        #if DEBUG
        // The practice server takes the contents of a token in its place.
        let environment = ProcessInfo.processInfo.environment
        if environment["MOVI_EMULATOR"] == "1", let token = environment["MOVI_FAKE_APPLE"] {
            return AppleSignIn(idToken: token, nonce: "practice", name: try? PersonNameComponents("Apple Tester"), code: "practice")
        }
        #endif
        return try await Sheet().run(scopes)
    }

    private final class Sheet: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
        private var answer: CheckedContinuation<AppleSignIn, any Error>?
        private var nonce = ""
        /// The system holds this weakly.
        private var whileOpen: Sheet?

        func run(_ scopes: [ASAuthorization.Scope]) async throws -> AppleSignIn {
            nonce = (0..<32).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = scopes
            request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            whileOpen = self
            return try await withCheckedThrowingContinuation {
                answer = $0
                controller.performRequests()
            }
        }

        private func finish(_ result: Result<AppleSignIn, any Error>) {
            answer?.resume(with: result)
            answer = nil
            whileOpen = nil
        }

        func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
            guard let found = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let token = found.identityToken.flatMap({ String(data: $0, encoding: .utf8) }) else { return finish(.failure(Failed())) }
            finish(.success(AppleSignIn(idToken: token, nonce: nonce, name: found.fullName, code: found.authorizationCode.flatMap { String(data: $0, encoding: .utf8) })))
        }

        func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: any Error) {
            finish(.failure((error as? ASAuthorizationError)?.code == .canceled ? Cancelled() : Failed()))
        }

        func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }
}

/// Apple's own button, as its rules ask.
struct AppleButton: View {
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Native(style: scheme == .dark ? .white : .black, action: action).frame(height: 48).id(scheme)
    }

    private struct Native: UIViewRepresentable {
        let style: ASAuthorizationAppleIDButton.Style
        let action: () -> Void

        func makeCoordinator() -> Tap { Tap() }
        func makeUIView(context: Context) -> ASAuthorizationAppleIDButton {
            let button = ASAuthorizationAppleIDButton(type: .continue, style: style)
            button.cornerRadius = 10
            button.addTarget(context.coordinator, action: #selector(Tap.tapped), for: .touchUpInside)
            return button
        }
        func updateUIView(_ button: ASAuthorizationAppleIDButton, context: Context) { context.coordinator.action = action }

        final class Tap: NSObject {
            var action: () -> Void = {}
            @objc func tapped() { action() }
        }
    }
}
