/// Three-way merge of edits made on two devices since they last agreed. Mirrors
/// src/core/merge.mjs, which explains the rules. The first one: no title leaves
/// a list unless someone removed it. A title merely missing is never a removal.
public func mergeLists(base baseList: [Title]?, local localList: [Title], remote remoteList: [Title],
                       removed removedIDs: [TitleID] = [], remoteRemoved remoteRemovedIDs: [TitleID] = []) -> [Title] {
    let base = dedupe(baseList ?? []), local = dedupe(localList), remote = dedupe(remoteList)
    let hasBase = baseList != nil
    let baseIDs = Set(base.map(\.id))
    let baseByID = Dictionary(uniqueKeysWithValues: base.map { ($0.id, $0) })
    let localByID = Dictionary(uniqueKeysWithValues: local.map { ($0.id, $0) })
    let remoteByID = Dictionary(uniqueKeysWithValues: remote.map { ($0.id, $0) })

    // Removing a title and adding it back leaves it in the list, so it stays.
    let removed = Set(removedIDs.filter { localByID[$0] == nil })
    let remoteRemoved = Set(remoteRemovedIDs.filter { remoteByID[$0] == nil })

    let movedLocal = hasBase ? movedIDs(base: base, list: local) : []
    let movedRemote = hasBase ? movedIDs(base: base, list: remote) : []

    // Titles whose position comes from this device.
    var place = Set<TitleID>()
    for title in local {
        let inRemote = remoteByID[title.id] != nil
        if baseIDs.contains(title.id) {
            if inRemote ? movedLocal.contains(title.id) : !remoteRemoved.contains(title.id) { place.insert(title.id) }
        } else if !inRemote || hasBase {
            place.insert(title.id)
        }
    }

    var result = remote
        .filter { !removed.contains($0.id) && !place.contains($0.id) }
        .map { combine(base: baseByID[$0.id], remote: $0, local: localByID[$0.id]) }

    // Put each one after the nearest title above it on this device, skipping
    // titles the cloud moved: following one of those would drag this along.
    var inResult = Set(result.map(\.id))
    var anchor: TitleID?
    for title in local {
        if place.contains(title.id) {
            let at = anchor.map { id in (result.firstIndex { $0.id == id } ?? -1) + 1 } ?? 0
            result.insert(remoteByID[title.id].map { combine(base: baseByID[title.id], remote: $0, local: title) } ?? title, at: at)
            inResult.insert(title.id)
            anchor = title.id
        } else if inResult.contains(title.id) && !movedRemote.contains(title.id) {
            anchor = title.id
        }
    }
    return result
}

private func dedupe(_ list: [Title]) -> [Title] {
    var seen = Set<TitleID>()
    return list.filter { seen.insert($0.id).inserted }
}

/// Cloud fields win, except one changed on this device since `base`, or a rating
/// the cloud copy doesn't have yet.
private func combine(base: Title?, remote: Title, local: Title?) -> Title {
    guard let local else { return remote }
    var title = remote
    if title.rating == nil { title.rating = local.rating }
    guard let base else { return title }
    if local.title != base.title { title.title = local.title }
    if local.year != base.year { title.year = local.year }
    if local.genre != base.genre { title.genre = local.genre }
    if let poster = local.poster, poster != base.poster { title.poster = poster }
    if let rating = local.rating, rating != base.rating { title.rating = rating }
    return title
}

/// Titles reordered relative to `base`: everything outside the longest run
/// still in base order. Titles new to `list` are not "moved".
private func movedIDs(base: [Title], list: [Title]) -> Set<TitleID> {
    let position = Dictionary(uniqueKeysWithValues: base.enumerated().map { ($1.id, $0) })
    let common = list.map(\.id).filter { position[$0] != nil }
    var tails: [Int] = []
    var previous = [Int](repeating: -1, count: common.count)
    for (i, id) in common.enumerated() {
        var low = 0, high = tails.count
        while low < high {
            let mid = (low + high) / 2
            if position[common[tails[mid]]]! < position[id]! { low = mid + 1 } else { high = mid }
        }
        if low > 0 { previous[i] = tails[low - 1] }
        if low == tails.count { tails.append(i) } else { tails[low] = i }
    }
    var kept = Set<TitleID>()
    var i = tails.last ?? -1
    while i >= 0 {
        kept.insert(common[i])
        i = previous[i]
    }
    return Set(common).subtracting(kept)
}

