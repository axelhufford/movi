import AppIntents
import SwiftUI
import WidgetKit

@main
struct MoviWidgets: WidgetBundle {
    var body: some Widget {
        RankedWidget()
        WatchlistWidget()
    }
}

struct RankedWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "ranked", intent: ChooseKind.self, provider: Provider(list: .ranked)) { WidgetView(entry: $0) }
            .configurationDisplayName("Top Ranked")
            .description("The top of your movie or TV ranking.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct WatchlistWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "watchlist", intent: ChooseKind.self, provider: Provider(list: .watchlist)) { WidgetView(entry: $0) }
            .configurationDisplayName("Watchlist")
            .description("What you want to watch, newest first.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

/// Movies or TV shows, chosen by editing the widget.
struct ChooseKind: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose a list"
    @Parameter(title: "Show", default: .movies) var kind: KindChoice
}

enum KindChoice: String, AppEnum {
    case movies, tv
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "List"
    static let caseDisplayRepresentations: [KindChoice: DisplayRepresentation] = [.movies: "Movies", .tv: "TV Shows"]
    var kind: MediaKind { self == .movies ? .movies : .tv }
}

struct Entry: TimelineEntry {
    let date = Date.now
    let list: WidgetList
    let kind: MediaKind
    var part = WidgetSnapshot.Part()
    /// Posters by path.
    var posters: [String: Data] = [:]
}

struct Provider: AppIntentTimelineProvider {
    let list: WidgetList

    func placeholder(in context: Context) -> Entry { Entry(list: list, kind: .movies, part: Self.sample(list)) }

    func snapshot(for choice: ChooseKind, in context: Context) async -> Entry {
        var entry = await entry(choice, context.family)
        // In the gallery, something rather than nothing.
        if context.isPreview && entry.part.items.isEmpty { entry.part = Self.sample(list) }
        return entry
    }

    /// The app says when the lists change. Posters that couldn't be fetched are tried
    /// again later.
    func timeline(for choice: ChooseKind, in context: Context) async -> Timeline<Entry> {
        let entry = await entry(choice, context.family)
        let shown = entry.part.items.prefix(Self.posterCount(context.family)).compactMap(\.poster)
        let isWhole = shown.allSatisfy { entry.posters[$0] != nil }
        return Timeline(entries: [entry], policy: isWhole ? .never : .after(.now.addingTimeInterval(30 * 60)))
    }

    private func entry(_ choice: ChooseKind, _ family: WidgetFamily) async -> Entry {
        let kind = choice.kind.kind
        let part = WidgetSnapshot.read()?.part(list, kind) ?? WidgetSnapshot.Part()
        let posters = await Posters.load(part.items.prefix(Self.posterCount(family)).compactMap(\.poster))
        return Entry(list: list, kind: kind, part: part, posters: posters)
    }

    static func posterCount(_ family: WidgetFamily) -> Int { family == .systemSmall ? 1 : 5 }

    private static func sample(_ list: WidgetList) -> WidgetSnapshot.Part {
        let titles = [("The Godfather", "1972"), ("Alien", "1979"), ("Spirited Away", "2001"), ("Parasite", "2019"), ("Casablanca", "1942")]
        return WidgetSnapshot.Part(items: titles.enumerated().map { index, title in
            .init(id: "\(index)", title: title.0, year: title.1, poster: nil, rank: list == .ranked ? index + 1 : nil, score: list == .ranked ? 10 - Double(index) / 2 : nil)
        }, count: titles.count)
    }
}

/// Posters, kept beside the snapshot: a widget can't load pictures while it shows.
enum Posters {
    private static var folder: URL? { WidgetSnapshot.folder?.appending(path: "Posters") }
    private static let most = 60

    static func load(_ paths: [String]) async -> [String: Data] {
        guard let folder else { return [:] }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let found = await withTaskGroup(of: (String, Data?).self) { group in
            for path in Set(paths) { group.addTask { (path, await poster(path, in: folder)) } }
            var found: [String: Data] = [:]
            for await (path, data) in group { found[path] = data }
            return found
        }
        tidy(folder)
        return found
    }

    private static func poster(_ path: String, in folder: URL) async -> Data? {
        // TMDB's paths are one file name; anything else isn't one.
        let name = path.hasPrefix("/") ? String(path.dropFirst()) : path
        guard !name.isEmpty, !name.contains("/"), !name.contains("..") else { return nil }
        let file = folder.appending(path: name)
        if let kept = try? Data(contentsOf: file) { return kept }
        guard let url = URL(string: "https://image.tmdb.org/t/p/w185/\(name)") else { return nil }
        let request = URLRequest(url: url, timeoutInterval: 8)
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200, data.count < 400_000 else { return nil }
        try? data.write(to: file, options: .atomic)
        return data
    }

    /// Keeps the most recent.
    private static func tidy(_ folder: URL) {
        guard let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]), files.count > most else { return }
        func date(_ file: URL) -> Date { (try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
        for old in files.sorted(by: { date($0) > date($1) }).dropFirst(most) { try? FileManager.default.removeItem(at: old) }
    }
}
