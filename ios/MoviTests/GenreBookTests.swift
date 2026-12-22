import Foundation
import MoviCore
import Synchronization
import Testing
@testable import Movi

@MainActor
struct GenreBookTests {
    let file = URL.temporaryDirectory.appending(path: UUID().uuidString + ".json")

    /// Answers from a made-up TMDB, counting what it was asked.
    nonisolated final class FakeTMDB: Sendable {
        let asked = Mutex<[String]>([])
        func lookUp(_ id: Int, _ isTV: Bool) throws -> [String] {
            asked.withLock { $0.append("\(isTV ? "tv" : "movie"):\(id)") }
            if id == 404 { throw URLError(.badServerResponse) }
            return id == 13 ? ["Comedy", "Drama", "Romance"] : ["Drama"]
        }
    }

    private func book(_ tmdb: FakeTMDB) -> GenreBook { GenreBook(file: file) { try tmdb.lookUp($0, $1) } }

    @Test func looksUpEachTitleOnceAndRemembersAfterARestart() async {
        let tmdb = FakeTMDB()
        let titles = [Title(id: 13, genre: "Comedy"), Title(id: 12, genre: "Animation"), Title(id: "custom_1", genre: "Horror")]
        let genres = book(tmdb)
        await genres.fill(titles, kind: .movies)
        #expect(genres.genres(of: 13, in: .movies) == ["Comedy", "Drama", "Romance"])
        // Typed-in titles aren't TMDB's to answer for.
        #expect(genres.genres(of: "custom_1", in: .movies) == nil)
        // Movies and shows with the same number are different titles.
        #expect(genres.genres(of: 13, in: .tv) == nil)
        await genres.fill(titles, kind: .movies)
        #expect(tmdb.asked.withLock { $0.sorted() } == ["movie:12", "movie:13"])

        let reopened = book(tmdb)
        #expect(reopened.genres(of: 13, in: .movies) == ["Comedy", "Drama", "Romance"])
        await reopened.fill(titles, kind: .movies)
        await reopened.fill(titles, kind: .tv)
        #expect(tmdb.asked.withLock { $0.sorted() } == ["movie:12", "movie:13", "tv:12", "tv:13"])
    }

    @Test func aFailedLookupIsTriedAgainLater() async {
        let tmdb = FakeTMDB()
        let genres = book(tmdb)
        let titles = [Title(id: 404, genre: "Drama")]
        await genres.fill(titles, kind: .movies)
        #expect(genres.genres(of: 404, in: .movies) == nil)
        await genres.fill(titles, kind: .movies)
        #expect(tmdb.asked.withLock { $0 } == ["movie:404", "movie:404"])
    }

    /// Counts how often the list would be drawn again.
    @MainActor private final class Redraws {
        var count = 0
        func watch(_ genres: GenreBook) {
            withObservationTracking { _ = genres.genres(of: 1, in: .movies) } onChange: {
                Task { @MainActor in
                    self.count += 1
                    self.watch(genres)
                }
            }
        }
    }

    @Test func manyAnswersAreShownTogether() async {
        let genres = GenreBook(file: file) { id, _ in
            try await Task.sleep(for: .milliseconds(1))
            return id == 404 ? [] : ["Drama"]
        }
        let redraws = Redraws(), titles = (300..<500).map { Title(id: .tmdb($0)) }
        redraws.watch(genres)
        await genres.fill(titles, kind: .movies)
        #expect(titles.allSatisfy { genres.genres(of: $0.id, in: .movies) != nil })
        for _ in 0..<20 { await Task.yield() }
        // Every 40, then the last six as they come.
        #expect((1...12).contains(redraws.count))
        #expect(GenreBook(file: file) { _, _ in [] }.genres(of: 499, in: .movies) == ["Drama"])
    }

    @Test func whatALeftScreenHadntAskedForIsLookedUpByTheNext() async {
        let tmdb = FakeTMDB(), titles = (100..<140).map { Title(id: .tmdb($0)) }
        let genres = GenreBook(file: file) { id, isTV in
            try await Task.sleep(for: .milliseconds(20))
            return try tmdb.lookUp(id, isTV)
        }
        let ranking = Task { await genres.fill(titles, kind: .movies) }
        while tmdb.asked.withLock({ $0.isEmpty }) { try? await Task.sleep(for: .milliseconds(2)) }
        let stats = Task { await genres.fill(titles, kind: .movies) }
        await Task.yield()
        ranking.cancel()
        await ranking.value
        await stats.value
        #expect(titles.allSatisfy { genres.genres(of: $0.id, in: .movies) == ["Drama"] })
    }

    @Test func leavingEarlyKeepsWhatWasFound() async {
        let tmdb = FakeTMDB(), titles = (100..<140).map { Title(id: .tmdb($0)) }
        let genres = GenreBook(file: file) { id, isTV in
            if id >= 110 { try await Task.sleep(for: .seconds(60)) }
            return try tmdb.lookUp(id, isTV)
        }
        let fill = Task { await genres.fill(titles, kind: .movies) }
        while tmdb.asked.withLock({ $0.count }) < 10 { try? await Task.sleep(for: .milliseconds(5)) }
        fill.cancel()
        await fill.value
        #expect(titles.prefix(10).allSatisfy { genres.genres(of: $0.id, in: .movies) == ["Drama"] })
        #expect(genres.genres(of: 139, in: .movies) == nil)
        #expect(GenreBook(file: file) { _, _ in [] }.genres(of: 100, in: .movies) == ["Drama"])
    }

    @Test func aLongListIsLookedUpWhole() async {
        let tmdb = FakeTMDB()
        let genres = book(tmdb)
        let titles = (100..<140).map { Title(id: .tmdb($0)) }
        await genres.fill(titles, kind: .tv)
        #expect(titles.allSatisfy { genres.genres(of: $0.id, in: .tv) == ["Drama"] })
        #expect(tmdb.asked.withLock { $0.count } == 40)
    }
}
