import MoviCore

nonisolated enum MediaKind: String, CaseIterable, Identifiable {
    case movies = "Movies", tv = "TV Shows"
    var id: Self { self }
    var noun: String { self == .movies ? "movie" : "TV show" }
    var nouns: String { self == .movies ? "movies" : "TV shows" }
    var ranked: ListName { self == .movies ? .movies : .tvShows }
    var rough: WritableKeyPath<RoughSpots, Set<String>> { self == .movies ? \.movies : \.tvShows }
    var watchlist: ListName { self == .movies ? .watchlist : .tvWatchlist }
}
