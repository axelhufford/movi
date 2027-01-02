import Foundation
import MoviCore
import Testing
@testable import Movi

@MainActor
struct RatingTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!
    private func store() -> LibraryStore { LibraryStore(file: URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json")) }
    private func title(_ id: Int) -> Title { Title(id: .tmdb(id), title: "T\(id)") }

    @Test func asksAfterTheTenthNewRanking() {
        let ranker = Ranker(store: store(), defaults: defaults)
        for id in 1...9 { ranker.finish(title(id), at: 0, in: .movies) }
        #expect(ranker.ratingMoments == 0)
        ranker.finish(title(10), at: 0, in: .tv)
        #expect(ranker.rankedHere == 10)
        #expect(ranker.ratingMoments == 1)
        ranker.finish(title(11), at: 0, in: .movies)
        #expect(ranker.ratingMoments == 1)
    }

    @Test func reRankingDoesNotCount() {
        let ranker = Ranker(store: store(), defaults: defaults)
        ranker.finish(title(1), at: 0, in: .movies)
        ranker.finish(title(2), at: 0, in: .movies)
        for _ in 1...20 { ranker.finish(title(1), at: 1, in: .movies) }
        #expect(ranker.rankedHere == 2)
        #expect(ranker.ratingMoments == 0)
    }

    @Test func saysWhereATitleLanded() {
        let ranker = Ranker(store: store(), defaults: defaults)
        ranker.start(title(1))
        #expect(ranker.notice == "T1 ranked #1 (10.0).")
        ranker.start(title(1))
        #expect(ranker.notice == "That’s your only ranked movie.")
        ranker.finish(title(2), at: 1, in: .movies)
        #expect(ranker.notice == "T2 ranked #2 (0.0).")
        ranker.finish(title(2), at: 0, in: .movies)
        #expect(ranker.notice == "T2 re-ranked #1 (10.0).")
    }

    /// Answers the matchup showing until the title is placed.
    private func answer(_ ranker: Ranker, _ preferNew: Bool) throws {
        let matchup = try #require(ranker.matchup)
        var session = matchup.session
        while !session.isDone { session.choose(preferNew: preferNew) }
        ranker.finish(session, in: matchup.kind)
    }

    @Test func theLastAnswerCanBeChanged() throws {
        let store = store(), ranker = Ranker(store: store, defaults: defaults)
        ranker.start(title(1))
        #expect(!ranker.canChangeAnswer) // there was no matchup
        ranker.start(title(2))
        try answer(ranker, true)
        #expect(store.ranked(.movies).map(\.id) == [2, 1])
        #expect(ranker.canChangeAnswer && ranker.loggable != nil)

        ranker.changeAnswer()
        #expect(ranker.notice == nil && !ranker.canChangeAnswer)
        #expect(store.ranked(.movies).map(\.id) == [2, 1]) // until it's answered
        try answer(ranker, false)
        #expect(store.ranked(.movies).map(\.id) == [1, 2])
        #expect(ranker.notice == "T2 re-ranked #2 (0.0).")
        #expect(ranker.rankedHere == 2) // not a third title
        #expect(ranker.loggable?.title.id == 2) // still just watched
        // And changed back.
        ranker.changeAnswer()
        try answer(ranker, true)
        #expect(store.ranked(.movies).map(\.id) == [2, 1])
        #expect(ranker.rankedHere == 2 && ranker.loggable != nil)
    }

    @Test func reRankingIsNotJustWatched() throws {
        let store = store(), ranker = Ranker(store: store, defaults: defaults)
        for id in 1...3 { store.place(title(id), at: 0, in: .movies) }
        ranker.start(title(1))
        try answer(ranker, true)
        #expect(ranker.loggable == nil && ranker.canChangeAnswer)
        ranker.changeAnswer()
        try answer(ranker, false)
        #expect(ranker.loggable == nil)
    }

    @Test func noAnswerToChangeOnceTheTitleIsGone() throws {
        let store = store(), ranker = Ranker(store: store, defaults: defaults)
        ranker.start(title(1))
        ranker.start(title(2))
        try answer(ranker, true)
        store.remove(title(2).id, from: .movies)
        #expect(!ranker.canChangeAnswer)
        ranker.changeAnswer()
        #expect(ranker.matchup == nil && store.ranked(.movies).map(\.id) == [1])
    }

    @Test func theCountOutlastsARestart() {
        let library = store()
        let first = Ranker(store: library, defaults: defaults)
        for id in 1...8 { first.finish(title(id), at: 0, in: .movies) }
        let reopened = Ranker(store: library, defaults: defaults)
        reopened.finish(title(9), at: 0, in: .movies)
        reopened.finish(title(10), at: 0, in: .movies)
        #expect(reopened.ratingMoments == 1)
    }

    @Test func asksAgainOnlyMuchLater() {
        let ranker = Ranker(store: store(), defaults: defaults)
        for id in 1...200 { ranker.finish(title(id), at: 0, in: .movies) }
        #expect(ranker.ratingMoments == 3)
    }
}
