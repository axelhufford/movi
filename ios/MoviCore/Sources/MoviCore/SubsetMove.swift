import Foundation

/// A drag among some of a list's titles, such as one genre's, as a move in the whole
/// list. A title lands just above the one it was dropped in front of, or just below
/// the last one shown. Titles not shown keep their order.
///
/// - Parameters:
///   - source: the dragged rows, counted among those shown.
///   - destination: where they were dropped, counted among those shown before the move.
///   - shown: each shown row's place in the whole list, in order.
/// - Returns: the same move counted in the whole list, or nil if it isn't one or
///   leaves the shown titles in the same order.
public func wholeListMove(from source: IndexSet, to destination: Int, shown: [Int]) -> (source: IndexSet, destination: Int)? {
    guard let last = shown.last, !source.isEmpty, source.allSatisfy(shown.indices.contains), (0...shown.count).contains(destination) else { return nil }
    // Dropped where they were: nothing to do, and moving them would pass hidden titles.
    let target = destination - source.filter { $0 < destination }.count
    if Array(source) == Array(target..<target + source.count) { return nil }
    return (IndexSet(source.map { shown[$0] }), destination < shown.count ? shown[destination] : last + 1)
}
