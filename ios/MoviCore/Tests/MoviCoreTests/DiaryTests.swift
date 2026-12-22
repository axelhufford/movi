import Foundation
import Testing
@testable import MoviCore

/// The answers the website's src/core/diary.mjs gave (shared/fixtures/diary.json).
@Test func diaryMatchesTheWebsite() throws {
    struct Stored: Decodable {
        let _id: String, titleId: TitleID, isTV: Bool, day: String, at: Double, year: String?, rewatch: Bool?
        var entry: DiaryEntry {
            DiaryEntry(id: _id, title: Title(id: titleId, year: year ?? ""), isTV: isTV, day: day, rewatch: rewatch ?? false, at: Date(timeIntervalSince1970: at / 1000))
        }
    }
    struct Change: Decodable {
        let entries: [Stored], id, day: String, rewatch: Bool, added: Stored
        let withAdded, withChanged, facts, without: [String]
    }
    struct Month: Decodable { let month: String, ids: [String] }
    struct Case: Decodable {
        let day, today: String?, valid: Bool?
        let entries: [Stored]?, months: [Month]?, asked: TitleID?, askedTV, seen: Bool?, watches: [String]?
        let change: Change?
    }
    var days = 0, diaries = 0, changes = 0
    for c in try fixture("diary", as: [Case].self) {
        if let day = c.day {
            #expect(validDay(day, today: c.today!) == c.valid, "\(day)")
            days += 1
            continue
        }
        if let c = c.change {
            let entries = c.entries.map(\.entry), changed = withChange(entries, c.id, day: c.day, rewatch: c.rewatch)
            #expect(withWatch(entries, c.added.entry).map(\.id) == c.withAdded)
            #expect(changed.map(\.id) == c.withChanged)
            #expect(changed.map(watchFacts) == c.facts)
            #expect(withoutWatch(entries, c.id).map(\.id) == c.without)
            changes += 1
            continue
        }
        let entries = c.entries!.map(\.entry)
        let months = diaryMonths(entries)
        #expect(months.map(\.month) == c.months!.map(\.month))
        #expect(months.map { $0.entries.map(\.id) } == c.months!.map(\.ids))
        #expect(seenBefore(entries, title: c.asked!, isTV: c.askedTV!) == c.seen)
        #expect(watchesOf(entries, title: c.asked!, isTV: c.askedTV!).map(\.id) == c.watches)
        diaries += 1
    }
    #expect(days == 17 && diaries == 25 && changes == 12)
}

@Test func daysInThePersonsTimeZone() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try #require(TimeZone(identifier: "America/New_York"))
    // 3 AM in London on the 6th is still the 5th in New York.
    let late = try #require(ISO8601DateFormatter().date(from: "2026-12-06T03:00:00Z"))
    #expect(dayOf(late, calendar: calendar) == "2026-12-05")
    #expect(dateOf("2026-12-05", calendar: calendar).map { dayOf($0, calendar: calendar) } == "2026-12-05")
    #expect(dateOf("nope", calendar: calendar) == nil)
}

/// Whatever calendar the phone is set to, days are kept as the website keeps them.
@Test func daysAreGregorian() throws {
    #expect(Calendar.stored.identifier == .gregorian)
    #expect(Calendar.stored.timeZone == .current)
    let noon = try #require(dateOf("2026-12-05"))
    #expect(dayOf(noon) == "2026-12-05")
    #expect(Calendar(identifier: .buddhist).component(.year, from: noon) == 2569)
    #expect(validDay(dayOf(.now), today: dayOf(.now)))
}
