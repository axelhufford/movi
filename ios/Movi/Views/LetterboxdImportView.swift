import MoviCore
import SwiftUI
import UniformTypeIdentifiers

/// Brings in the films rated on Letterboxd, as the website does. Only adds: nothing
/// ranked already leaves or moves, and there's no "replace all" as on the website.
struct LetterboxdImportView: View {
    @Environment(LibraryStore.self) private var store
    @Environment(\.titleSource) private var source
    @State private var step = Step.start
    @State private var isPicking = false
    @State private var problem: String?
    @State private var showMissed = false

    private enum Step {
        case start
        case matching(done: Int, of: Int)
        case found(matches: [ImportMatch], missed: [String])
        case added([Title])
    }

    private let theme = Theme.of(.movies)

    var body: some View {
        List { content }
            .navigationTitle("Letterboxd")
            .navigationBarTitleDisplayMode(.inline)
            .fileImporter(isPresented: $isPicking, allowedContentTypes: [.zip, .commaSeparatedText, .plainText]) { result in
                switch result {
                case .success(let url): Task { await read(url) }
                case .failure: problem = "That file couldn't be opened."
                }
            }
            .interactiveDismissDisabled(isMatching)
            .navigationBarBackButtonHidden(isMatching)
    }

    private var isMatching: Bool { if case .matching = step { true } else { false } }

