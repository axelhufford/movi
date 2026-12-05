import Foundation

/// Short reviews. A review is a Feed post (type "review") with words, one per person
/// per title. Mirrors src/core/reviews.mjs, held together by shared/fixtures/reviews.json.

public let reviewLimit = 500

/// What a review says, beside the title it's about.
public struct Review: Hashable, Sendable {
    public let text: String
    public let spoilers: Bool
    /// Where its author ranked the title when writing it.
    public let rank: Int?
    public let edited: Bool

    public init(text: String, spoilers: Bool = false, rank: Int? = nil, edited: Bool = false) {
        self.text = text
        self.spoilers = spoilers
        self.rank = rank
        self.edited = edited
    }
}

/// Where a review is kept: activity/{uid}_review_{m or t}{title id}. The rules hold a
/// review to this id, so there is one per title and it can be found again.
public func reviewID(uid: String, title: TitleID, isTV: Bool) -> String { "\(uid)_review_\(isTV ? "t" : "m")\(title)" }

/// What JavaScript's trim() and \s take for space.
private let spaces: Set<Unicode.Scalar> = Set([" ", "\t", "\n", "\r", "\u{0B}", "\u{0C}", "\u{A0}", "\u{1680}", "\u{2028}", "\u{2029}", "\u{202F}", "\u{205F}", "\u{3000}", "\u{FEFF}"]
    + (0x2000...0x200A).compactMap(Unicode.Scalar.init))

/// The words as saved: no spaces or blank lines at either end, Windows line ends made
/// plain, and no more than one blank line in a row.
public func cleanReview(_ text: String) -> String {
    var scalars = Array(text.unicodeScalars)
    // Windows and old Mac line ends.
    var plain: [Unicode.Scalar] = []
    var i = 0
    while i < scalars.count {
        if scalars[i] == "\r" {
            plain.append("\n")
            if i + 1 < scalars.count, scalars[i + 1] == "\n" { i += 1 }
        } else {
            plain.append(scalars[i])
        }
        i += 1
    }
    // Spaces and tabs at the end of each line.
    var lines = plain.split(separator: "\n", omittingEmptySubsequences: false).map(Array.init)
    for index in lines.indices {
        while let last = lines[index].last, last == " " || last == "\t" { lines[index].removeLast() }
    }
    scalars = Array(lines.joined(separator: ["\n"]))
    // No more than two line ends in a row.
    var kept: [Unicode.Scalar] = []
    var run = 0
    for scalar in scalars {
        run = scalar == "\n" ? run + 1 : 0
        if run <= 2 { kept.append(scalar) }
    }
    while let first = kept.first, spaces.contains(first) { kept.removeFirst() }
    while let last = kept.last, spaces.contains(last) { kept.removeLast() }
    return String(String.UnicodeScalarView(kept))
}

/// Characters as people count them closely enough: one per Unicode code point, the
/// same on the website and in the app.
public func reviewLength(_ text: String) -> Int { cleanReview(text).unicodeScalars.count }

/// Slurs, which a review can't use. Narrower than the list for names: swearing is fine
/// in a review, and words like Nazi or Hitler come up in talk about films. Matched as
/// whole words (and their plurals) so ordinary words that contain one pass, ignoring
/// case, accents and look-alike digits. Letters typed one by one ("k i k e") are
/// joined up and searched, since "a" or "I" can sit next to them. Report and block
/// cover the rest.
private let slurs: Set = ["nigger", "nigga", "faggot", "kike", "wetback", "tranny", "trannie", "raghead"]

public func hasSlur(_ text: String) -> Bool {
    let words = plainWords(text)
    if words.contains(where: { slurs.contains($0) || ($0.hasSuffix("s") && slurs.contains(String($0.dropLast()))) }) { return true }
    var run = ""
    for word in words + ["end"] {
        if word.count == 1 { run += word; continue }
        if slurs.contains(where: { run.contains($0) }) { return true }
        run = ""
    }
    return false
}

/// Why the words can't be saved yet, or nil.
public func reviewProblem(_ text: String) -> String? {
    let count = reviewLength(text)
    if count == 0 { return "Write something first." }
    if count > reviewLimit { return "Keep it to \(reviewLimit) characters. This is \(count)." }
    if hasSlur(text) { return "Reviews can't include slurs." }
    return nil
}

/// The reviews on a title's page: mine first, then people I follow, then everyone
/// else, each newest first. Leaves out people I blocked, and repeats.
public func titleReviews(_ posts: [Post], me: String?, following: Set<String>, blocked: Set<String>) -> [Post] {
    var seen = Set<String>()
    let group = { (post: Post) in post.uid == me ? 0 : following.contains(post.uid) ? 1 : 2 }
    return posts.filter { !blocked.contains($0.uid) && seen.insert($0.id).inserted }.sorted { a, b in
        if group(a) != group(b) { return group(a) < group(b) }
        if a.date != b.date { return a.date > b.date }
        return a.id < b.id
    }
}

/// One of my reviews, as far as keeping its rank current goes.
public struct MyReview: Equatable, Sendable {
    public let id: String
    public let title: TitleID
    public let isTV: Bool
    public let rank: Int?

    public init(id: String, title: TitleID, isTV: Bool, rank: Int?) {
        self.id = id
        self.title = title
        self.isTV = isTV
        self.rank = rank
    }
}

/// A review's rank as it should be now.
public struct ReviewRank: Equatable, Sendable {
    public let id: String
    public let rank: Int?

    public init(id: String, rank: Int?) {
        self.id = id
        self.rank = rank
    }
}

/// My reviews whose titles have moved in my lists since the rank on them was saved,
/// with where they stand now (nil once a title leaves the list). A review shows where
/// its author ranks the title today, not where it was when written.
public func reviewRankChanges(_ reviews: [MyReview], movies: [Title], tv: [Title]) -> [ReviewRank] {
    func places(_ list: [Title]) -> [TitleID: Int] {
        var found: [TitleID: Int] = [:]
        for (index, title) in list.enumerated() where found[title.id] == nil { found[title.id] = index + 1 }
        return found
    }
    let movie = places(movies), show = places(tv)
    return reviews.compactMap { review in
        let now = (review.isTV ? show : movie)[review.title]
        return now == review.rank ? nil : ReviewRank(id: review.id, rank: now)
    }
}
