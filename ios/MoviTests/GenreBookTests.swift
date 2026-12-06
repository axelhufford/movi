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

    @Test func aLongListIsLookedUpWhole() async {
        let tmdb = FakeTMDB()
        let genres = book(tmdb)
        let titles = (100..<140).map { Title(id: .tmdb($0)) }
        await genres.fill(titles, kind: .tv)
        #expect(titles.allSatisfy { genres.genres(of: $0.id, in: .tv) == ["Drama"] })
        #expect(tmdb.asked.withLock { $0.count } == 40)
    }
}
