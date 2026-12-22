import Foundation

// A list's stats: genres, decades and a few insights. Mirrors src/core/stats.mjs;
// shared/fixtures/stats.json holds the two to the same answers.

public struct Stats: Equatable, Sendable {
    public struct Insight: Equatable, Sendable {
        public let icon, text: String
    }

    public let total, watchlist: Int
    public let topGenre: String
    /// Most first; a tie keeps the order first seen.
    public let genres: [(name: String, count: Int)]
    /// Newest first.
    public let decades: [(name: String, count: Int)]
    public let insights: [Insight]

    public static func == (a: Stats, b: Stats) -> Bool {
        a.total == b.total && a.watchlist == b.watchlist && a.topGenre == b.topGenre && a.insights == b.insights
            && a.genres.map(\.name) == b.genres.map(\.name) && a.genres.map(\.count) == b.genres.map(\.count)
            && a.decades.map(\.name) == b.decades.map(\.name) && a.decades.map(\.count) == b.decades.map(\.count)
    }

    /// Every genre of a title counts, as with the genre buttons above a list. `known` gives
    /// the ones looked up for a title; without them, those its list keeps. `nytSeen` is the
    /// website's alone: how many are on NYT's 100 best.
    public init(_ ranked: [Title], isTV: Bool, watchlist: Int, nytSeen: Int = 0, known: (TitleID) -> [String]? = { _ in nil }) {
        func label(_ count: Int) -> String { (isTV ? "TV show" : "movie") + (count == 1 ? "" : "s") }
        total = ranked.count
        self.watchlist = watchlist
        genres = counted(ranked.flatMap { countedGenres($0, known: known($0.id)) })
        decades = counted(ranked.compactMap(decade)).sorted { (leadingNumber($0.name) ?? 0) > (leadingNumber($1.name) ?? 0) }
        topGenre = genres.first?.name ?? "N/A"

        var insights: [Insight] = []
        if total > 0 {
            if let top = genres.first, top.name != "Unknown" {
                insights.append(.init(icon: "🎬", text: "Your #1 genre is \(top.name) with \(top.count) \(label(top.count))"))
            }
            if var top = decades.first {
                for next in decades.dropFirst() where next.count > top.count { top = next }
                insights.append(.init(icon: "📅", text: "Your biggest decade is the \(top.name)"))
            }
            if total >= 3, Set(ranked.prefix(3).compactMap(decade)).count == 3 {
                insights.append(.init(icon: "🌟", text: "Your top 3 are all from different decades"))
            }
            let recent = ranked.filter { (leadingNumber($0.year) ?? 0) >= 2000 }.count
            let percent = Int((Double(recent) / Double(total) * 100).rounded())
            insights.append(.init(icon: "🔮", text: "\(percent)% of your list is from the 21st century"))
            if nytSeen > 0 { insights.append(.init(icon: "📰", text: "You’ve ranked \(nytSeen) of NYT’s 100 best \(label(100)) of the century")) }
            if genres.count >= 5 { insights.append(.init(icon: "🎭", text: "You’ve explored \(genres.count) different genres")) }
        }
        self.insights = insights
    }
}

private func countedGenres(_ title: Title, known: [String]?) -> [String] {
    var seen = Set<String>()
    let names = Genres.of(title, known: known).map(genreName).filter { seen.insert($0).inserted }
    return names.isEmpty ? ["Unknown"] : names
}

/// Lists from before the bundled titles agreed on a name can hold the longer one.
private func genreName(_ name: String) -> String { name == "Science Fiction" ? "Sci-Fi" : name }

private func counted(_ names: [String]) -> [(name: String, count: Int)] {
    var order: [String] = [], counts: [String: Int] = [:]
    for name in names {
        if counts[name] == nil { order.append(name) }
        counts[name, default: 0] += 1
    }
    // Stable: the order first seen breaks ties, as JavaScript's sort does.
    return order.enumerated()
        .sorted { counts[$0.element]! != counts[$1.element]! ? counts[$0.element]! > counts[$1.element]! : $0.offset < $1.offset }
        .map { ($0.element, counts[$0.element]!) }
}

private func decade(_ title: Title) -> String? {
    leadingNumber(title.year).map { "\(Int((Double($0) / 10).rounded(.down)) * 10)s" }
}

/// The number a text starts with, as JavaScript's parseInt reads it.
func leadingNumber(_ text: String) -> Int? {
    var scalars = Substring(trimmed(text)).unicodeScalars[...]
    var sign = 1
    if let first = scalars.first, first == "-" || first == "+" {
        sign = first == "-" ? -1 : 1
        scalars = scalars.dropFirst()
    }
    let digits = scalars.prefix { ("0"..."9").contains($0) }
    guard !digits.isEmpty, let number = Int(String(String.UnicodeScalarView(digits))) else { return nil }
    return sign * number
}

/// JavaScript's trim: white space and line ends at both ends.
private func trimmed(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines.union(.init(charactersIn: "\u{FEFF}")))
}
