import Foundation

/// Someone signed in a new way, which made a new account, but already has one. Moves
/// them to it, in an order where stopping at any point loses nothing. Mirrors
/// src/core/joining.mjs.
@MainActor public struct JoinExisting {
    public enum Outcome: Equatable, Sendable {
        /// `cleared` is false when the new account couldn't be removed. It is empty, and
        /// only means the new way of signing in can't be added yet.
        case joined(cleared: Bool)
        /// The new account has a profile after all, made on another device. It stays.
        case inUse
        /// They signed in to another account that wasn't on Movi. Undone.
        case notFound
    }

    /// Whether the new account has no profile. Asks the server; throws if it can't.
    let isEmpty: () async throws -> Bool
    /// Signs in to the other account. False when that only just made it. Throws if they
    /// didn't, and nothing has happened.
    let signIn: () async throws -> Bool
    /// Removes that account, and goes back to the new one.
    let undo: () async -> Void
    /// Removes the new account. Only ever called when it is known to be empty.
    let removeEmpty: () async throws -> Void

    public init(isEmpty: @escaping () async throws -> Bool, signIn: @escaping () async throws -> Bool,
                undo: @escaping () async -> Void, removeEmpty: @escaping () async throws -> Void) {
        self.isEmpty = isEmpty
        self.signIn = signIn
        self.undo = undo
        self.removeEmpty = removeEmpty
    }

    public func run() async throws -> Outcome {
        guard try await isEmpty() else { return .inUse }
        guard try await signIn() else {
            await undo()
            return .notFound
        }
        do {
            try await removeEmpty()
        } catch {
            return .joined(cleared: false)
        }
        return .joined(cleared: true)
    }
}

/// How an account being deleted proves it is them. One that signs in with Apple has to
/// ask Apple: only that gives what is needed to end Apple's side of it.
public enum AccountProof: Equatable, Sendable {
    case apple, password, google

    public init(providers: [String]) {
        self = providers.contains("apple.com") ? .apple : providers.contains("password") ? .password : .google
    }
}

/// An address Apple made up to hide someone's own. Never shown as a name.
public func isRelayAddress(_ email: String?) -> Bool { email?.lowercased().hasSuffix("@privaterelay.appleid.com") ?? false }
