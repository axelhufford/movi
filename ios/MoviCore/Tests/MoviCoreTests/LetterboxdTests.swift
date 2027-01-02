import Foundation
@testable import MoviCore
import Testing

@Test func letterboxdMatches() throws {
    struct Entry: Decodable { let title, year: String, lbRating: Double }
    struct File: Decodable { let text: String, entries: [Entry]?, error: String? }
    struct Movie: Decodable { let id: Int, rating: Double? }
    struct Match: Decodable { let movie: Movie, lbRating: Double }
    struct Merge: Decodable { let ranked: [Int], matches: [Match], list, added: [Int] }
    struct Case: Decodable { let file: File?, names: [String]?, found: String?, merge: Merge? }
    let cases = try fixture("letterboxd", as: [Case].self)
    #expect(cases.count > 100)
    var files = 0, merges = 0
    for c in cases {
        if let file = c.file {
            files += 1
            if let error = file.error {
                #expect(throws: LetterboxdProblem(message: error)) { try parseLetterboxdRatings(file.text) }
            } else {
                let expected = (file.entries ?? []).map { LetterboxdEntry(title: $0.title, year: $0.year, lbRating: $0.lbRating) }
                #expect(try parseLetterboxdRatings(file.text) == expected, "\(file.text)")
            }
        } else if let names = c.names {
            #expect(ratingsFileName(names) == c.found)
        } else if let merge = c.merge {
            merges += 1
            let matches = merge.matches.map { ImportMatch(title: Title(id: .tmdb($0.movie.id), rating: $0.movie.rating), lbRating: $0.lbRating) }
            let out = mergeImported(merge.ranked.map { Title(id: .tmdb($0)) }, matches)
            #expect(out.list.map(\.id) == merge.list.map { .tmdb($0) })
            #expect(out.added.map(\.id) == merge.added.map { .tmdb($0) })
        }
    }
    #expect(files >= 50 && merges >= 50)
}

@Test func filmsMatch() throws {
    struct Answer: Decodable { let title, original_title, release_date: String }
    struct Best: Decodable, Equatable { let index: Int, sure: Bool }
    struct Case: Decodable { let answers: [Answer], title, year: String, best: Best? }
    let cases = try fixture("films", as: [Case].self)
    #expect(cases.count > 40)
    for c in cases {
        let page = TMDBPage(titles: c.answers.enumerated().map { Title(id: .tmdb($0.offset + 1), title: $0.element.title, year: String($0.element.release_date.prefix(4))) },
                            originalNames: c.answers.map(\.original_title), totalPages: 1)
        #expect(bestAnswer(page, title: c.title, year: c.year).map { Best(index: $0.index, sure: $0.sure) } == c.best, "\(c.title) \(c.year)")
    }
}

/// A remake shown again with the original, as TMDB answers for a year of any release.
@Test func remakesAreNotTheOriginal() async throws {
    let old = Title(id: 948, title: "Halloween", year: "1978"), new = Title(id: 424139, title: "Halloween", year: "2018")
    func find(_ year: String, _ answers: @escaping (FilmYear) -> [Title]) async throws -> (Title?, [FilmYear]) {
        var asked: [FilmYear] = []
        let found = try await findFilm("Halloween", year: year) {
            asked.append($0)
            return TMDBPage(titles: answers($0), totalPages: 1)
        }
        return (found, asked)
    }
    let usual: (FilmYear) -> [Title] = {
        switch $0 {
        case .firstOut("1978"): [old]
        case .firstOut("2018"): [new]
        case .firstOut: []
        case .anyRelease, .any: [old, new]
        }
    }
    #expect(try await find("2018", usual) == (new, [.firstOut("2018")]))
    #expect(try await find("1978", usual) == (old, [.firstOut("1978")]))
    // The year Letterboxd has can be one off.
    #expect(try await find("2019", usual) == (new, [.firstOut("2019"), .anyRelease("2019")]))
    #expect(try await find("", usual) == (old, [.any]))
    // Another year's film of that name isn't it.
    #expect(try await find("1999", usual) == (nil, [.firstOut("1999"), .anyRelease("1999"), .any]))
    // By another name, only if none has the name.
    let other = Title(id: 1, title: "The Night", year: "2018")
    #expect(try await find("2018") { $0 == .any ? [old, new] : [other] } == (new, [.firstOut("2018"), .anyRelease("2018"), .any]))
    #expect(try await find("2018") { _ in [other] }.0 == other)
    await #expect(throws: URLError.self) { try await findFilm("Halloween", year: "2018") { _ in throw URLError(.timedOut) } }
    #expect(TMDBEndpoint.film("Halloween", .firstOut("2018")).query["primary_release_year"] == "2018")
    #expect(TMDBEndpoint.film("Halloween", .anyRelease("2018")).query["year"] == "2018")
    #expect(TMDBEndpoint.film("Halloween", .any).query == TMDBEndpoint.search("Halloween", isTV: false).query)
}

@Test func parseFloatReadsLikeJavaScript() {
    #expect(parseFloat("4.5") == 4.5)
    #expect(parseFloat(" 2") == 2)
    #expect(parseFloat("3.5x") == 3.5)
    #expect(parseFloat("-1") == -1)
    #expect(parseFloat(".5") == 0.5)
    #expect(parseFloat("1e1") == 10)
    #expect(parseFloat("1e") == 1)
    #expect(parseFloat("abc") == nil)
    #expect(parseFloat("") == nil)
}
