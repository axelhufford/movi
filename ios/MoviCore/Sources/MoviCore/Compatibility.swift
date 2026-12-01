public struct ListCompatibility: Equatable, Sendable {
    /// Nil when the lists share fewer than two titles.
    public let score: Int?
    public let shared: Int
}

public func listCompatibility(_ mine: [TitleID], _ theirs: [TitleID]) -> ListCompatibility? {
    guard mine.count >= 2, theirs.count >= 2 else { return nil }
    func positions(_ list: [TitleID]) -> [TitleID: Double] {
        var map: [TitleID: Double] = [:]
        for (i, id) in list.enumerated() { map[id] = Double(i) / Double(list.count) }
        return map
    }
    let myPositions = positions(mine), theirPositions = positions(theirs)
    // Added up in the website's order (numbers ascending, then custom titles as
    // they appear), so rounding can't differ in the last bit.
    var seen = Set<TitleID>()
    var numbers: [Int] = [], customs: [TitleID] = []
    for id in mine where seen.insert(id).inserted && theirPositions[id] != nil {
        if case .tmdb(let number) = id { numbers.append(number) } else { customs.append(id) }
    }
    let shared = numbers.sorted().map(TitleID.tmdb) + customs
    guard shared.count >= 2 else { return ListCompatibility(score: nil, shared: 0) }
    let distance = shared.reduce(0.0) { $0 + abs(myPositions[$1]! - theirPositions[$1]!) }
    let similarity = 1 - distance / Double(shared.count)
    let overlap = Double(shared.count) / Double(min(mine.count, theirs.count))
    let score = (similarity * 0.6 + min(overlap, 1) * 0.4) * 100
    return ListCompatibility(score: Int(score.rounded()), shared: shared.count)
}

public func compatibility(myMovies: [TitleID], myTV: [TitleID], theirMovies: [TitleID], theirTV: [TitleID]) -> Int? {
    let movies = listCompatibility(myMovies, theirMovies)
    let tv = listCompatibility(myTV, theirTV)
    let movieShared = movies?.shared ?? 0, tvShared = tv?.shared ?? 0
    let total = movieShared + tvShared
    guard total >= 2 else { return nil }
    let weighted = Double((movies?.score ?? 0) * movieShared + (tv?.score ?? 0) * tvShared)
    return Int((weighted / Double(total)).rounded())
}
