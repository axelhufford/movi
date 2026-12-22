import Foundation

/// What a page was last loaded for. Closing a page opened from it runs its loading again,
/// which downloads the same thing unless something about it has changed here or it's old.
struct Loaded<Key: Equatable> {
    private var last: (key: Key, at: Date)?

    func isFresh(_ key: Key, now: Date = .now) -> Bool {
        guard let last else { return false }
        return last.key == key && (0..<300).contains(now.timeIntervalSince(last.at))
    }
    mutating func note(_ key: Key, now: Date = .now) { last = (key, now) }
    mutating func forget() { last = nil }
}
