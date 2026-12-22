import Foundation
import MoviCore

/// Every genre of each ranked title, looked up at TMDB once and kept on the phone,
/// so a list can be sorted by genre. Only titles are looked up, nothing about the
/// person, and the profile itself never changes.
@MainActor @Observable
final class GenreBook {
    typealias LookUp = @Sendable (_ id: Int, _ isTV: Bool) async throws -> [String]

    private var known: [String: [String]] = [:]
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let lookUp: LookUp
    /// Being looked up now, so overlapping fills don't ask twice.
    @ObservationIgnored private var asking = Set<String>()

    /// TMDB allows far more, but a long list shouldn't crowd out posters.
    static let atOnce = 6
    /// How many answers to show together: each time some are shown, the whole list is drawn again.
    static let together = 40

    init(file: URL = URL.applicationSupportDirectory.appending(path: "genres.json"),
         lookUp: @escaping LookUp = { try await TMDB().genres($0, isTV: $1) }) {
        self.file = file
        self.lookUp = lookUp
        known = (try? JSONDecoder().decode([String: [String]].self, from: Data(contentsOf: file))) ?? [:]
    }

    /// The genres looked up for a title, or nil if it hasn't been yet.
    func genres(of id: TitleID, in kind: MediaKind) -> [String]? { known[Self.key(id, kind)] }

    /// Looks up the titles not known yet, a few at a time. A failed one is tried
    /// again next time; until then its stored genre stands in.
    func fill(_ titles: [Title], kind: MediaKind) async {
        // Another screen's lookup may hold some of these. When that screen goes, the rest
        // of its titles are left for this one.
        while !Task.isCancelled, titles.contains(where: { known[Self.key($0.id, kind)] == nil && asking.contains(Self.key($0.id, kind)) }) {
            try? await Task.sleep(for: .milliseconds(100))
        }
        guard !Task.isCancelled else { return }
        let missing = titles.compactMap { title -> Int? in
            guard case .tmdb(let number) = title.id else { return nil }
            let key = Self.key(title.id, kind)
            return known[key] == nil && !asking.contains(key) ? number : nil
        }
        guard !missing.isEmpty else { return }
        let keys = missing.map { Self.key(.tmdb($0), kind) }
        asking.formUnion(keys)
        defer { asking.subtract(keys) }
        let isTV = kind == .tv, lookUp = lookUp
        var queue = missing[...], found = 0, new: [String: [String]] = [:]
        await withTaskGroup(of: (Int, [String]?).self) { group in
            for _ in 0..<Self.atOnce {
                guard let id = queue.popFirst() else { break }
                group.addTask { (id, try? await lookUp(id, isTV)) }
            }
            for await (id, names) in group {
                if let names {
                    new[Self.key(.tmdb(id), kind)] = names
                    found += 1
                }
                if !Task.isCancelled, let next = queue.popFirst() {
                    group.addTask { (next, try? await lookUp(next, isTV)) }
                    if new.count < Self.together { continue }
                }
                // The last few don't wait for each other.
                if !new.isEmpty { known.merge(new) { $1 } }
                new = [:]
            }
        }
        if found > 0 { save() }
    }

    private func save() {
        guard let data = try? JSONEncoder().encode(known) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: file, options: .atomic)
    }

    private static func key(_ id: TitleID, _ kind: MediaKind) -> String { "\(kind == .tv ? "tv" : "movie"):\(id)" }
}
