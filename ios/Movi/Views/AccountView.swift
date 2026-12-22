import FirebaseAuth
import MoviCore
import SwiftUI

struct AccountView: View {
    @Environment(Account.self) private var account
    @Environment(LibraryStore.self) private var store
    @Environment(Social.self) private var social
    @Environment(Push.self) private var push
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var pushProblem: String?
    @State private var email = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var isBusy = false
    @State private var sheet: Sheet?
    @State private var isGoingPublic = false
    @State private var hasAccount = false

    private enum Sheet: String, Identifiable {
        case username, invite, delete
        var id: Self { self }
    }

    var body: some View {
        NavigationStack {
            Form {
                if !account.isAvailable {
                    Section { Text("Sign-in isn’t set up in this build. Your rankings are saved on this phone.") }
                    rankings
                } else if account.uid != nil {
                    signedIn
                } else if account.isUndecided {
                    undecided
                } else {
                    signedOut
                }
                Section { NavigationLink("About Movirank") { AboutView() } }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            // Whoever signs in next starts with empty fields, and with the question unanswered.
            .onChange(of: account.uid) { _, uid in
                password = ""
                guard uid == nil else { return }
                email = ""
                problem = nil
                hasAccount = false
            }
            .onChange(of: account.isUndecided) { hasAccount = false }
            .announces(problem)
            .announces(pushProblem)
            // Signed out, the notice behind this sheet says it.
            .announces(account.uid == nil ? nil : account.notice)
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
            // Lists that can't be read aren't syncing, whatever the account.
            if store.loadError != nil {
                ProblemLabel()
            } else {
                let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout())
                layout {
                    Text("Rankings")
                    if !textSize.isAccessibilitySize { Spacer() }
                    SyncLabel(status: store.status)
                }
                .accessibilityElement(children: .combine)
            }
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
                    Button("Make public") { store.setPrivate(false) }
                } message: {
                    let waiting = social.connections.requests.count
                    Text("Anyone will be able to see your lists and activity\(waiting == 0 ? "." : waiting == 1 ? ", and the request waiting will be approved." : ", and the \(waiting) requests waiting will be approved.")")
                }
                .id(me.uid)
            } else if social.state == .needsUsername {
                Button("Pick a username", systemImage: "at") { sheet = .username }
            }
        }
        if social.me != nil { notifications }
        rankings
        methods
        Section {
            Button("Sign out", role: .destructive) {
                isBusy = true
                // Whatever it said was for this account.
                account.notice = nil
                Task { await account.signOut(); isBusy = false }
            }
            .disabled(isBusy)
        }
        Section {
            Button("Delete account", role: .destructive) { sheet = .delete }.disabled(isBusy)
        } footer: {
            Text("Removes your account and rankings for good.")
        }
    }

    /// Which notifications come to this phone.
    private var notifications: some View {
        Section {
            switch push.permission {
            case .notDetermined:
                Button("Turn on notifications", systemImage: "bell") { Task { await push.ask() } }
            case .denied:
                Button("Turn on in Settings", systemImage: "bell.slash") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            default:
                ForEach(Push.Kind.allCases) { kind in
                    Toggle(isOn: Binding { push.isOn(kind) } set: { on in
                        pushProblem = nil
                        Task { pushProblem = await push.set(kind, on: on) }
                    }) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(kind.label)
                            if let detail = kind.detail { Text(detail).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }
            }
        } header: {
            Text("Notifications")
        } footer: {
            if let pushProblem { Text(pushProblem).foregroundStyle(Theme.problem) }
            else if push.permission == .denied { Text("Notifications for Movirank are off in the Settings app.") }
        }
    }

    /// Bringing rankings in, and back.
    private var rankings: some View {
        Section("My Ranking") {
            NavigationLink { LetterboxdImportView() } label: { Label("Import from Letterboxd", systemImage: "square.and.arrow.down") }
            // Copies are kept with the account.
            if account.uid != nil {
                NavigationLink { BackupsView() } label: { Label("Restore an earlier version", systemImage: "clock.arrow.circlepath") }
            }
        }
    }

    @ViewBuilder private var signedOut: some View {
        if let notice = account.notice { Section { Text(notice) } }
        Section {
            AppleButton { run(with: "Apple") { try await account.signInWithApple() } }
                .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
        }
        .listSectionSpacing(.compact)
        Section {
            if account.canUseGoogle {
                Button("Sign in with Google") { run(with: "Google") { try await account.signInWithGoogle() } }
            }
            TextField("Email", text: $email)
                .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField("Password", text: $password).textContentType(.password)
            Button("Sign in") { run { try await account.signIn(email: address, password: password) } }
                .disabled(address.isEmpty || password.isEmpty)
            Button("Forgot password?") {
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
                if let problem { Text(problem).foregroundStyle(Theme.problem) }
                Text("Use your movirank.com account to bring your rankings here. Anything ranked on this phone is kept and added.")
            }
        }
        .disabled(isBusy)
        rankings
    }

    /// For an Apple Account that is new to Movi.
    @ViewBuilder private var undecided: some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Text("Have you used Movirank before?").font(.headline)
                Text("This Apple Account is new to Movirank. If you have an account here or on movirank.com, sign in to it so your rankings stay together.").font(.subheadline).foregroundStyle(.secondary)
            }
            Button("I’m new here") { account.startNew() }
            Button("I already have an account") { withAnimation { hasAccount = true } }
        } footer: {
            if !hasAccount, let problem { Text(problem).foregroundStyle(Theme.problem) }
        }
        .disabled(isBusy)
        if hasAccount {
            Section {
                if account.canUseGoogle {
                    Button("Sign in with Google") { run(with: "Google") { try await account.join(.google) } }
                }
                TextField("Email", text: $email)
                    .textContentType(.username).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Password", text: $password).textContentType(.password)
                Button("Sign in") { run { try await account.join(.email(address, password: password)) } }.disabled(address.isEmpty || password.isEmpty)
            } header: {
                Text("Sign in to your account")
            } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    if let problem { Text(problem).foregroundStyle(Theme.problem) }
                    Text("Apple then asks once more, to add it to your account.")
                }
            }
            .disabled(isBusy)
        }
        Section { Button("Cancel", role: .cancel) { account.leaveUndecided() }.disabled(isBusy) }
    }

    /// How they can sign in, and adding another way.
    private var methods: some View {
        Section {
            ForEach(account.providers, id: \.self) { provider in
                Label(provider == "apple.com" ? "Apple" : provider == "google.com" ? "Google" : "Email and password", systemImage: "checkmark.circle.fill")
            }
            if !account.providers.contains("apple.com") { Button("Add Sign in with Apple") { run(with: "Apple") { try await account.addApple() } } }
            if !account.providers.contains("google.com"), account.canUseGoogle { Button("Add Sign in with Google") { run(with: "Google") { try await account.addGoogle() } } }
        } header: {
            Text("Sign-in methods")
        } footer: {
            if problem != nil || account.notice != nil {
                VStack(alignment: .leading, spacing: 6) {
                    if let problem { Text(problem).foregroundStyle(Theme.problem) }
                    if let notice = account.notice { Text(notice) }
                }
            }
        }
        .disabled(isBusy)
    }

    /// Without the space a keyboard's suggestion leaves after it.
    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// `provider` is whose sign-in it is, when it's one.
    private func run(with provider: String? = nil, _ action: @escaping () async throws -> Void) {
        isBusy = true
        problem = nil
        Task {
            do { try await action() } catch { problem = Self.describe(error, provider) }
            password = ""
            isBusy = false
        }
    }

    private static func describe(_ error: any Error, _ provider: String?) -> String? {
        switch error {
        case is AppleSignIn.Cancelled: return nil
        case is AppleSignIn.Failed: return "Couldn’t sign in with Apple. Please try again."
        case Account.JoinProblem.notFound: return "That account isn’t on Movirank yet. Choose another, or start new."
        case Account.JoinProblem.inUse: return "This Apple Account has been used on Movirank since, so you’re signed in with it."
        case Account.AddProblem.taken: return "That already belongs to another Movirank account, so it can’t be added to this one."
        default: break
        }
        let error = error as NSError
        if error.domain == "com.google.GIDSignIn" && error.code == -5 { return nil } // cancelled
        guard error.domain == AuthErrorDomain, let code = AuthErrorCode(rawValue: error.code) else { return "Something went wrong. Please try again." }
        switch code {
        case .wrongPassword, .invalidCredential, .userNotFound: return "Incorrect email or password."
        case .invalidEmail: return "Please enter a valid email address."
        case .tooManyRequests: return "Too many attempts. Please try again later."
        case .userDisabled: return "This account has been removed. If you think that’s a mistake, see movirank.com/support."
        case .accountExistsWithDifferentCredential: return "You already have a Movirank account with that email. Sign in the way you did before, then add \(provider ?? "Apple") under Sign-in methods."
        case .networkError: return "Couldn’t connect. Check your connection and try again."
        default: return "Something went wrong. Please try again."
        }
    }
}

struct SyncLabel: View {
    let status: SyncStatus

    var body: some View {
        switch status {
        case .synced: Label("Synced", systemImage: "checkmark.circle.fill").foregroundStyle(Theme.good)
        case .saving: Label("Saving…", systemImage: "arrow.triangle.2.circlepath").foregroundStyle(.secondary)
        case .loading: Label("Syncing…", systemImage: "arrow.triangle.2.circlepath").foregroundStyle(.secondary)
        case .waiting: Label("Waiting to sync", systemImage: "exclamationmark.icloud").foregroundStyle(Theme.caution)
        case .signedOut: Text("Signed out").foregroundStyle(.secondary)
        }
    }
}
