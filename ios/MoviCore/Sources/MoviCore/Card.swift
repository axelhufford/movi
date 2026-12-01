/// The small public card others see. Mirrors src/core/people.mjs.
public struct CardFields: Equatable, Sendable {
    public let isPrivate: Bool
    public let movieCount: Int
    public let tvShowCount: Int
    /// Titles a public account can be matched on. Movies and shows have separate
    /// TMDB ids, so each is marked. Empty for a private account.
    public let top: [String]

    public init(_ library: Library) {
        func pick(_ list: [Title], _ mark: String) -> [String] {
            list.compactMap { if case .tmdb(let id) = $0.id { mark + String(id) } else { nil } }.prefix(40).map { $0 }
        }
        isPrivate = library.isPrivate
        movieCount = library.movies.count
        tvShowCount = library.tvShows.count
        top = library.isPrivate ? [] : pick(library.movies, "m") + pick(library.tvShows, "t")
    }
}

/// The one thing worth posting about a save, if any. Mirrors writeActivity in
/// src/app.jsx: joined, then a milestone, then the top 10, then a ranking.
public enum Announcement: Equatable, Sendable {
    case joined
    case milestone(Int)
    case topTen(isTV: Bool)
    case ranked(Title, rank: Int, isTV: Bool)

    static let milestones = [10, 25, 50, 100, 200, 500]

    public init?(edits: SyncEdits, library: Library, created: Bool) {
        if created { self = .joined; return }
        let total = library.movies.count, before = total - edits.addedMovies.count
        if let hit = Self.milestones.last(where: { before < $0 && total >= $0 }) { self = .milestone(hit); return }
        if edits.topMoviesChanged { self = .topTen(isTV: false); return }
        if let i = library.movies.firstIndex(where: { edits.addedMovies.contains($0.id) }) { self = .ranked(library.movies[i], rank: i + 1, isTV: false); return }
        if let i = library.tvShows.firstIndex(where: { edits.addedShows.contains($0.id) }) { self = .ranked(library.tvShows[i], rank: i + 1, isTV: true); return }
        if edits.topShowsChanged { self = .topTen(isTV: true); return }
        return nil
    }
}
