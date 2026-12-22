import MoviCore
import SwiftUI
import UniformTypeIdentifiers

/// Brings in the movies rated on Letterboxd, as the website does. Only adds: nothing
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
        /// `unreached` are the ones TMDB couldn't be asked about.
        case found(matches: [ImportMatch], missed: [String], unreached: [LetterboxdEntry])
        case added([Title])
    }

    private let theme = Theme.of(.movies)

    var body: some View {
        List { content }
            .navigationTitle("Import from Letterboxd")
            .navigationBarTitleDisplayMode(.inline)
            .fileImporter(isPresented: $isPicking, allowedContentTypes: [.zip, .commaSeparatedText, .plainText]) { result in
                switch result {
                case .success(let url): Task { await read(url) }
                case .failure: problem = "That file couldn’t be opened."
                }
            }
            .announces(problem)
            .interactiveDismissDisabled(isMatching)
            .navigationBarBackButtonHidden(isMatching)
    }

    private var isMatching: Bool { if case .matching = step { true } else { false } }

    @ViewBuilder private var content: some View {
        switch step {
        case .start:
            Section {
                Text("Bring in the movies you’ve rated on Letterboxd. Each is placed by its stars among what you’ve ranked: five stars near the top, half a star near the bottom.")
                Text("Nothing you’ve ranked is removed or moved.").foregroundStyle(.secondary)
            }
            Section {
                Text("1. On Letterboxd’s website, signed in, open Settings, then Data, and export your data.")
                Link("Open Letterboxd’s data page", destination: URL(string: "https://letterboxd.com/settings/data/")!)
                Text("2. Safari saves a ZIP file to Downloads in the Files app.")
                Text("3. Choose it here. If Files has already opened it into a folder, choose ratings.csv inside.")
            } header: {
                Text("How")
            }
            Section {
                Button("Choose file", systemImage: "doc.zipper") { problem = nil; isPicking = true }
            } footer: {
                if let problem { Text(problem).foregroundStyle(Theme.problem) }
            }
        case .matching(let done, let total):
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Finding your movies…").font(.headline)
                    ProgressView(value: Double(done), total: Double(max(total, 1)))
                    Text("\(done) of \(total)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                .padding(.vertical, 6)
            } footer: {
                Text("Keep this screen open until it’s done.")
            }
        case .found(let matches, let missed, let unreached):
            found(matches, missed, unreached)
        case .added(let titles):
            Section {
                Label("Added \(titles.count) \(titles.count == 1 ? "movie" : "movies") to your ranking.", systemImage: "checkmark.circle.fill")
                    .foregroundStyle(Theme.good)
            } footer: {
                Text("Re-rank any of them from My Ranking to place them exactly.")
            }
            Section {
                Button("Undo", role: .destructive) {
                    store.remove(titles.map(\.id), from: .movies)
                    withAnimation { step = .start }
                }
            } footer: {
                Text(titles.count == 1 ? "Takes it off your ranking again." : "Takes these \(titles.count) movies off your ranking again.")
            }
        }
    }

    @ViewBuilder private func found(_ matches: [ImportMatch], _ missed: [String], _ unreached: [LetterboxdEntry]) -> some View {
        let ranked = Set(store.ranked(.movies).map(\.id))
        // Each movie once, however often the file has it.
        let distinct = orderMatches(matches), new = distinct.filter { !ranked.contains($0.title.id) }
        let total = matches.count + missed.count + unreached.count
        if !unreached.isEmpty {
            Section {
                Text("Couldn’t reach TMDB\(unreached.count == total ? "" : " for \(unreached.count) of \(total) movies"). Check your connection and try again.")
                Button("Try again") { Task { await match(unreached, matches: matches, missed: missed) } }
            }
        }
        if unreached.count < total {
          Section {
            // Not while some couldn't be asked about: they may yet be found.
            if !matches.isEmpty || unreached.isEmpty {
                Text(matches.isEmpty ? "None of the movies in this file could be found on TMDB." : "Found \(matches.count) of \(total) \(total == 1 ? "movie" : "movies") on TMDB.")
            }
            if !missed.isEmpty {
                DisclosureGroup("\(missed.count) not found", isExpanded: $showMissed) {
                    ForEach(Array(missed.enumerated()), id: \.offset) { Text($0.element).font(.subheadline).foregroundStyle(.secondary) }
                }
            }
          }
        }
        if new.isEmpty {
            if !matches.isEmpty { Section { Text(distinct.count == 1 ? "It’s already in your ranking." : "All of them are already in your ranking.") } }
            Section { Button("Choose another file") { step = .start } }
        } else {
            Section {
                ForEach(new.prefix(5), id: \.title.id) { match in
                    HStack {
                        TitleRow(title: match.title, theme: theme)
                        Text(stars(match.lbRating)).font(.caption).foregroundStyle(theme.scoreMid)
                            .accessibilityLabel("\(match.lbRating.formatted(.number.locale(Locale(identifier: "en_US")))) stars")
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
                    Text("Add \(new.count) \(new.count == 1 ? "movie" : "movies")").bold().frame(maxWidth: .infinity)
                }
                Button("Cancel", role: .cancel) { step = .start }.frame(maxWidth: .infinity)
            } footer: {
                if distinct.count - new.count == 1 { Text("1 you’ve ranked already stays where it is.") }
                else if distinct.count > new.count { Text("\(distinct.count - new.count) you’ve ranked already stay where they are.") }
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
            // By what's in it: every ZIP file starts with PK, whatever it's called.
            if data.starts(with: Data("PK".utf8)) {
                let zip = try ZipArchive(data)
                guard let name = ratingsFileName(zip.names) else { return problem = "This ZIP file has no ratings.csv. Is it Letterboxd’s export?" }
                text = String(decoding: try zip.file(name), as: UTF8.self)
            } else {
                text = String(decoding: data, as: UTF8.self)
            }
            entries = try parseLetterboxdRatings(text)
        } catch let error as LetterboxdProblem {
            return problem = error.message == "CSV file is empty" ? "There are no ratings in this file." : "This doesn’t look like Letterboxd’s ratings."
        } catch let error as ZipArchive.Problem {
            return problem = error.message
        } catch {
            return problem = "That file couldn’t be read."
        }
        guard !entries.isEmpty else { return problem = "There are no rated movies in this file." }
        await match(entries)
    }

    /// Looks each movie up on TMDB, a few at a time. `matches` and `missed` are from an
    /// earlier try that couldn't reach it for all of them.
    private func match(_ entries: [LetterboxdEntry], matches: [ImportMatch] = [], missed: [String] = []) async {
        var matches = matches, missed = missed, unreached: [LetterboxdEntry] = [], done = 0
        step = .matching(done: 0, of: entries.count)
        for batch in stride(from: 0, to: entries.count, by: 4).map({ Array(entries[$0..<min($0 + 4, entries.count)]) }) {
            let answers = await withTaskGroup(of: (Int, Result<Title?, any Error>).self) { group in
                for (index, entry) in batch.enumerated() {
                    group.addTask {
                        do { return (index, .success(try await lookUp(entry))) } catch { return (index, .failure(error)) }
                    }
                }
                var answers = [Result<Title?, any Error>](repeating: .success(nil), count: batch.count)
                for await (index, answer) in group { answers[index] = answer }
                return answers
            }
            guard !Task.isCancelled else { return }
            for (entry, answer) in zip(batch, answers) {
                switch answer {
                case .success(let title?): matches.append(ImportMatch(title: title, lbRating: entry.lbRating))
                case .success(nil): missed.append(entry.year.isEmpty ? entry.title : "\(entry.title) (\(entry.year))")
                case .failure: unreached.append(entry)
                }
            }
            done += batch.count
            step = .matching(done: done, of: entries.count)
        }
        withAnimation { step = .found(matches: matches, missed: missed, unreached: unreached) }
    }

    /// TMDB's first answer for the name and year, or for the name alone when it has none.
    /// Throws when it couldn't be asked: another year's movie is no answer to that.
    private func lookUp(_ entry: LetterboxdEntry) async throws -> Title? {
        let source = source
        for year in entry.year.isEmpty ? [""] : [entry.year, ""] {
            if let title = try await source.page(.search(entry.title, isTV: false, year: year), 1, isTV: false).titles.first { return title }
        }
        return nil
    }
}
