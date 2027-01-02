import Foundation

/// A ranked title with what its share card shows, as it stood when sharing began.
public struct ShareItem: Hashable, Identifiable, Sendable {
    public let title: Title
    public let isTV: Bool
    public let rank, total: Int
    public let score: Double
    /// The titles ranked right before and after it.
    public let above, below: Title?
    public var id: Self { self }

    /// Nil when the title isn't ranked.
    public init?(_ id: TitleID, in ranked: [Title], isTV: Bool) {
        guard let index = ranked.firstIndex(where: { $0.id == id }) else { return nil }
        title = ranked[index]
        self.isTV = isTV
        rank = index + 1
        total = ranked.count
        score = MoviCore.score(index: index, total: ranked.count)
        above = index > 0 ? ranked[index - 1] : nil
        below = index + 1 < ranked.count ? ranked[index + 1] : nil
    }

    private static func first(_ name: String?) -> String? { name?.split(whereSeparator: \.isWhitespace).first.map(String.init) }

    /// Under the logo on the card.
    public func byline(name: String?) -> String {
        if total <= 1 { return "My first ranked \(isTV ? "TV show" : "movie")" }
        return "\(Self.first(name).map { "\($0)’s" } ?? "My") \(isTV ? "TV" : "movie") ranking · \(total) ranked"
    }

    /// The website's caption, word for word (src/core/share.mjs, shared/fixtures/share.json).
    public func caption(name: String?, link: URL) -> String {
        let link = link.absoluteString
        let year = title.year.isEmpty ? "" : " (\(title.year))"
        let body = "\(title.title)\(year) just landed at #\(rank) of \(total) in \(Self.first(name).map { "\($0)’s" } ?? "my") "
            + "\(isTV ? "show" : "movie") ranking: \(formatScore(score))/10.\n\nRank yours: \(link)"
        let tags = isTV ? "#movirank #tvshows #ranking" : "#movirank #letterboxd #filmtwitter"
        // X counts every link as 23 characters, and allows 280.
        let billed = body.utf16.count - link.utf16.count + 23 + tags.utf16.count + 2
        return billed <= 280 ? "\(body)\n\n\(tags)" : body
    }

    public var fileName: String {
        let words = title.title.lowercased().split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }.joined(separator: "-")
        return "movirank-\(words.isEmpty ? "card" : String(words.prefix(40)))-\(rank).jpg"
    }
}

/// Titles a visitor ranks to compare with someone.
public let compareTitles = 5

/// Where anyone can rank five of this person's titles and see how well they match, with or
/// without the app. The website's page: WebLink leaves it alone.
public func compareLink(username: String, isTV: Bool) -> URL {
    URL(string: "https://movirank.com/compare/\(username)\(isTV ? "?type=tv" : "")")!
}

/// How many of a list's titles others can know: TMDB's own, without typed-in ones.
public func comparable(_ list: [Title]) -> Int {
    list.count { if case .tmdb(let id) = $0.id { id > 0 } else { false } }
}

/// Someone's rankings on the website. The home page when nobody else may see them: a
/// link to a locked page helps no one.
public func rankingsLink(username: String?, uid: String?, isPrivate: Bool, isTV: Bool) -> URL {
    var parts = URLComponents(string: "https://movirank.com")!
    guard let uid, !isPrivate else { return parts.url! }
    var query: [URLQueryItem] = []
    if let username, !username.isEmpty { parts.path = "/u/\(username)" } else {
        parts.path = "/"
        query.append(URLQueryItem(name: "u", value: uid))
    }
    if isTV { query.append(URLQueryItem(name: "type", value: "tv")) }
    if !query.isEmpty { parts.queryItems = query }
    return parts.url!
}
