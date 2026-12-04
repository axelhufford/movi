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
