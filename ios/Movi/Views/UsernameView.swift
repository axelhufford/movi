import MoviCore
import SwiftUI

/// Picks a username, or changes it and the name shown.
struct UsernameView: View {
    /// Nil for an account's first.
    let current: Person?
    @Environment(Account.self) private var account
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// As typed. Tidying it in place would fight with the keyboard.
    @State private var typed = ""
    @State private var name = ""
    /// Nil until chosen here.
    @State private var choice: Bool?
    @State private var check = Check.none
    @State private var problem: String?
    @State private var isBusy = false

    private enum Check: Equatable { case none, checking, available, taken, failed }

    private var username: String { cleanUsername(typed) }
    private var isSame: Bool { username == current?.username }
    private var isUnchanged: Bool { isSame && name.trimmingCharacters(in: .whitespacesAndNewlines) == current?.displayName }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 2) {
                        Text("@").foregroundStyle(.secondary)
                        TextField("username", text: $typed)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.username)
                    }
                } header: {
                    Text("Username")
                } footer: {
                    Text(username == typed || username.isEmpty ? status : "@\(username): \(status)").foregroundStyle(check == .available && usernameProblem(username) == nil ? Theme.good : Color.secondary)
                }
                Section {
                    TextField("Name", text: $name).textContentType(.name)
                } header: {
                    Text("Name")
                } footer: {
                    Text("Others see your name, username and photo. By saving you agree to [Movirank’s rules](https://movirank.com/support#rules): no harassment, hateful or sexual content, or pretending to be someone else. Accounts that break them are removed.")
                }
                if current == nil {
                    Section {
                        Picker("Who can see your rankings?", selection: Binding { choice ?? store.library.isPrivate } set: { choice = $0 }) {
                            Text("Everyone").tag(false)
                            Text("Followers you approve").tag(true)
                        }
                        .pickerStyle(.inline).labelsHidden()
                    } header: {
                        Text("Who can see your rankings?")
                    } footer: {
                        Text("Your name, username, photo and how many titles you’ve ranked are always visible. You can change this later.")
                    }
                }
                if let problem { Section { Text(problem).foregroundStyle(Theme.problem) } }
            }
            .disabled(isBusy)
            .navigationTitle(current == nil ? "Pick a username" : "Edit profile")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(current == nil ? "Later" : "Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }.disabled(isBusy || isUnchanged || !(isSame || check == .available) || usernameProblem(username) != nil)
                }
            }
        }
        .announces(problem)
        .interactiveDismissDisabled(isBusy)
        .task { await begin() }
        .task(id: username) { await verify() }
    }

    private var status: String {
        if let problem = usernameProblem(username) { return username.isEmpty ? "Use 3 to 20 letters, numbers or underscores." : problem }
        if isSame { return "This is your username." }
        return switch check {
        case .none, .checking: "Checking…"
        case .available: "Available"
        case .taken: "That username is taken."
        case .failed: "Couldn’t check. Try again in a moment."
        }
    }

    private func begin() async {
        if let current {
            typed = current.username
            name = current.displayName
            return
        }
        let suggested = account.suggestedName == "Anonymous" ? "" : account.suggestedName
        name = suggested
        for suggestion in suggestUsernames(suggested, count: 6) {
            guard (try? await social.isFree(suggestion)) == true else { continue }
            if typed.isEmpty { typed = suggestion }
            return
        }
    }

    private func verify() async {
        check = .none
        guard usernameProblem(username) == nil, !isSame else { return }
        check = .checking
        guard (try? await Task.sleep(for: .milliseconds(400))) != nil else { return }
        do {
            let isFree = try await social.isFree(username)
            if !Task.isCancelled { check = isFree ? .available : .taken }
        } catch {
            if !Task.isCancelled { check = .failed }
        }
    }

    private func save() {
        if let wrong = displayNameProblem(name) { return problem = wrong }
        isBusy = true
        problem = nil
        Task {
            do {
                if isSame { try await account.rename(name) } else { try await account.claim(username, name: name, choice: choice) }
                dismiss()
            } catch SocialError.taken {
                problem = "Someone just took that username. Try another."
                check = .taken
            } catch {
                problem = "Couldn’t save. Check your connection and try again."
            }
            isBusy = false
        }
    }
}
