import Foundation
import MoviCore

nonisolated enum WidgetList: String, Codable, Sendable { case ranked, watchlist }

/// What a widget can show: the start of each list. The app leaves this copy where the
/// widget can read it; the lists themselves stay where they are.
nonisolated struct WidgetSnapshot: Codable, Equatable, Sendable {
    struct Item: Codable, Hashable, Identifiable, Sendable {
        let id, title, year: String
        let poster: String?
        /// For ranked titles.
        let rank: Int?
        let score: Double?
    }

    struct Part: Codable, Equatable, Sendable {
        var items: [Item] = []
        var count = 0
    }

    private(set) var movies = Part(), tvShows = Part(), movieWatchlist = Part(), tvWatchlist = Part()

    static let length = 8

    init(_ library: Library) {
        func ranked(_ list: [Title]) -> Part {
            Part(items: list.prefix(Self.length).enumerated().map { index, title in
                Item(id: title.id.description, title: title.title, year: title.year, poster: title.poster, rank: index + 1, score: score(index: index, total: list.count))
            }, count: list.count)
        }
        // Newest first, as in the app.
        func waiting(_ list: [Title]) -> Part {
            Part(items: list.suffix(Self.length).reversed().map { Item(id: $0.id.description, title: $0.title, year: $0.year, poster: $0.poster, rank: nil, score: nil) }, count: list.count)
        }
        movies = ranked(library.movies)
        tvShows = ranked(library.tvShows)
        movieWatchlist = waiting(library.watchlist)
        tvWatchlist = waiting(library.tvWatchlist)
    }

    func part(_ list: WidgetList, _ kind: MediaKind) -> Part {
        switch (list, kind) {
        case (.ranked, .movies): movies
        case (.ranked, .tv): tvShows
        case (.watchlist, .movies): movieWatchlist
        case (.watchlist, .tv): tvWatchlist
        }
    }

    // MARK: Where it is kept

    /// Shared by the app and the widget. Nil if this build can't share.
    static var folder: URL? { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.movirank.movi") }

    static func read(from folder: URL? = folder) -> WidgetSnapshot? {
        guard let file = folder?.appending(path: "widget.json"), let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    /// False when it already says this.
    func write(to folder: URL? = folder) -> Bool {
        guard let folder, Self.read(from: folder) != self, let data = try? JSONEncoder().encode(self) else { return false }
        return (try? data.write(to: folder.appending(path: "widget.json"), options: .atomic)) != nil
    }
}

/// movirank://ranked/movies, which opens that list.
nonisolated struct WidgetLink: Equatable {
    let list: WidgetList
    let kind: MediaKind

    init(_ list: WidgetList, _ kind: MediaKind) {
        self.list = list
        self.kind = kind
    }

    init?(_ url: URL) {
        guard url.scheme == "movirank", let list = url.host().flatMap(WidgetList.init) else { return nil }
        switch url.lastPathComponent {
        case "movies": self.init(list, .movies)
        case "tv": self.init(list, .tv)
        default: return nil
        }
    }

    var url: URL { URL(string: "movirank://\(list.rawValue)/\(kind == .movies ? "movies" : "tv")")! }
}
