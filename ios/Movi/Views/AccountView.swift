import FirebaseAuth
import MoviCore
import SwiftUI

struct AccountView: View {
    @Environment(Account.self) private var account
    @Environment(LibraryStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var isBusy = false

    var body: some View {
        NavigationStack {
            Form {
                if !account.isAvailable {
                    Section { Text("Sign-in isn't set up in this build. Your rankings are saved on this phone.") }
                } else if account.uid != nil {
                    signedIn
                } else {
                    signedOut
                }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
    }

    @ViewBuilder private var signedIn: some View {
        Section {
            VStack(alignment: .leading, spacing: 2) {
                Text(account.name).font(.headline)
                if let username = account.username { Text("@\(username)").foregroundStyle(.secondary) }
            }
            HStack {
                Text("Rankings")
                Spacer()
                SyncLabel(status: store.status)
            }
            .accessibilityElement(children: .combine)
        } footer: {
            if store.status == .waiting {
                Text("Your changes are safe on this phone and will sync when it connects.")
            } else if account.username == nil && store.status == .synced {
                Text("Pick a username on movirank.com so friends can follow you.")
            }
        }
        Section {
            Button("Sign Out", role: .destructive) {
                isBusy = true
                Task { await account.signOut(); isBusy = false }
            }
            .disabled(isBusy)
        }
    }

    @ViewBuilder private var signedOut: some View {
        Section {
            if account.canUseGoogle {
                Button("Sign in with Google") { run { try await account.signInWithGoogle() } }
            }
            TextField("Email", text: $email)
                .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField("Password", text: $password).textContentType(.password)
            Button("Sign In") { run { try await account.signIn(email: email, password: password) } }
                .disabled(email.isEmpty || password.isEmpty)
        } header: {
            Text("Sign in")
        } footer: {
            VStack(alignment: .leading, spacing: 6) {
                if let problem { Text(problem).foregroundStyle(.red) }
                Text("Use your movirank.com account to bring your rankings here. Anything ranked on this phone is kept and added.")
            }
        }
        .disabled(isBusy)
    }

    private func run(_ action: @escaping () async throws -> Void) {
        isBusy = true
        problem = nil
        Task {
            do { try await action() } catch { problem = Self.describe(error) }
            password = ""
            isBusy = false
        }
    }

    private static func describe(_ error: any Error) -> String? {
        let error = error as NSError
        if error.domain == "com.google.GIDSignIn" && error.code == -5 { return nil } // cancelled
        guard error.domain == AuthErrorDomain, let code = AuthErrorCode(rawValue: error.code) else { return "Something went wrong. Please try again." }
        switch code {
        case .wrongPassword, .invalidCredential, .userNotFound: return "Incorrect email or password."
        case .invalidEmail: return "Please enter a valid email address."
        case .tooManyRequests: return "Too many attempts. Please try again later."
        case .networkError: return "Couldn't connect. Check your connection and try again."
        default: return "Something went wrong. Please try again."
        }
    }
}

struct SyncLabel: View {
    let status: SyncStatus

    var body: some View {
        switch status {
        case .synced: Label("Synced", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
        case .saving: Label("Saving…", systemImage: "arrow.triangle.2.circlepath").foregroundStyle(.secondary)
        case .loading: Label("Syncing…", systemImage: "arrow.triangle.2.circlepath").foregroundStyle(.secondary)
        case .waiting: Label("Waiting to sync", systemImage: "exclamationmark.icloud").foregroundStyle(.orange)
        case .signedOut: Text("Signed out").foregroundStyle(.secondary)
        }
    }
}
