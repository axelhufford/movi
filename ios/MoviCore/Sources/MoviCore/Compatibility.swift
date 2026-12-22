public struct ListCompatibility: Equatable, Sendable {
    /// Nil when the lists share fewer than two titles.
    public let score: Int?
    public let shared: Int
}

/// Where each title sits in a list, as a share of its length. Worked out once for a list
/// that is compared with several others.
public struct ListPlaces: Sendable {
    let count: Int
    let places: [TitleID: Double]
    /// Each title once, in the website's order (numbers ascending, then custom titles as
    /// they appear), so rounding can't differ in the last bit when they're added up.
    let ids: [TitleID]

    public init(_ list: [TitleID]) {
        count = list.count
        var places: [TitleID: Double] = [:]
        var numbers: [Int] = [], customs: [TitleID] = []
        for (i, id) in list.enumerated() {
            let isRepeat = places.updateValue(Double(i) / Double(list.count), forKey: id) != nil
            if isRepeat { continue }
            if case .tmdb(let number) = id { numbers.append(number) } else { customs.append(id) }
        }
        self.places = places
        ids = numbers.sorted().map(TitleID.tmdb) + customs
    }
}

public func listCompatibility(_ mine: ListPlaces, _ theirs: ListPlaces) -> ListCompatibility? {
    guard mine.count >= 2, theirs.count >= 2 else { return nil }
    var distance = 0.0, shared = 0
    for id in mine.ids {
        guard let there = theirs.places[id], let here = mine.places[id] else { continue }
        distance += abs(here - there)
        shared += 1
    }
    guard shared >= 2 else { return ListCompatibility(score: nil, shared: 0) }
    let similarity = 1 - distance / Double(shared)
    let overlap = Double(shared) / Double(min(mine.count, theirs.count))
    let score = (similarity * 0.6 + min(overlap, 1) * 0.4) * 100
    return ListCompatibility(score: Int(score.rounded()), shared: shared)
}

public func compatibility(myMovies: ListPlaces, myTV: ListPlaces, theirMovies: ListPlaces, theirTV: ListPlaces) -> Int? {
    let movies = listCompatibility(myMovies, theirMovies)
    let tv = listCompatibility(myTV, theirTV)
    let movieShared = movies?.shared ?? 0, tvShared = tv?.shared ?? 0
    let total = movieShared + tvShared
    guard total >= 2 else { return nil }
    let weighted = Double((movies?.score ?? 0) * movieShared + (tv?.score ?? 0) * tvShared)
    return Int((weighted / Double(total)).rounded())
}

public func compatibility(myMovies: [TitleID], myTV: [TitleID], theirMovies: [TitleID], theirTV: [TitleID]) -> Int? {
    compatibility(myMovies: ListPlaces(myMovies), myTV: ListPlaces(myTV), theirMovies: ListPlaces(theirMovies), theirTV: ListPlaces(theirTV))
}
