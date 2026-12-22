import MoviCore
import SwiftUI

/// The copies kept of your lists, and bringing one back. As the website's Backups.
struct BackupsView: View {
    @Environment(Account.self) private var account
    @Environment(LibraryStore.self) private var store
    @State private var backups: [Backup]?
    @State private var failed = false
    @State private var restoring: Backup?
    @State private var said: String?

    var body: some View {
        List {
            Section {
                Text("A copy of your rankings is kept each day you use Movirank, and before a big removal. Restoring brings back missing titles and that copy’s order. Anything you’ve ranked since stays.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            if let said {
                Section { Label(said, systemImage: store.loadError == nil ? "checkmark.circle.fill" : "exclamationmark.triangle").foregroundStyle(store.loadError == nil ? Theme.good : Theme.problem) }
            }
            if let backups {
                if backups.isEmpty {
                    Section { Text("No backups yet.").foregroundStyle(.secondary) }
                } else {
                    Section { ForEach(backups) { row($0) } }
                }
            } else if failed {
                Section {
                    Label("Couldn’t load your backups. Check your connection and try again.", systemImage: "wifi.slash").foregroundStyle(.secondary)
                    Button("Try again") { Task { await load() } }
                }
            } else {
                Section { ProgressView().frame(maxWidth: .infinity) }
            }
        }
        .navigationTitle("Backups")
        .navigationBarTitleDisplayMode(.inline)
        .announces(said)
        .task { await load() }
        .refreshable { await load() }
        .confirmationDialog(restoring.map { "Restore \(name($0))?" } ?? "", isPresented: Binding { restoring != nil } set: { if !$0 { restoring = nil } },
                            titleVisibility: .visible, presenting: restoring) { backup in
            Button("Restore") {
                guard let back = store.restore(backup.library) else {
                    // Nothing is restored over lists that can't be read.
                    return withAnimation { said = store.loadError ?? "That backup couldn’t be restored." }
                }
                withAnimation { said = back == 0 ? "Order restored. No titles were missing." : "Brought back \(back) \(back == 1 ? "title" : "titles")." }
            }
        } message: { _ in
            Text("Missing titles come back, and your lists take that copy’s order. Nothing you’ve ranked since is removed.")
        }
    }

    private func load() async {
        failed = false
        do { backups = try await account.backups() } catch is CancellationError {} catch { failed = backups == nil }
    }

    /// The day here, with the time for one made before a removal, and for any others from
    /// the same day here: two UTC days can be one.
    private func name(_ backup: Backup) -> String {
        guard let date = backup.date else { return backup.label }
        let day = date.formatted(.dateTime.month(.wide).day().year())
        let sameDay = (backups ?? []).filter { $0.date.map { Calendar.current.isDate($0, inSameDayAs: date) } ?? false }
        return backup.isBeforeRemoval || sameDay.count > 1 ? "\(day), \(date.formatted(.dateTime.hour().minute()))" : day
    }

    private func row(_ backup: Backup) -> some View {
        let movies = backup.library.movies.count, shows = backup.library.tvShows.count
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(name(backup) + (backup.isBeforeRemoval ? ", before a big removal" : ""))
                Text("\(movies) \(movies == 1 ? "movie" : "movies"), \(shows) \(shows == 1 ? "show" : "shows")")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button("Restore") { restoring = backup }.buttonStyle(.bordered)
                .accessibilityLabel("Restore \(name(backup))")
        }
        .disabled(store.status == .loading)
    }
}
