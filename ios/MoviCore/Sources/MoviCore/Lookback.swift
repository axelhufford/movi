import Foundation

// Filling the diary in by ranking, and looking back through it.
// Mirrors the second half of src/core/diary.mjs, held together by shared/fixtures/lookback.json.

// MARK: Filling it in by ranking

/// What ranking a title does to the diary.
public enum DiaryStep: String, Codable, Sendable {
    /// It goes in for today.
    case add
    /// The same, once it's been explained that this happens.
    case explain
    /// It's only offered.
    case ask
}

/// Whether new movies go in by themselves, as chosen on this phone.
public enum DiaryChoice: String, Codable, Sendable { case on, off }

/// Movies ranked before one is added by itself: a first list is mostly old favorites.
public let settledList = 10
/// New movies in a day that may be: a run of several is mostly old favorites too.
public let addedADay = 2

/// `choice` is nil before it was explained; `before` is how many movies were ranked and
/// `today` how many new ones were today, both without this one; `isLogged` is whether the
/// diary has the title already.
public func afterRanking(isNew: Bool, isTV: Bool, before: Int, today: Int, choice: DiaryChoice?, isLogged: Bool) -> DiaryStep {
    if !isNew || isTV || isLogged || choice == .off || before < settledList || today >= addedADay { return .ask }
    return choice == .on ? .add : .explain
}

/// How many new movies were ranked on a day, as kept on the phone.
public struct RankedOn: Codable, Equatable, Sendable {
    public var day: String
    public var count: Int
    public init(day: String, count: Int) { (self.day, self.count) = (day, count) }
}

public func rankedOn(_ kept: RankedOn?, _ day: String) -> Int { kept?.day == day ? kept?.count ?? 0 : 0 }

// MARK: Looking back

private let utc: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .gmt
    return calendar
}()

public func daysBefore(_ day: String, _ n: Int) -> String {
    guard let date = dateOf(day, calendar: utc), let earlier = utc.date(byAdding: .day, value: -n, to: date) else { return day }
    return dayOf(earlier, calendar: utc)
}

/// "2026-12" and 1 are "2027-01".
public func monthAfter(_ month: String, _ n: Int) -> String {
    let parts = month.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 2 else { return month }
    let at = parts[0] * 12 + parts[1] - 1 + n
    return String(format: "%04d-%02d", at / 12, at % 12 + 1)
}

/// A month as the rows of a calendar: seven days each, nil outside the month.
/// `firstWeekday` is the day weeks start on, from 0 for Sunday.
public func monthWeeks(_ month: String, firstWeekday: Int) -> [[String?]] {
    guard let first = dateOf(month + "-01", calendar: utc), let days = utc.range(of: .day, in: .month, for: first) else { return [] }
    let blanks = (utc.component(.weekday, from: first) - 1 - firstWeekday + 7) % 7
    var cells = [String?](repeating: nil, count: blanks) + days.map { String(format: "%@-%02d", month, $0) }
    while cells.count % 7 != 0 { cells.append(nil) }
    return stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<$0 + 7]) }
}

/// The years with something in them and this one, newest first.
public func diaryYears(_ entries: [DiaryEntry], today: String) -> [String] {
    Set([String(today.prefix(4))] + entries.map { String($0.day.prefix(4)) }).sorted(by: >)
}

public struct YearTotals: Codable, Equatable, Sendable {
    public let movies, shows, rewatches: Int

    public init(_ entries: [DiaryEntry], year: String) {
        let all = entries.filter { $0.day.hasPrefix(year + "-") }
        shows = all.count { $0.isTV }
        movies = all.count - shows
        rewatches = all.count { $0.rewatch }
    }

    /// "12 movies · 1 TV show · 2 rewatches"
    public var line: String {
        func many(_ n: Int, _ one: String, _ more: String) -> String { "\(n) \(n == 1 ? one : more)" }
        return [movies > 0 || shows == 0 ? many(movies, "movie", "movies") : "", shows > 0 ? many(shows, "TV show", "TV shows") : "",
                rewatches > 0 ? many(rewatches, "rewatch", "rewatches") : ""].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

// MARK: What was ranked lately

/// A copy of the movies ranked, and the day it was made.
public struct RankedCopy: Codable, Sendable {
    public let day: String
    public let ids: [TitleID]
    public init(day: String, ids: [TitleID]) { (self.day, self.ids) = (day, ids) }
}

public struct RankedLately: Codable, Equatable, Identifiable, Sendable {
    public let id: TitleID
    public let day: String
}

/// How many days back to look.
public let lately = 7
/// More than this at once is an import rather than an evening.
private let tooMany = 20

/// Movies ranked in the past week that the diary doesn't have, each with the day it was
/// probably ranked, newest first. Lists don't keep when, but a copy is kept of them each
/// day, so a title is from the day of the last copy without it. `copies` come oldest first;
/// `leftOut` are ids not to offer.
public func rankedLately(_ ranked: [TitleID], copies: [RankedCopy], entries: [DiaryEntry], leftOut: Set<String>, today: String) -> [RankedLately] {
    let since = daysBefore(today, lately), sets = copies.map { Set($0.ids) }
    let logged = Set(entries.filter { !$0.isTV }.map(\.title.id))
    var found: [Int: [TitleID]] = [:]
    for id in ranked {
        // One an earlier copy had was ranked before that, and has only come back.
        guard let last = sets.lastIndex(where: { !$0.contains(id) }), !sets[..<last].contains(where: { $0.contains(id) }) else { continue }
        found[last, default: []].append(id)
    }
    return found.sorted { $0.key > $1.key }.flatMap { at, ids -> [RankedLately] in
        let day = copies[at].day
        guard ids.count <= tooMany, day >= since, day <= today else { return [] }
        return ids.filter { !logged.contains($0) && !leftOut.contains($0.description) }.map { RankedLately(id: $0, day: day) }
    }
}