/// What a profile syncs. Field names match the website's Firestore documents.
public struct Library: Equatable, Sendable, Codable {
    public struct Removals: Equatable, Sendable, Codable {
        public var movies: [TitleID] = []
        public var tvShows: [TitleID] = []
        public var watchlist: [TitleID] = []
        public var tvWatchlist: [TitleID] = []

        public init() {}

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            movies = try c.decodeIfPresent([TitleID].self, forKey: .movies) ?? []
            tvShows = try c.decodeIfPresent([TitleID].self, forKey: .tvShows) ?? []
            watchlist = try c.decodeIfPresent([TitleID].self, forKey: .watchlist) ?? []
            tvWatchlist = try c.decodeIfPresent([TitleID].self, forKey: .tvWatchlist) ?? []
        }
    }

    public var movies: [Title] = []
    public var tvShows: [Title] = []
    public var watchlist: [Title] = []
    public var tvWatchlist: [Title] = []
    public var isPrivate = false
    public var removed = Removals()

    public init() {}

    // A missing field is an empty list, but a list that won't decode throws:
    // reading damaged data as "no titles" is how lists get lost.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        movies = try c.decodeIfPresent([Title].self, forKey: .movies) ?? []
        tvShows = try c.decodeIfPresent([Title].self, forKey: .tvShows) ?? []
        watchlist = try c.decodeIfPresent([Title].self, forKey: .watchlist) ?? []
        tvWatchlist = try c.decodeIfPresent([Title].self, forKey: .tvWatchlist) ?? []
        isPrivate = try c.decodeIfPresent(Bool.self, forKey: .isPrivate) ?? false
        removed = try c.decodeIfPresent(Removals.self, forKey: .removed) ?? Removals()
    }
}

/// `remote` is nil when the account has no cloud profile yet. `local.removed` is
/// ignored in favour of `removed`: what was removed here since `base`.
public func mergeLibraries(base: Library?, local: Library, remote: Library?, removed: Library.Removals) -> Library {
    let cloud = remote ?? Library()
    var merged = Library()
    func merge(_ list: WritableKeyPath<Library, [Title]>, _ ids: WritableKeyPath<Library.Removals, [TitleID]>) {
        // With no cloud profile there is nothing to merge with: upload it all.
        merged[keyPath: list] = mergeLists(
            base: remote == nil ? nil : base?[keyPath: list], local: local[keyPath: list], remote: cloud[keyPath: list],
            removed: removed[keyPath: ids], remoteRemoved: cloud.removed[keyPath: ids])
    }
    func record(_ list: WritableKeyPath<Library, [Title]>, _ ids: WritableKeyPath<Library.Removals, [TitleID]>) {
        var seen = Set(merged[keyPath: list].map(\.id))
        merged.removed[keyPath: ids] = (cloud.removed[keyPath: ids] + removed[keyPath: ids]).filter { seen.insert($0).inserted }
    }
    merge(\.movies, \.movies)
    merge(\.tvShows, \.tvShows)
    merge(\.watchlist, \.watchlist)
    merge(\.tvWatchlist, \.tvWatchlist)

    // Ranking a title takes it off the watchlist, whichever device did which. One
    // the cloud already has on both lists is left alone: nobody removed it.
    func tidy(_ watch: WritableKeyPath<Library, [Title]>, ranked: KeyPath<Library, [Title]>) {
        let rankedIDs = Set(merged[keyPath: ranked].map(\.id))
        let both = Set(cloud[keyPath: ranked].map(\.id)).intersection(cloud[keyPath: watch].map(\.id))
        merged[keyPath: watch].removeAll { rankedIDs.contains($0.id) && !both.contains($0.id) }
    }
    tidy(\.watchlist, ranked: \.movies)
    tidy(\.tvWatchlist, ranked: \.tvShows)

    record(\.movies, \.movies)
    record(\.tvShows, \.tvShows)
    record(\.watchlist, \.watchlist)
    record(\.tvWatchlist, \.tvWatchlist)

    // Privacy: a change made here since the last sync wins, else the cloud's value.
    let changedHere = remote == nil || (base.map { $0.isPrivate != local.isPrivate } ?? false)
    merged.isPrivate = changedHere ? local.isPrivate : cloud.isPrivate
    return merged
}
