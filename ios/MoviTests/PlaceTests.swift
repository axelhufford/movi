import Foundation
import MoviCore
import Testing
@testable import Movi

/// Quick placing, rough spots and “Does this look right?”.
@MainActor
struct PlaceTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!
    private let file = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json")
    private func store() -> LibraryStore { LibraryStore(file: file, defaults: defaults) }
    private func title(_ id: Int) -> Title { Title(id: .tmdb(id), title: "T\(id)") }
    /// 1 at the top, and so on down.
    private func filled(_ count: Int, _ kind: MediaKind = .movies) -> LibraryStore {
        let store = store()
        for id in 1...count { store.place(title(id), at: id - 1, in: kind) }
        return store
    }
    private func ids(_ store: LibraryStore, _ kind: MediaKind = .movies) -> [Int] { store.ranked(kind).map { Int($0.id.description)! } }

    /// Answers the matchup showing as if the title belonged right above `place`.
    private func answer(_ ranker: Ranker, above place: Int) throws {
        let matchup = try #require(ranker.matchup)
        var session = matchup.session
        while let index = session.opponentIndex { session.choose(preferNew: index >= place) }
        ranker.finish(session, in: matchup.kind)
    }

    // MARK: Quick and rough

    @Test func quickPlacingLeavesARoughSpot() throws {
        let store = filled(40), ranker = Ranker(store: store, defaults: defaults)
        #expect(!ranker.isQuick)
        ranker.isQuick = true
        #expect(Ranker(store: store, defaults: defaults).isQuick) // remembered
        ranker.start(title(99))
        #expect(ranker.matchup?.session.isQuick == true)
        try answer(ranker, above: 20)
        #expect(store.isRough(99, in: .movies) && !store.isRough(99, in: .tv))
        #expect(ranker.notice?.hasPrefix("T99 ranked about #") == true)
        #expect(LibraryStore(file: file, defaults: defaults).isRough(99, in: .movies))
        // Never in what is saved with the lists.
        #expect(try !String(decoding: Data(contentsOf: file), as: UTF8.self).lowercased().contains("rough"))

        // Ranked again, it's for the exact spot.
        ranker.start(title(99))
        #expect(ranker.matchup?.session.isQuick == false)
        try answer(ranker, above: 7)
        #expect(!store.isRough(99, in: .movies))
        #expect(ids(store)[7] == 99 && ranker.notice?.contains("about") == false)
        #expect(ranker.isQuick) // for the next title
    }

    @Test func shortListsAreNeverQuick() throws {
        let store = filled(15), ranker = Ranker(store: store, defaults: defaults)
        ranker.isQuick = true
        ranker.start(title(99))
        #expect(ranker.matchup?.session.isQuick == false)
        try answer(ranker, above: 4)
        #expect(!store.isRough(99, in: .movies) && ids(store)[4] == 99)
    }

    @Test func changingAQuickAnswerStaysQuick() throws {
        let store = filled(60), ranker = Ranker(store: store, defaults: defaults)
        ranker.isQuick = true
        ranker.start(title(99))
        try answer(ranker, above: 30)
        ranker.changeAnswer()
        #expect(ranker.matchup?.session.isQuick == true && ranker.matchup?.session.step == 3)
        try answer(ranker, above: 0)
        #expect(store.isRough(99, in: .movies) && ranker.rankedHere == 1)
        #expect(ids(store).count == 61)
    }

    @Test func marksGoWhenATitleIsMovedOrRemoved() {
        let store = filled(6)
        for id in 1...4 { store.place(title(id), at: 0, in: .movies, isRough: true) }
        #expect(ids(store) == [4, 3, 2, 1, 5, 6])
        store.move(from: [0], to: 3, in: .movies)
        #expect(store.rough(.movies) == ["1", "2", "3"])
        store.remove(3, from: .watchlist)
        #expect(store.rough(.movies) == ["1", "2", "3"]) // it wasn't there
        store.remove(3, from: .movies)
        store.remove([2], from: .movies)
        #expect(store.rough(.movies) == ["1"])
    }

    @Test func marksGoWithTheListsTheyWereAbout() {
        let store = store()
        store.place(title(1), at: 0, in: .movies, isRough: true)
        store.signIn("ann") // what was ranked signed out joins in
        #expect(store.isRough(1, in: .movies))
        store.signIn("bob")
        #expect(store.rough == RoughSpots())
        store.place(title(2), at: 0, in: .tv, isRough: true)
        store.signOut()
        #expect(store.isRough(2, in: .tv)) // the lists are still here
        store.putAway()
        #expect(store.rough == RoughSpots())
    }

    @Test func marksGoWhenStartingOver() throws {
        filled(3).place(title(9), at: 0, in: .movies, isRough: true)
        try Data("not lists".utf8).write(to: file)
        let damaged = store()
        #expect(damaged.loadError != nil && damaged.isRough(9, in: .movies))
        #expect(damaged.startOver())
        #expect(damaged.rough == RoughSpots())
    }

    // MARK: Compare

    @Test func comparingNeedsAPublicUsernameAndFiveTitles() {
        func person(_ name: String, isPrivate: Bool = false) -> Person {
            Person(uid: "a", username: name, displayName: "Ann", isPrivate: isPrivate)
        }
        let five = (1...5).map(title)
        #expect(RankingView.compare(person("ann"), isPrivate: false, five, .movies)?.absoluteString == "https://movirank.com/compare/ann")
        #expect(RankingView.compare(person("ann"), isPrivate: false, five, .tv)?.absoluteString == "https://movirank.com/compare/ann?type=tv")
        #expect(RankingView.compare(nil, isPrivate: false, five, .movies) == nil)
        #expect(RankingView.compare(person(""), isPrivate: false, five, .movies) == nil)
        #expect(RankingView.compare(person("ann", isPrivate: true), isPrivate: false, five, .movies) == nil)
        #expect(RankingView.compare(person("ann"), isPrivate: true, five, .movies) == nil)
        #expect(RankingView.compare(person("ann"), isPrivate: false, Array(five.dropLast()), .movies) == nil)
        // Typed in, so friends couldn't be asked about it.
        let typed = Title(id: .custom("mine"), title: "Home video")
        #expect(RankingView.compare(person("ann"), isPrivate: false, Array(five.dropLast()) + [typed], .movies) == nil)
    }

    // MARK: Does this look right?

    private func pair(_ questions: PlaceQuestions) throws -> (above: Title, below: Title) {
        guard case .pair(let above, let below)? = questions.current else { throw CancellationError() }
        return (above, below)
    }

    @Test func aPairChangesPlacesAndBack() throws {
        let store = filled(12), questions = PlaceQuestions(store: store, defaults: defaults)
        #expect(questions.current == nil)
        questions.refresh(.movies)
        let (above, below) = try pair(questions), before = ids(store), place = try #require(before.firstIndex(of: Int(above.id.description)!))
        questions.prefer(lower: true)
        var swapped = before
        swapped.swapAt(place, place + 1)
        #expect(ids(store) == swapped)
        #expect(questions.answer?.text == "\(below.title) is now #\(place + 1), just above \(above.title).")
        #expect(questions.canUndo && questions.hasMore && questions.current == nil)
        questions.undo()
        #expect(ids(store) == before)
        #expect(questions.answer?.text == "Put back as it was." && !questions.canUndo)

        // The second of the day is the last, also after a restart.
        questions.oneMore()
        let second = try pair(questions)
        #expect(second.above != above)
        questions.prefer(lower: false)
        #expect(ids(store) == before && !questions.canUndo && !questions.hasMore)
        #expect(questions.answer?.text.hasPrefix("\(second.above.title) stays at #") == true)
        questions.notNow()
        let reopened = PlaceQuestions(store: store, defaults: defaults)
        reopened.refresh(.movies)
        #expect(reopened.current == nil && reopened.answer == nil)
    }

    @Test func moviesAndShowsAreCountedApartAndEachDayIsNew() {
        let store = filled(12)
        for id in 1...12 { store.place(title(id), at: 0, in: .tv) }
        var day = Date(timeIntervalSince1970: 1_798_900_000)
        let questions = PlaceQuestions(store: store, defaults: defaults, now: { day })
        questions.refresh(.movies)
        questions.notNow()
        questions.refresh(.movies)
        #expect(questions.current == nil)
        questions.refresh(.tv)
        #expect(questions.current != nil)
        questions.refresh(.movies)
        #expect(questions.current == nil)
        day += 86_400
        questions.refresh(.movies)
        #expect(questions.current != nil)
        // An answer from yesterday doesn't use up today.
        questions.prefer(lower: false)
        day += 86_400
        questions.refresh(.movies)
        #expect(questions.answer == nil && questions.current != nil)
    }

    @Test func aRoughSpotComesFirst() throws {
        let store = filled(20), questions = PlaceQuestions(store: store, defaults: defaults)
        store.place(title(50), at: 15, in: .movies, isRough: true)
        questions.refresh(.movies)
        #expect(questions.current == .rough(title(50)))
        #expect(questions.findSpot()?.id == 50)
        _ = try pair(questions) // the next is there at once, if the matchup is cancelled
        questions.refresh(.movies) // asked once only
        _ = try pair(questions)
        #expect(questions.findSpot() == nil)
    }

    @Test func aQuestionGoesWithItsTitles() throws {
        let store = filled(12), questions = PlaceQuestions(store: store, defaults: defaults)
        questions.refresh(.movies)
        let (above, _) = try pair(questions)
        store.remove(above.id, from: .movies)
        #expect(questions.current == nil)
        questions.prefer(lower: true) // too late to count
        #expect(questions.answer == nil && ids(store).count == 11)
        questions.refresh(.movies)
        let next = try pair(questions)
        questions.prefer(lower: true)
        // Nothing to undo, or say, once one of them is gone.
        store.remove(next.above.id, from: .movies)
        #expect(!questions.canUndo)
        questions.refresh(.movies)
        #expect(questions.answer == nil)
    }

    @Test func tooFewTitlesAreNotAskedAbout() {
        let store = filled(9), questions = PlaceQuestions(store: store, defaults: defaults)
        questions.refresh(.movies)
        #expect(questions.current == nil)
        store.place(title(10), at: 9, in: .movies)
        questions.refresh(.movies)
        #expect(questions.current != nil)
    }
}
