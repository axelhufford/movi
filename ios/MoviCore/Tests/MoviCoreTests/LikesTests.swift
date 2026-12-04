import Foundation
import Testing
@testable import MoviCore

/// The answers the website's src/core/likes.mjs gave (shared/fixtures/likes.json).
@Test func likesMatchTheWebsite() throws {
    struct Pair: Decodable {
        let uid: String, at: Double
        init(from decoder: any Decoder) throws {
            var c = try decoder.unkeyedContainer()
            uid = try c.decode(String.self)
            at = try c.decode(Double.self)
        }
    }
    struct On: Decodable { let liker: String, at: Double }
    struct Given: Decodable { let liker, post: String, at: Double }
    struct Item: Decodable { let kind, uid: String, post: String?, at: Double }
    struct Case: Decodable {
        let post: StoredPost?, what: String?
        let blocked: [String]?, on: [On]?, likers: [String]?, likes: [Given]?, followers: [Pair]?, limit: Int?, items: [Item]?, since: Double?, unseen: Int?
    }
    let date = { (ms: Double) in Date(timeIntervalSince1970: ms / 1000) }
    var posts = 0, lists = 0
    for c in try fixture("likes", as: [Case].self) {
        if let what = c.what {
            #expect(likedWhat(c.post?.post(id: "p")) == what)
            posts += 1
            continue
        }
        let blocked = Set(c.blocked!)
        #expect(visibleLikers(c.on!.map { Like(liker: $0.liker, at: date($0.at)) }, blocked: blocked) == c.likers!)
        let items = activityItems(likes: c.likes!.map { ($0.liker, $0.post, date($0.at)) },
                                  followers: Dictionary(uniqueKeysWithValues: c.followers!.map { ($0.uid, date($0.at)) }), me: "me", blocked: blocked, limit: c.limit!)
        #expect(items == c.items!.map { ActivityItem(kind: $0.kind == "like" ? .like : .follow, uid: $0.uid, post: $0.post, at: date($0.at)) })
        #expect(unseen(items, since: date(c.since!)) == c.unseen!)
        lists += 1
    }
    #expect(posts > 20 && lists == 60)
}

@Test func activityLeavesOutBlockedPeopleAndMe() {
    let at = { (n: Double) in Date(timeIntervalSince1970: n) }
    let items = activityItems(likes: [("ann", "p1", at(30)), ("bob", "p1", at(10)), ("me", "p1", at(40))],
                              followers: ["cat": at(20), "bob": at(50), "old": .distantPast], me: "me", blocked: ["bob"])
    #expect(items.map(\.uid) == ["ann", "cat"])
    #expect(items.map(\.kind) == [.like, .follow])
    #expect(unseen(items, since: at(25)) == 1)
}