    @ViewBuilder private var content: some View {
        switch step {
        case .start:
            Section {
                Text("Bring in the films you've rated on Letterboxd. Each is placed by its stars among what you've ranked: five stars near the top, half a star near the bottom.")
                Text("Nothing you've ranked is removed or moved.").foregroundStyle(.secondary)
            }
            Section {
                Text("1. On Letterboxd's website, signed in, open Settings, then Data, and export your data.")
                Link("Open Letterboxd's data page", destination: URL(string: "https://letterboxd.com/settings/data/")!)
                Text("2. Safari saves a ZIP file to Downloads in the Files app.")
                Text("3. Choose it here. If Files has already opened it into a folder, choose ratings.csv inside.")
            } header: {
                Text("How")
            }
            Section {
                Button("Choose File", systemImage: "doc.zipper") { problem = nil; isPicking = true }
            } footer: {
                if let problem { Text(problem).foregroundStyle(.red) }
            }
        case .matching(let done, let total):
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Finding your films…").font(.headline)
                    ProgressView(value: Double(done), total: Double(max(total, 1)))
                    Text("\(done) of \(total)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                .padding(.vertical, 6)
            } footer: {
                Text("Keep this screen open until it's done.")
            }
        case .found(let matches, let missed):
            found(matches, missed)
        case .added(let titles):
            Section {
                Label("Added \(titles.count) \(titles.count == 1 ? "film" : "films") to your ranking.", systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
            } footer: {
                Text("Re-rank any of them from My Ranking to place them exactly.")
            }
            Section {
                Button("Undo", role: .destructive) {
                    for title in titles { store.remove(title.id, from: .movies) }
                    withAnimation { step = .start }
                }
            } footer: {
                Text("Takes these \(titles.count) films off your ranking again.")
            }
        }
    }

    @ViewBuilder private func found(_ matches: [ImportMatch], _ missed: [String]) -> some View {
        let ranked = Set(store.ranked(.movies).map(\.id))
        let new = orderMatches(matches).filter { !ranked.contains($0.title.id) }
        Section {
            Text("Found \(matches.count) of \(matches.count + missed.count) films on TMDB.")
            if !missed.isEmpty {
                DisclosureGroup("\(missed.count) not found", isExpanded: $showMissed) {
                    ForEach(Array(missed.enumerated()), id: \.offset) { Text($0.element).font(.subheadline).foregroundStyle(.secondary) }
                }
            }
        }
        if new.isEmpty {
            Section { Text("All of them are already in your ranking.") }
            Section { Button("Choose Another File") { step = .start } }
        } else {
            Section {
                ForEach(new.prefix(5), id: \.title.id) { match in
                    HStack {
                        TitleRow(title: match.title, theme: theme)
                        Text(stars(match.lbRating)).font(.caption).foregroundStyle(theme.scoreMid)
                    }
                }
                if new.count > 5 { Text("and \(new.count - 5) more").foregroundStyle(.secondary) }
            } header: {
                Text("New to your ranking")
            }
            Section {
                Button {
                    let added = store.importMovies(matches)
                    withAnimation { step = .added(added) }
                } label: {
                    Text("Add \(new.count) \(new.count == 1 ? "Film" : "Films")").bold().frame(maxWidth: .infinity)
                }
                Button("Cancel", role: .cancel) { step = .start }.frame(maxWidth: .infinity)
            } footer: {
                if matches.count - new.count == 1 { Text("1 you've ranked already stays where it is.") }
                else if matches.count > new.count { Text("\(matches.count - new.count) you've ranked already stay where they are.") }
            }
        }
    }

    private func stars(_ rating: Double) -> String {
        String(repeating: "★", count: Int(rating)) + (rating.truncatingRemainder(dividingBy: 1) >= 0.5 ? "½" : "")
    }

    private func read(_ url: URL) async {
        let entries: [LetterboxdEntry]
        do {
            let opened = url.startAccessingSecurityScopedResource()
            defer { if opened { url.stopAccessingSecurityScopedResource() } }
            let data = try Data(contentsOf: url)
            let text: String
            if url.pathExtension.lowercased() == "csv" {
                text = String(decoding: data, as: UTF8.self)
            } else {
                let zip = try ZipArchive(data)
                guard let name = ratingsFileName(zip.names) else { throw LetterboxdProblem(message: "This ZIP file has no ratings.csv. Is it Letterboxd's export?") }
                text = String(decoding: try zip.file(name), as: UTF8.self)
            }
            entries = try parseLetterboxdRatings(text)
        } catch let error as LetterboxdProblem {
            return problem = error.message == "CSV file is empty" ? "There are no ratings in this file." : "This doesn't look like Letterboxd's ratings."
        } catch let error as ZipArchive.Problem {
            return problem = error.message
        } catch {
            return problem = "That file couldn't be read."
        }
        guard !entries.isEmpty else { return problem = "There are no rated films in this file." }
        await match(entries)
    }

    /// Looks each film up on TMDB, a few at a time.
    private func match(_ entries: [LetterboxdEntry]) async {
        var matches: [ImportMatch] = [], missed: [String] = [], done = 0
        step = .matching(done: 0, of: entries.count)
        for batch in stride(from: 0, to: entries.count, by: 4).map({ Array(entries[$0..<min($0 + 4, entries.count)]) }) {
            let found = await withTaskGroup(of: (Int, Title?).self) { group in
                for (index, entry) in batch.enumerated() { group.addTask { (index, await lookUp(entry)) } }
                var found = [Title?](repeating: nil, count: batch.count)
                for await (index, title) in group { found[index] = title }
                return found
            }
            guard !Task.isCancelled else { return }
            for (entry, title) in zip(batch, found) {
                if let title { matches.append(ImportMatch(title: title, lbRating: entry.lbRating)) }
                else { missed.append(entry.year.isEmpty ? entry.title : "\(entry.title) (\(entry.year))") }
            }
            done += batch.count
            step = .matching(done: done, of: entries.count)
        }
        withAnimation { step = .found(matches: matches, missed: missed) }
    }

    /// TMDB's first answer for the name and year, or for the name alone.
    private func lookUp(_ entry: LetterboxdEntry) async -> Title? {
        let source = source
        for year in entry.year.isEmpty ? [""] : [entry.year, ""] {
            if let title = try? await source.page(.search(entry.title, isTV: false, year: year), 1, isTV: false).titles.first { return title }
        }
        return nil
    }
}
