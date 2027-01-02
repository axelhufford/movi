import Foundation

// Importing ratings from a Letterboxd export. Mirrors src/core/letterboxd.mjs;
// shared/fixtures/letterboxd.json holds the two to the same answers.

/// A rated film in ratings.csv.
public struct LetterboxdEntry: Equatable, Sendable {
    public let title, year: String
    /// Half a star to five.
    public let lbRating: Double

    public init(title: String, year: String, lbRating: Double) {
        self.title = title
        self.year = year
        self.lbRating = lbRating
    }
}

/// A film found on TMDB, with its Letterboxd rating.
public struct ImportMatch: Sendable {
    public let title: Title
    public let lbRating: Double

    public init(title: Title, lbRating: Double) {
        self.title = title
        self.lbRating = lbRating
    }
}

/// Why a file can't be read, in words to show.
public struct LetterboxdProblem: Error, Equatable {
    public let message: String
    public init(message: String) { self.message = message }
}

/// One CSV line, keeping empty fields and quoted ones (with "" for a quote).
public func splitCsvLine(_ line: String) -> [String] {
    var out: [String] = [], current = String.UnicodeScalarView(), inQuotes = false
    let scalars = Array(line.unicodeScalars)
    var i = 0
    while i < scalars.count {
        let ch = scalars[i]
        if inQuotes {
            if ch == "\"" && i + 1 < scalars.count && scalars[i + 1] == "\"" { current.append("\""); i += 1 }
            else if ch == "\"" { inQuotes = false }
            else { current.append(ch) }
        } else if ch == "," {
            out.append(String(current))
            current = String.UnicodeScalarView()
        } else if ch == "\"" {
            inQuotes = true
        } else {
            current.append(ch)
        }
        i += 1
    }
    out.append(String(current))
    return out
}

/// Which file in the export holds the ratings: ratings.csv itself, or else the first
/// whose name ends that way.
public func ratingsFileName(_ names: [String]) -> String? {
    names.first { $0.lowercased() == "ratings.csv" } ?? names.first { $0.lowercased().hasSuffix("ratings.csv") }
}

/// The rated films in ratings.csv, best first.
public func parseLetterboxdRatings(_ csv: String) throws -> [LetterboxdEntry] {
    let lines = csv.unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false)
        .map { jsTrim(String(String.UnicodeScalarView($0))) }.filter { !$0.isEmpty }
    guard lines.count >= 2 else { throw LetterboxdProblem(message: "CSV file is empty") }
    let header = splitCsvLine(lines[0]).map { jsTrim($0).lowercased() }
    guard let nameIndex = header.firstIndex(of: "name"), let ratingIndex = header.firstIndex(of: "rating") else {
        throw LetterboxdProblem(message: "CSV missing Name or Rating columns")
    }
    let yearIndex = header.firstIndex(of: "year")
    var entries: [LetterboxdEntry] = []
    for line in lines.dropFirst() {
        let columns = splitCsvLine(line)
        func column(_ index: Int) -> String { index < columns.count ? columns[index] : "" }
        let name = jsTrim(column(nameIndex))
        let year = yearIndex.map { jsTrim(column($0)) } ?? ""
        let rating = column(ratingIndex).isEmpty ? 0 : parseFloat(column(ratingIndex))
        if !name.isEmpty, let rating, rating > 0 { entries.append(LetterboxdEntry(title: name, year: year, lbRating: rating)) }
    }
    return stableSorted(entries) { $0.lbRating > $1.lbRating }
}

/// Which year's films to ask TMDB for.
public enum FilmYear: Equatable, Sendable {
    /// The year it first came out.
    case firstOut(String)
    /// Any release that year, which also brings older films shown again.
    case anyRelease(String)
    case any
}

/// A title without capitals, accents, spaces or signs: "Se7en" and "SE7EN" are the same.
private func nameKey(_ text: String) -> [UInt8] {
    let key = String(decoding: titleKey(text), as: UTF8.self).replacing("&", with: "and")
    let kept = key.unicodeScalars.filter {
        switch $0.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
             .decimalNumber, .letterNumber, .otherNumber: true
        default: false
        }
    }
    // By its bytes: a name of signs only is compared as it is.
    return Array((kept.isEmpty ? jsTrim(text) : String(String.UnicodeScalarView(kept))).utf8)
}

/// The whole number a text starts with, as JavaScript's parseInt reads it. Nil for none.
private func wholeNumber(_ text: String) -> Int? { Int(jsTrim(text).prefix { ("0"..."9").contains($0) }) }

