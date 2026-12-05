import Foundation

/// Deleting an account, in an order where losing the connection at any point can be
/// recovered from. Mirrors src/core/deletion.mjs.
@MainActor public struct AccountDeletion {
    public enum Outcome: Equatable, Sendable {
        case deleted
        /// The rankings are gone but the sign-in isn't: signing in again finishes it.
        case unfinished
    }

    /// Proves it's them. Throws if not, and nothing has happened.
    let reauthenticate: () async throws -> Void
    /// Stops syncing, so nothing is put back meanwhile.
    let pause: () -> Void
    /// Removes posts, follows, blocks, backups, the diary and push devices. Can run again.
    let sweep: () async throws -> Void
    /// In one commit: marks the account deleted and removes the profile, card and
    /// username. Can run again.
    let erase: () async throws -> Void
    /// Whether that commit went through.
    let isErased: () async throws -> Bool
    /// Deletes the sign-in itself.
    let removeLogin: () async throws -> Void
    /// Clears this account's lists from this phone: only the one it was deleted on,
    /// and only once the commit is known to be through.
    let forget: () -> Void
    /// Goes back to syncing.
    let resume: () -> Void

    public init(reauthenticate: @escaping () async throws -> Void, pause: @escaping () -> Void, sweep: @escaping () async throws -> Void,
                erase: @escaping () async throws -> Void, isErased: @escaping () async throws -> Bool,
                removeLogin: @escaping () async throws -> Void, forget: @escaping () -> Void, resume: @escaping () -> Void) {
        self.reauthenticate = reauthenticate
        self.pause = pause
        self.sweep = sweep
        self.erase = erase
        self.isErased = isErased
        self.removeLogin = removeLogin
        self.forget = forget
        self.resume = resume
    }

    /// Throws when the account is still there, lists and all.
    public func run() async throws -> Outcome {
        try await reauthenticate()
        pause()
        do {
            // First, so that until it goes through nothing has been touched.
            try await erase()
        } catch {
            // The commit may have gone through with only its answer lost.
            let isGone = (try? await isErased()) ?? false
            if !isGone {
                // Safe even if it did go through: the rules won't let it be put back.
                resume()
                throw error
            }
        }
        forget()
        return await finish()
    }

    /// On signing in. Nil for an ordinary account. Lists on a phone that only finishes
    /// it are left alone.
    public func finishIfStarted() async throws -> Outcome? {
        guard try await isErased() else { return nil }
        pause()
        return await finish()
    }

    private func finish() async -> Outcome {
        do {
            try await sweep()
            try await removeLogin()
        } catch {
            return .unfinished
        }
        return .deleted
    }
}

/// What has to be typed: the username, or DELETE for an account without one.
public func deletionPhrase(_ username: String?) -> String {
    guard let username, !username.isEmpty else { return "DELETE" }
    return username
}

public func confirmsDeletion(_ typed: String, _ username: String?) -> Bool {
    var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.hasPrefix("@") { text.removeFirst() }
    guard let username, !username.isEmpty else { return text == "DELETE" }
    return text.lowercased() == username
}
