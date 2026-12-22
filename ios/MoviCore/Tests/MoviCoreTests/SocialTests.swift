import Foundation
import Testing
@testable import MoviCore

struct SocialTests {
    private func stored(_ json: String) throws -> StoredPost { try JSONDecoder().decode(StoredPost.self, from: Data(json.utf8)) }

    @Test func readsEveryKindOfPost() throws {
        let ranked = try stored(#"{"uid":"u","type":"ranked","displayName":"Ann","photoURL":null,"timestamp":0,"movie":{"id":12,"title":"Finding Nemo","poster":"/p"},"rank":3,"count":null,"isTV":true}"#).post(id: "p")
        #expect(ranked?.event == .ranked(Title(id: 12, title: "Finding Nemo", poster: "/p"), rank: 3))
        #expect(ranked?.isTV == true && ranked?.id == "p" && ranked?.uid == "u")
        #expect(try stored(#"{"uid":"u","type":"milestone","count":25}"#).post(id: "p")?.event == .milestone(25))
        #expect(try stored(#"{"uid":"u","type":"top10","movie":null}"#).post(id: "p")?.event == .topTen)
        #expect(try stored(#"{"uid":"u","type":"joined"}"#).post(id: "p")?.event == .joined)
    }

    @Test func leavesOutPostsItCannotShow() throws {
        #expect(try stored(#"{"uid":"u","type":"something new"}"#).post(id: "p") == nil)
        #expect(try stored(#"{"uid":"u","type":"ranked","movie":null,"rank":1}"#).post(id: "p") == nil)
        #expect(try stored(#"{"uid":"u","type":"milestone"}"#).post(id: "p") == nil)
    }

    @Test func onlyGooglePhotosAreOpened() {
        #expect(safePhoto("https://lh3.googleusercontent.com/a/x=s96-c") != nil)
        for bad in ["http://lh3.googleusercontent.com/a", "https://example.com/a.jpg", "https://evilgoogleusercontent.com/a",
                    "https://googleusercontent.com.example.com/a", "https://example.com/@lh3.googleusercontent.com", "javascript:1", ""] {
            #expect(safePhoto(bad) == nil, "\(bad)")
        }
        #expect(safePhoto(nil) == nil)
    }

    @Test func privatePeopleAreAskedForOneByOne() {
        let uids = (0..<65).map { "u\($0)" }
        let people = Dictionary(uniqueKeysWithValues: uids.map { ($0, Person(uid: $0, displayName: $0, isPrivate: $0 == "u3" || $0 == "u40")) })
        #expect(FeedPlan.closed(uids, people: people) == ["u3", "u40"])
        #expect(FeedPlan.closed(uids, people: [:]).isEmpty)
        #expect(FeedPlan.open(uids).map(\.count) == [30, 30, 5])
        #expect(Array(FeedPlan.open(uids).joined()) == uids)
        #expect(FeedPlan.open([]).isEmpty)
    }

    @Test func privatePostsMatterAsFarBackAsTheFeedGoes() throws {
        func post(_ id: String, _ time: Double) -> Post { Post(id: id, uid: "u", displayName: "", event: .joined, date: Date(timeIntervalSince1970: time)) }
        let posts = [post("a", 10), post("b", 30), post("b", 30), post("c", 20)]
        // Not full, so anything could still show.
        #expect(FeedPlan.since(posts, limit: 4) == nil)
        #expect(FeedPlan.since([], limit: 1) == nil)
        let since = try #require(FeedPlan.since(posts, limit: 2)).timeIntervalSince1970
        #expect(since < 20 && since > 19.99)
        // A post without a date says nothing about when.
        #expect(FeedPlan.since([Post(id: "x", uid: "u", displayName: "", event: .joined, date: .distantPast)], limit: 1) == nil)
    }

    @Test func theNewestComeFirstAndOnce() {
        func post(_ id: String, _ time: Double) -> Post { Post(id: id, uid: "u", displayName: "", event: .joined, date: Date(timeIntervalSince1970: time)) }
        #expect(newest([post("a", 1), post("b", 3), post("a", 1), post("c", 2)], limit: 2).map(\.id) == ["b", "c"])
    }

    @Test func timesAndOrdinalsReadLikeTheWebsites() {
        let now = Date(timeIntervalSince1970: 10_000_000)
        func ago(_ seconds: Double) -> String { timeAgo(now.addingTimeInterval(-seconds), now: now) }
        #expect([0, 59, 60, 3599, 3600, 86399, 86400, 29.5 * 86400, 30 * 86400, 100 * 86400].map(ago)
            == ["just now", "just now", "1m ago", "59m ago", "1h ago", "23h ago", "1d ago", "29d ago", "1mo ago", "3mo ago"])
        #expect(ago(-30) == "just now")
        #expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 25, 50, 100, 111, 500].map(ordinal)
            == ["1st", "2nd", "3rd", "4th", "10th", "11th", "12th", "13th", "21st", "25th", "50th", "100th", "111th", "500th"])
    }

    @Test func readsTitleDetails() throws {
        let movie = try TitleInfo(Data(#"{"id":12,"title":"Finding Nemo","release_date":"2003-05-30","genres":[{"id":16,"name":"Animation"}],"poster_path":"/p","vote_average":7.8}"#.utf8), isTV: false).title
        #expect(movie == Title(id: 12, title: "Finding Nemo", year: "2003", genre: "Animation", poster: "/p", rating: 7.8))
        let show = try TitleInfo(Data(#"{"id":5,"name":"S","first_air_date":"","genres":[],"poster_path":null}"#.utf8), isTV: true).title
        #expect(show == Title(id: 5, title: "S", genre: "Drama"))
        #expect(throws: (any Error).self) { try TitleInfo(Data(#"{"success":false}"#.utf8), isTV: false) }
    }
}

/// The answers the website's src/core/people.mjs gave (shared/fixtures/others.json).
@Test func whatOthersSeeMatchesTheWebsite() throws {
    struct Case: Decodable { let title, shown: Title?, photo: String?, opens: Bool? }
    var titles = 0, photos = 0
    for c in try fixture("others", as: [Case].self) {
        if let title = c.title {
            #expect(shownToOthers(title) == c.shown, "\(title)")
            titles += 1
        } else {
            #expect((safePhoto(c.photo) != nil) == c.opens, "\(c.photo ?? "none")")
            photos += 1
        }
    }
    #expect(titles == 9 && photos == 15)
}

/// The answers the website's src/core/feed.mjs gave (shared/fixtures/posts.json).
@Test func postsReadAsOnTheWebsite() throws {
    struct Stored: Decodable {
        let post: StoredPost?
        init(from decoder: any Decoder) { post = try? StoredPost(from: decoder) }
    }
    struct Read: Decodable { let displayName: String, photo: Bool, title, poster, year: String?, rank, count: Int?, text: String?, spoilers: Bool?, isTV: Bool }
    struct Case: Decodable { let post: Stored, read: Read? }
    let cases = try fixture("posts", as: [Case].self)
    #expect(cases.count > 30)
    for (index, c) in cases.enumerated() {
        let post = c.post.post?.post(id: "p")
        guard let read = c.read, let post else {
            #expect((c.read == nil) == (post == nil), "post \(index)")
            continue
        }
        #expect(post.displayName == read.displayName && (post.photo != nil) == read.photo && post.isTV == read.isTV, "post \(index)")
        #expect(post.aboutTitle?.title == read.title || post.aboutTitle == nil, "post \(index)")
        #expect(post.aboutTitle?.poster == read.poster || post.aboutTitle == nil, "post \(index)")
        #expect(post.aboutTitle?.year == read.year || post.aboutTitle == nil, "post \(index)")
        switch post.event {
        case .milestone(let count): #expect(count == read.count)
        case .ranked(_, let rank): #expect(rank == read.rank)
        case .review(_, let review): #expect(review.text == read.text && review.rank == read.rank && review.spoilers == (read.spoilers ?? false))
        case .joined, .topTen: break
        }
    }
}

@Test func typedInTitlesAreFilteredForOthers() {
    let rude = Title(id: "custom_1", title: "Sh1t show", year: "2020", poster: "/p")
    #expect(shownToOthers(rude) == Title(id: "custom_1", title: "Hidden title"))
    let home = Title(id: "custom_2", title: "Our wedding video", year: "2020")
    #expect(shownToOthers(home) == home)
    // Real titles are TMDB's to name.
    let real = Title(id: 500, title: "Shit Year")
    #expect(shownToOthers(real) == real)
}
