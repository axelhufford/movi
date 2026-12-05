import Foundation
import Testing
@testable import MoviCore

/// The answers the website's src/core/reviews.mjs gave (shared/fixtures/reviews.json).
@Test func reviewsMatchTheWebsite() throws {
    struct Shown: Decodable { let _id, uid: String, at: Double }
    struct Case: Decodable {
        let text, clean: String?, length: Int?, problem: String?, slur: Bool?
        let uid: String?, title: TitleID?, isTV: Bool?, id: String?
        let following, blocked: [String]?, reviews: [Shown]?, shown: [String]?
    }
    var words = 0, ids = 0, pages = 0
    for c in try fixture("reviews", as: [Case].self) {
        if let text = c.text {
            #expect(cleanReview(text) == c.clean, "\(text.debugDescription)")
            #expect(reviewLength(text) == c.length, "\(text.debugDescription)")
            #expect(reviewProblem(text) == c.problem, "\(text.debugDescription)")
            #expect(hasSlur(text) == c.slur, "\(text.debugDescription)")
            words += 1
        } else if let id = c.id {
            #expect(reviewID(uid: c.uid!, title: c.title!, isTV: c.isTV!) == id)
            ids += 1
        } else if let reviews = c.reviews {
            let posts = reviews.map { Post(id: $0._id, uid: $0.uid, displayName: $0.uid, event: .joined, date: Date(timeIntervalSince1970: $0.at / 1000)) }
            #expect(titleReviews(posts, me: "me", following: Set(c.following!), blocked: Set(c.blocked!)).map(\.id) == c.shown!)
            pages += 1
        }
    }
    #expect(words > 30 && ids == 3 && pages == 40)
}

@Test func aReviewAsStored() throws {
    let json = #"{"uid":"u","type":"review","movie":{"id":949,"title":"Heat","poster":"/h"},"rank":3,"text":"Yes.","spoilers":true,"editedAt":null}"#
    let post = try JSONDecoder().decode(StoredPost.self, from: Data(json.utf8)).post(id: "u_review_m949")
    #expect(post?.event == .review(Title(id: 949, title: "Heat", poster: "/h"), Review(text: "Yes.", spoilers: true, rank: 3)))
    let empty = #"{"uid":"u","type":"review","movie":{"id":949,"title":"Heat"},"text":""}"#
    #expect(try JSONDecoder().decode(StoredPost.self, from: Data(empty.utf8)).post(id: "p") == nil, "nothing to show")
    #expect(likedWhat(post) == "your review of Heat")
}

/// Keeping reviews' ranks current, as the website's reviewRankChanges does.
@Test func reviewRanksMatchTheWebsite() throws {
    struct Mine: Decodable {
        let _id: String, movieId: TitleID, isTV: Bool, rank: Int?
        init(from decoder: any Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            _id = try c.decode(String.self, forKey: ._id)
            movieId = try c.decode(TitleID.self, forKey: .movieId)
            isTV = try c.decode(Bool.self, forKey: .isTV)
            // Ranks that aren't whole numbers count as none, as in JavaScript.
            rank = try? c.decode(Int.self, forKey: .rank)
        }
        enum CodingKeys: String, CodingKey { case _id, movieId, isTV, rank }
    }
    struct Entry: Decodable { let id: TitleID }
    struct Change: Decodable { let id: String, rank: Int? }
    struct Case: Decodable { let mine: [Mine]?, movies, tvShows: [Entry]?, changes: [Change]? }
    var count = 0
    for c in try fixture("reviews", as: [Case].self) {
        guard let mine = c.mine, let changes = c.changes else { continue }
        let found = reviewRankChanges(mine.map { MyReview(id: $0._id, title: $0.movieId, isTV: $0.isTV, rank: $0.rank) },
                                      movies: c.movies!.map { Title(id: $0.id, title: "") }, tv: c.tvShows!.map { Title(id: $0.id, title: "") })
        #expect(found.map(\.id) == changes.map(\.id))
        #expect(found.map(\.rank) == changes.map(\.rank))
        count += 1
    }
    #expect(count == 30)
}
