import FirebaseAuth
import MoviCore
import SwiftUI

struct AccountView: View {
    @Environment(Account.self) private var account
    @Environment(LibraryStore.self) private var store
    @Environment(Social.self) private var social
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var isBusy = false
    @State private var sheet: Sheet?
    @State private var isGoingPublic = false

    private enum Sheet: String, Identifiable {
        case username, invite, delete
        var id: Self { self }
    }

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
                Section { NavigationLink("About Movi") { AboutView() } }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .sheet(item: $sheet) { sheet in
                switch sheet {
                case .username: UsernameView(current: social.me)
                case .invite: if let me = social.me { InviteView(person: me) }
                case .delete: DeleteAccountView(username: account.username)
                }
            }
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
                Text("Pick a username so friends can find and follow you.")
            }
        }
        Section {
            if let me = social.me {
                Button("Edit profile", systemImage: "at") { sheet = .username }
                Button("Invite friends", systemImage: "qrcode") { sheet = .invite }
                NavigationLink { BlockedView() } label: {
                    let blocked = social.connections.blocked.count
                    Label("Blocked people\(blocked == 0 ? "" : " (\(blocked))")", systemImage: "hand.raised")
                }
                Toggle(isOn: Binding { store.library.isPrivate } set: { $0 ? store.setPrivate(true) : (isGoingPublic = true) }) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Private account")
                        Text(store.library.isPrivate ? "Only followers you approve see your lists and activity." : "Anyone can follow you and see your lists and activity.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                // Until the account's own setting has arrived, this isn't it.
                .disabled(store.status == .loading || store.status == .waiting)
                .confirmationDialog("Make your account public?", isPresented: $isGoingPublic, titleVisibility: .visible) {
                    Button("Make Public") { store.setPrivate(false) }
                } message: {
                    let waiting = social.connections.requests.count
                    Text("Anyone will be able to see your lists and activity\(waiting == 0 ? "." : waiting == 1 ? ", and the request waiting will be approved." : ", and the \(waiting) requests waiting will be approved.")")
                }
                .id(me.uid)
            } else if social.state == .needsUsername {
                Button("Pick a username", systemImage: "at") { sheet = .username }
            }
        }
        Section {
            Button("Sign Out", role: .destructive) {
                isBusy = true
                Task { await account.signOut(); isBusy = false }
            }
            .disabled(isBusy)
        }
        Section {
            Button("Delete Account", role: .destructive) { sheet = .delete }.disabled(isBusy)
        } footer: {
            Text("Removes your account and rankings for good.")
        }
    }

    @ViewBuilder private var signedOut: some View {
        if let notice = account.notice { Section { Text(notice) } }
        Section {
            if account.canUseGoogle {
                Button("Sign in with Google") { run { try await account.signInWithGoogle() } }
            }
            TextField("Email", text: $email)
                .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField("Password", text: $password).textContentType(.password)
            Button("Sign In") { run { try await account.signIn(email: email, password: password) } }
                .disabled(email.isEmpty || password.isEmpty)
            Button("Forgot password?") {
                let address = email.trimmingCharacters(in: .whitespaces)
                guard !address.isEmpty else { return problem = "Enter your email first." }
                run {
                    try await account.sendPasswordReset(to: address)
                    account.notice = "If that email has an account, a link to reset the password is on its way."
                }
            }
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
