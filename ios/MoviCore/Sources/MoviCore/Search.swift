import Foundation

// Finding people by any word of their name. Mirrors src/core/people.mjs;
// shared/fixtures/people.json holds the two to the same answers.

private let keyLength = 15
private let keyCount = 100
private let letters: Set<Unicode.GeneralCategory> = [.uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber, .letterNumber, .otherNumber]
private let marks: Set<Unicode.GeneralCategory> = [.nonspacingMark, .spacingMark, .enclosingMark]

/// The words of a name, for searching: lowercase, without accents, split at anything that
/// isn't a letter or a digit. "Zoë O'Brien-Smith" is zoe, o, brien, smith.
public func searchWords(_ text: String) -> [String] {
    // Plain English letters, as most names and titles are, need none of the rest.
    if text.utf8.allSatisfy({ $0 < 0x80 }) {
        return text.utf8.split { !(0x30...0x39 ~= $0 || 0x41...0x5A ~= $0 || 0x61...0x7A ~= $0) }.map { word in
            String(decoding: word.map { 0x41...0x5A ~= $0 ? $0 + 0x20 : $0 }, as: UTF8.self)
        }
    }
    var lowered = String.UnicodeScalarView()
    for scalar in text.unicodeScalars {
        for low in String(scalar).lowercased().unicodeScalars { lowered.append(low == "\u{3C2}" ? "\u{3C3}" : low) }
    }
    var words: [String] = [], word = String.UnicodeScalarView()
    for scalar in String(lowered).decomposedStringWithCompatibilityMapping.unicodeScalars {
        let category = scalar.properties.generalCategory
        if marks.contains(category) { continue }
        if letters.contains(category) {
            word.append(scalar)
        } else if !word.isEmpty {
            words.append(String(word))
            word = String.UnicodeScalarView()
        }
    }
    if !word.isEmpty { words.append(String(word)) }
    return words
}

/// What a card can be found by: the start of every word of its name and username, two
/// letters or more.
public func nameKeys(displayName: String, username: String) -> [String] {
    var keys: [String] = [], seen = Set<[Unicode.Scalar]>()
    for word in searchWords(displayName) + searchWords(username) {
        let scalars = Array(word.unicodeScalars)
        guard scalars.count >= 2 else { continue }
        for length in 2...min(scalars.count, keyLength) where seen.insert(Array(scalars[..<length])).inserted {
            keys.append(String(String.UnicodeScalarView(scalars[..<length])))
        }
    }
    return Array(keys.prefix(keyCount))
}

/// The key to look a search up by: its longest word, as long as a stored key can be. Nil if
/// nothing typed is two letters long.
public func searchKey(_ text: String) -> String? {
    let words = searchWords(text).map { Array($0.unicodeScalars) }.filter { $0.count >= 2 }
    guard var longest = words.first else { return nil }
    for word in words.dropFirst() where word.count > longest.count { longest = word }
    return String(String.UnicodeScalarView(longest.prefix(keyLength)))
}

/// Whether every word typed starts a word of the person's name or username.
public func matchesSearch(_ text: String, displayName: String, username: String) -> Bool {
    matchesSearch(words: searchWords(text), displayName: displayName, username: username)
}

/// The same, with the search's own words already worked out, for a whole list.
public func matchesSearch(words typed: [String], displayName: String, username: String = "") -> Bool {
    guard !typed.isEmpty else { return false }
    let words = searchWords(displayName) + searchWords(username)
    return typed.allSatisfy { part in words.contains { $0.unicodeScalars.starts(with: part.unicodeScalars) } }
}

// Finding a title among the ones that come with Movirank, as someone types. Mirrors
// src/core/search.mjs, held together by shared/fixtures/search.json.

/// What a title is searched by: without capitals or accents. As bytes, which is many times
/// faster than comparing text.
public func titleKey(_ text: String) -> [UInt8] {
    Array(text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).precomposedStringWithCanonicalMapping.utf8)
}

/// Which titles to show, as places in `keys`: those that start with the text, then those
/// that contain it, each in the list's own order. Nothing until two letters are typed.
public func searchTitles(_ query: String, keys: [[UInt8]], limit: Int = 30) -> [Int] {
    let text = query.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping
    guard text.unicodeScalars.count >= 2 else { return [] }
    let wanted = titleKey(text)
    guard !wanted.isEmpty else { return [] }
    var starts: [Int] = [], contains: [Int] = []
    for (index, key) in keys.enumerated() {
        // Nothing after these could be shown.
        if starts.count == limit { break }
        guard let range = key.firstRange(of: wanted) else { continue }
        if range.lowerBound == key.startIndex { starts.append(index) } else { contains.append(index) }
    }
    return Array((starts + contains).prefix(limit))
}
