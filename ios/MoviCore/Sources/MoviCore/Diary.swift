import Foundation

/// The diary: the days someone watched things. Each watch is its own document at
/// profiles/{uid}/diary/{id}, apart from the lists, so it never touches the sync.
/// Mirrors src/core/diary.mjs, held together by shared/fixtures/diary.json.
public struct DiaryEntry: Identifiable, Hashable, Sendable {
    public let id: String
    /// With the fields a post keeps about it.
    public let title: Title
    public let isTV: Bool
    /// "2026-12-05", in the person's own time zone.
    public var day: String
    /// Seen before.
    public var rewatch: Bool
    /// When it was logged.
    public let at: Date

    public init(id: String, title: Title, isTV: Bool, day: String, rewatch: Bool, at: Date) {
        self.id = id
        self.title = title
        self.isTV = isTV
        self.day = day
        self.rewatch = rewatch
        self.at = at
    }
}

extension Calendar {
    /// What stored days and TMDB's years count in, whichever calendar the phone shows:
    /// a Buddhist one would write 2569 for 2026.
    public static var stored: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }
}

/// A day as stored, in this calendar's time zone.
public func dayOf(_ date: Date, calendar: Calendar = .stored) -> String {
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
}

/// The date at noon on a stored day, for showing it and picking it again.
public func dateOf(_ day: String, calendar: Calendar = .stored) -> Date? {
    let parts = day.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
}

/// A real day, from 1888 (the oldest film) to `today`. Days compare as text.
public func validDay(_ day: String, today: String) -> Bool {
    let scalars = Array(day.unicodeScalars)
    guard scalars.count == 10, scalars[4] == "-", scalars[7] == "-",
          scalars.enumerated().allSatisfy({ $0.offset == 4 || $0.offset == 7 || ("0"..."9").contains($0.element) }) else { return false }
    let parts = day.split(separator: "-").compactMap { Int($0) }
    let (y, m, d) = (parts[0], parts[1], parts[2])
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0)
    let days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return y >= 1888 && (1...12).contains(m) && d >= 1 && d <= days[m - 1] && day <= today
}

/// Newest day first; on the same day, the one logged last first.
public func sortDiary(_ entries: [DiaryEntry]) -> [DiaryEntry] {
    entries.sorted { a, b in
        if a.day != b.day { return a.day > b.day }
        if a.at != b.at { return a.at > b.at }
        return a.id < b.id
    }
}

/// Months, newest first, each with its entries. A month is "2026-12".
public func diaryMonths(_ entries: [DiaryEntry]) -> [(month: String, entries: [DiaryEntry])] {
    var months: [(month: String, entries: [DiaryEntry])] = []
    for entry in sortDiary(entries) {
        let month = String(entry.day.prefix(7))
        if months.last?.month == month { months[months.count - 1].entries.append(entry) } else { months.append((month, [entry])) }
    }
    return months
}

/// The diary once a watch has been added, still in order.
public func withWatch(_ entries: [DiaryEntry], _ entry: DiaryEntry) -> [DiaryEntry] {
    sortDiary(entries.filter { $0.id != entry.id } + [entry])
}

/// The diary once a watch has moved to another day, or been marked as a rewatch or not.
public func withChange(_ entries: [DiaryEntry], _ id: String, day: String, rewatch: Bool) -> [DiaryEntry] {
    sortDiary(entries.map { entry in
        guard entry.id == id else { return entry }
        var changed = entry
        (changed.day, changed.rewatch) = (day, rewatch)
        return changed
    })
}

/// The diary once a watch has been taken out.
public func withoutWatch(_ entries: [DiaryEntry], _ id: String) -> [DiaryEntry] {
    sortDiary(entries.filter { $0.id != id })
}

/// The line under a title in the diary: "1995 · Rewatch".
public func watchFacts(_ entry: DiaryEntry) -> String {
    [entry.title.year, entry.isTV ? "TV" : "", entry.rewatch ? "Rewatch" : ""].filter { !$0.isEmpty }.joined(separator: " · ")
}

/// Whether logging a watch of this title should start out marked as a rewatch: only when
/// it's already in the diary. Being ranked says nothing, since lists don't keep when.
public func seenBefore(_ entries: [DiaryEntry], title: TitleID, isTV: Bool) -> Bool {
    entries.contains { $0.title.id == title && $0.isTV == isTV }
}

/// The watches of one title, newest first.
public func watchesOf(_ entries: [DiaryEntry], title: TitleID, isTV: Bool) -> [DiaryEntry] {
    sortDiary(entries.filter { $0.title.id == title && $0.isTV == isTV })
}
