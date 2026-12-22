import Foundation

/// Scores are positional: first is 10, last is 0, the rest are spread evenly.
public func score(index: Int, total: Int) -> Double {
    guard total > 1 else { return 10 }
    let exact = 10.0 * (1 - Double(index) / Double(total - 1))
    return (exact * 10).rounded() / 10
}

/// A score, or TMDB's rating, as it's shown everywhere: one decimal after a dot, whatever
/// the phone's own number format.
public func formatScore(_ value: Double) -> String { String(format: "%.1f", locale: posix, value) }

// Kept, since long lists show a score in every row.
private let posix = Locale(identifier: "en_US_POSIX")
