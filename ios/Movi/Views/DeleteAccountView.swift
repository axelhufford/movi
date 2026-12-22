import CoreTransferable
import MoviCore
import SwiftUI
import UniformTypeIdentifiers

/// Explains what goes, asks for it to be typed, and deletes the account.
struct DeleteAccountView: View {
    /// Taken when opened: it goes while deleting.
    let username: String?
    @Environment(Account.self) private var account
    @Environment(LibraryStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var isBusy = false

    private var isReady: Bool { confirmsDeletion(typed, username) && (account.proof != .password || !password.isEmpty) }

    var body: some View {
        let count = store.library.movies.count + store.library.tvShows.count
        NavigationStack {
            Form {
                Section {
                    Text("This can’t be undone.").font(.headline)
                    Text("It removes your \(count == 0 ? "" : count == 1 ? "1 ranked title, your " : "\(count) ranked titles, your ")watchlists, diary, backups, posts, reviews, likes, followers and who you follow\(username.map { ", and frees @\($0)" } ?? ""). They go from this phone too.")
                    Text("Copies on your other devices stay there until you clear them, but can’t be uploaded again.").font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    ShareLink("Save a copy of my rankings first", item: RankingsCopy(store.library), preview: SharePreview("Movirank rankings"))
                }
                Section {
                    // Not the phrase itself: that looks as if it were already typed.
                    TextField("Type it here", text: $typed)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .accessibilityLabel("Type \(deletionPhrase(username)) to confirm")
                    if account.proof == .password { SecureField("Your password", text: $password).textContentType(.password) }
                } header: {
                    Text("Type \(deletionPhrase(username)) to confirm").textCase(nil)
                } footer: {
                    if account.proof != .password { Text("You’ll be asked to sign in with \(account.proof == .apple ? "Apple" : "Google") once more.") }
                }
                if let problem { Section { Text(problem).foregroundStyle(Theme.problem) } }
                Section {
                    Button(role: .destructive) { delete() } label: {
                        HStack {
                            Text(isBusy ? "Deleting…" : "Delete my account").bold()
                            if isBusy {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(!isReady || isBusy)
                }
            }
            .navigationTitle("Delete account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(isBusy) } }
        }
        .announces(problem)
        .interactiveDismissDisabled(isBusy)
    }

    private func delete() {
        isBusy = true
        problem = nil
        Task {
            do {
                try await account.delete(password: account.proof == .password ? password : nil)
                dismiss()
            } catch let error as Account.NotConfirmed {
                let provider = account.proof == .apple ? "Apple" : "Google"
                problem = switch error {
                case .cancelled: "Sign in with \(provider) to continue. Nothing was deleted."
                case .wrongPassword: "That password isn’t right."
                case .wrongAccount: "That’s a different \(provider) account. Choose the one you use here."
                case .tooManyTries: "Too many attempts. Please try again later."
                case .noConnection: "Couldn’t confirm it’s you. Check your connection and try again. Nothing was deleted."
                }
            } catch {
                problem = "Couldn’t finish. Your rankings are still here. Check your connection and try again."
            }
            password = ""
            isBusy = false
        }
    }
}

/// A copy to keep, as a file. The same as the website's.
struct RankingsCopy: Transferable {
    let data: Data

    init(_ library: Library, now: Date = .now) {
        struct Entry: Encodable { let id: TitleID; let title, year, genre: String }
        struct Copy: Encodable { let app: String; let savedAt: Date; let movies, tvShows, watchlist, tvWatchlist: [Entry] }
        func entries(_ titles: [Title]) -> [Entry] { titles.map { Entry(id: $0.id, title: $0.title, year: $0.year, genre: $0.genre) } }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
        encoder.dateEncodingStrategy = .iso8601
        data = (try? encoder.encode(Copy(app: "Movi", savedAt: now, movies: entries(library.movies), tvShows: entries(library.tvShows),
                                         watchlist: entries(library.watchlist), tvWatchlist: entries(library.tvWatchlist)))) ?? Data()
    }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .json) { $0.data }.suggestedFileName("Movirank rankings.json")
    }
}
