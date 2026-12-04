import Foundation

// Usernames. Mirrors src/core/people.mjs; shared/fixtures/people.json holds the two
// to the same answers.

private let reserved: Set = ["admin", "administrator", "movi", "movirank", "support", "help", "about", "privacy", "terms", "settings", "login", "signin", "signup", "signout", "me", "you", "everyone", "official", "staff", "team", "moderator", "mod", "root", "system", "null", "undefined", "anonymous", "user", "users", "movie", "movies", "tv", "feed", "search", "invite"]

// Short on purpose; reports cover the rest. The first list is matched anywhere,
// ignoring case, look-alike digits and separators. The second holds words that sit
// inside ordinary names (Matsushita, Ignazio), so they must stand alone.
private let anywhere = ["fuck", "nigger", "nigga", "faggot", "bitch", "whore", "pornhub", "cocksuck"]
private let alone: Set = ["shit", "cunt", "slut", "rapist", "nazi", "hitler", "kkk"]

private func withoutAccents(_ text: String) -> String {
    var scalars = String.UnicodeScalarView()
    scalars.append(contentsOf: text.decomposedStringWithCanonicalMapping.unicodeScalars.filter { !(0x300...0x36F).contains($0.value) })
    return String(scalars)
}

private let lookAlikes: [Unicode.Scalar: Unicode.Scalar] = ["0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a", "5": "s", "$": "s", "7": "t"]
private func isLetter(_ scalar: Unicode.Scalar) -> Bool { ("a"..."z").contains(scalar) }

/// Lowercase, without accents, and with look-alike digits and signs as letters.
func plainText(_ text: String) -> [Unicode.Scalar] {
    withoutAccents(text.lowercased()).unicodeScalars.map { lookAlikes[$0] ?? $0 }
}

/// The runs of a to z in plain text.
func plainWords(_ text: String) -> [String] {
    plainText(text).split { !isLetter($0) }.map { String(String.UnicodeScalarView($0)) }
}

public func hasBlockedWord(_ text: String) -> Bool {
    let plain = plainText(text)
    let letters = String(String.UnicodeScalarView(plain.filter(isLetter)))
    let words = plainWords(text)
    return anywhere.contains { letters.contains($0) } || alone.contains(letters) || words.contains { word in
        alone.contains(word) || (word.hasSuffix("s") && alone.contains(String(word.dropLast())))
    }
}

/// A title as other people see it. Anyone can type in a title of their own on the
/// website, so those go through the same filter as names.
public func shownToOthers(_ title: Title) -> Title {
    guard case .custom = title.id, hasBlockedWord(title.title) else { return title }
    return Title(id: title.id, title: "Hidden title")
}

/// What can be in a username, and so in a link to a profile.
public func isUsername(_ name: String) -> Bool {
    (3...20).contains(name.unicodeScalars.count) && name.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "_" }
}

/// Why a username can't be used, or nil if it can.
public func usernameProblem(_ name: String) -> String? {
    if name.utf16.count < 3 { return "Use at least 3 characters." }
    if name.utf16.count > 20 { return "Use 20 characters or fewer." }
    if !isUsername(name) { return "Use only lowercase letters, numbers and underscores." }
    if reserved.contains(name) { return "That username isn't available." }
    if hasBlockedWord(name) { return "That username isn't allowed." }
    return nil
}

public func displayNameProblem(_ name: String) -> String? {
    let text = name.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return "Enter a name." }
    if text.utf16.count > 50 { return "Use 50 characters or fewer." }
    if hasBlockedWord(text) { return "That name isn't allowed." }
    return nil
}

/// What someone is typing, made into something a username can be.
public func cleanUsername(_ text: String) -> String {
    var plain = withoutAccents(text.lowercased())
    if plain.hasPrefix("@") { plain.removeFirst() }
    var result = "", wasSeparator = false
    for scalar in plain.unicodeScalars {
        let isSeparator = scalar == "." || scalar == "-" || scalar.properties.isWhitespace
        if isSeparator {
            if !wasSeparator { result += "_" }
        } else if ("a"..."z").contains(scalar) || ("0"..."9").contains(scalar) || scalar == "_" {
            result.unicodeScalars.append(scalar)
        }
        wasSeparator = isSeparator
    }
    return String(result.prefix(20))
}

/// Usernames to offer for a name, best first.
public func suggestUsernames(_ displayName: String, taken: Set<String> = [], count: Int = 3) -> [String] {
    let words = cleanUsername(displayName).split(separator: "_").map(String.init)
    let bases = [words.joined(), words.joined(separator: "_"), words.first ?? "", words.count > 1 ? words[0] + words.last!.prefix(1) : ""]
        .map { String($0.prefix(20)) }
    var found: [String] = []
    func offer(_ name: String) {
        if usernameProblem(name) == nil, !taken.contains(name), !found.contains(name) { found.append(name) }
    }
    bases.forEach(offer)
    let stem = (bases.first { $0.count >= 2 && !hasBlockedWord($0) } ?? "moviefan").prefix(16)
    var number = 2
    while found.count < count, number < 5000 {
        offer(stem + String(number))
        number += 1
    }
    return Array(found.prefix(count))
}
