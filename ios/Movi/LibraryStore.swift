import Foundation
import MoviCore
import Observation

nonisolated enum MediaKind: String, CaseIterable, Identifiable {
    case movies = "Movies", tv = "TV Shows"
    var id: Self { self }
    var noun: String { self == .movies ? "movie" : "TV show" }
}

/// The lists on this phone. Saved to one file after every change.
@Observable
final class LibraryStore {
    private(set) var library: Library
    /// Set when the saved file exists but can't be read. Nothing is saved over it.
    private(set) var loadError: String?
    private(set) var saveError: String?
    private let file: URL

    init(file: URL = URL.applicationSupportDirectory.appending(path: "library.json")) {
        self.file = file
        library = Library()
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        do {
            library = try JSONDecoder().decode(Library.self, from: Data(contentsOf: file))
        } catch {
            loadError = "Your saved rankings couldn't be read. They are still on this phone and won't be changed."
        }
    }

    func ranked(_ kind: MediaKind) -> [Title] { kind == .movies ? library.movies : library.tvShows }

    /// Puts a title at a position, whether it is new or being re-ranked.
    func place(_ title: Title, at index: Int, in kind: MediaKind) {
        change(kind) { list, removed in
            // Keep what is already stored if the title was ranked before.
            let existing = list.first { $0.id == title.id }
            list.removeAll { $0.id == title.id }
            list.insert(existing ?? title, at: min(max(index, 0), list.count))
            removed.removeAll { $0 == title.id }
        }
    }

    /// The only way a title leaves a list. Recorded so a sync can tell it from a loss.
    func remove(_ id: TitleID, from kind: MediaKind) {
        change(kind) { list, removed in
            guard list.contains(where: { $0.id == id }) else { return }
            list.removeAll { $0.id == id }
            if !removed.contains(id) { removed.append(id) }
        }
    }

    func move(from source: IndexSet, to destination: Int, in kind: MediaKind) {
        change(kind) { list, _ in
            let moving = source.map { list[$0] }
            let target = destination - source.filter { $0 < destination }.count
            for index in source.sorted(by: >) { list.remove(at: index) }
            list.insert(contentsOf: moving, at: target)
        }
    }

    private func change(_ kind: MediaKind, _ edit: (inout [Title], inout [TitleID]) -> Void) {
        guard loadError == nil else { return }
        var edited = library
        switch kind {
        case .movies: edit(&edited.movies, &edited.removed.movies)
        case .tv: edit(&edited.tvShows, &edited.removed.tvShows)
        }
        guard edited != library else { return }
        library = edited
        save()
    }

    private func save() {
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(library).write(to: file, options: .atomic)
            saveError = nil
        } catch {
            saveError = "Couldn't save your latest change. Check that this phone has free space."
        }
    }
}