/// Which of TMDB's answers, in its own order, is the film with this name and year, or nil
/// if none is. Years can differ by one, as premieres and releases do. Sure when the name
/// is the same too; otherwise it's the first from about that year, which may go by another
/// name. Without a year, the first answer.
public func bestAnswer(_ page: TMDBPage, title: String, year: String) -> (index: Int, sure: Bool)? {
    guard !page.titles.isEmpty else { return nil }
    let name = nameKey(title)
    func isSame(_ index: Int) -> Bool { nameKey(page.titles[index].title) == name || nameKey(page.originalNames[index]) == name }
    guard let wanted = wholeNumber(year), wanted != 0 else { return (0, isSame(0)) }
    func off(_ index: Int) -> Int? { wholeNumber(page.titles[index].year).map { abs($0 - wanted) } }
    for years in 0...1 {
        if let index = page.titles.indices.first(where: { off($0) == years && isSame($0) }) { return (index, true) }
    }
    return page.titles.indices.first { off($0).map { $0 <= 1 } ?? false }.map { ($0, false) }
}

/// Looks a film up: by the year it first came out, then by any release that year (remakes
/// need the first), then by name alone. `ask` gives TMDB's answers.
public func findFilm(_ title: String, year: String, isolation: isolated (any Actor)? = #isolation, ask: (FilmYear) async throws -> TMDBPage) async throws -> Title? {
    var maybe: Title?
    for when in year.isEmpty ? [.any] : [FilmYear.firstOut(year), .anyRelease(year), .any] {
        let page = try await ask(when)
        guard let best = bestAnswer(page, title: title, year: year) else { continue }
        if best.sure { return page.titles[best.index] }
        if maybe == nil { maybe = page.titles[best.index] }
    }
    return maybe
}

/// Found films best rated first, TMDB's rating breaking ties, and each film once.
public func orderMatches(_ matches: [ImportMatch]) -> [ImportMatch] {
    var seen = Set<TitleID>()
    return stableSorted(matches) {
        $0.lbRating != $1.lbRating ? $0.lbRating > $1.lbRating : ($0.title.rating ?? 0) > ($1.title.rating ?? 0)
    }
    .filter { seen.insert($0.title.id).inserted }
}

/// Adds what isn't ranked yet, placed by its Letterboxd rating (half a star to five is a
/// score of 1 to 10) among the scores the list has now. Nothing leaves, and what was
/// ranked keeps its order.
public func mergeImported(_ ranked: [Title], _ matches: [ImportMatch]) -> (list: [Title], added: [Title]) {
    let have = Set(ranked.map(\.id))
    let added = orderMatches(matches).filter { !have.contains($0.title.id) }
    let all = ranked.enumerated().map { ($0.element, score(index: $0.offset, total: ranked.count)) }
        + added.map { ($0.title, $0.lbRating * 2) }
    return (stableSorted(all) { $0.1 > $1.1 }.map(\.0), added.map(\.title))
}

/// Sorted, with ties left in the order they came, as JavaScript's sort does.
private func stableSorted<T>(_ items: [T], by before: (T, T) -> Bool) -> [T] {
    items.enumerated().sorted { a, b in
        before(a.element, b.element) ? true : before(b.element, a.element) ? false : a.offset < b.offset
    }
    .map(\.element)
}

/// JavaScript's trim: white space, line ends and the byte-order mark at both ends.
private func jsTrim(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines.union(.init(charactersIn: "\u{FEFF}")))
}

/// The number a text starts with, as JavaScript's parseFloat reads it. Nil for none.
func parseFloat(_ text: String) -> Double? {
    let scalars = Array(jsTrim(text).unicodeScalars)
    var end = 0
    func digits() -> Int {
        let start = end
        while end < scalars.count, ("0"..."9").contains(scalars[end]) { end += 1 }
        return end - start
    }
    if end < scalars.count, scalars[end] == "+" || scalars[end] == "-" { end += 1 }
    var count = digits()
    if end < scalars.count, scalars[end] == "." {
        end += 1
        count += digits()
    }
    guard count > 0 else { return nil }
    if end < scalars.count, scalars[end] == "e" || scalars[end] == "E" {
        let mark = end
        end += 1
        if end < scalars.count, scalars[end] == "+" || scalars[end] == "-" { end += 1 }
        if digits() == 0 { end = mark }
    }
    return Double(String(String.UnicodeScalarView(scalars[..<end])))
}
