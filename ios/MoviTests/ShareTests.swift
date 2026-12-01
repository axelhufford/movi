import Foundation
import MoviCore
import Testing
import UIKit
@testable import Movi

@MainActor
struct ShareTests {
    private func store(_ count: Int) -> LibraryStore {
        let store = LibraryStore(file: URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json"))
        for index in 0..<count { store.place(Title(id: .tmdb(index + 1), title: "T\(index + 1)", year: "1999", genre: "Drama"), at: index, in: .movies) }
        return store
    }

    @Test func finishingARankingOffersToShareIt() {
        let ranker = Ranker(store: store(3))
        ranker.finish(Title(id: 9, title: "New"), at: 1, in: .movies)
        #expect(ranker.shareable?.rank == 2 && ranker.shareable?.total == 4)
        #expect(ranker.shareable?.above?.id == 1 && ranker.shareable?.below?.id == 2)
    }

    // So the button never shares something other than what the words are about.
    @Test func anythingElseSaidTakesTheOfferAway() {
        let ranker = Ranker(store: store(3))
        ranker.finish(Title(id: 9, title: "New"), at: 1, in: .movies)
        ranker.toggleWatchlist(Title(id: 10, title: "Later"), in: .movies)
        #expect(ranker.notice != nil && ranker.shareable == nil)
        ranker.finish(Title(id: 11, title: "Newer"), at: 0, in: .movies)
        ranker.notice = nil
        #expect(ranker.shareable == nil)
    }

    @Test func onlyRankedTitlesAreShared() {
        let store = store(2), ranker = Ranker(store: store), before = store.library
        ranker.share(Title(id: 2), in: .movies)
        #expect(ranker.sharing?.rank == 2)
        ranker.sharing = nil
        ranker.share(Title(id: 99), in: .movies)
        ranker.share(Title(id: 2), in: .tv)
        #expect(ranker.sharing == nil)
        #expect(store.library == before)
    }

    @Test(arguments: ShareCard.Format.allCases) func cardsAreTheRightSize(_ format: ShareCard.Format) async {
        let poster = UIGraphicsImageRenderer(size: CGSize(width: 78, height: 117)).image { UIColor.systemBlue.setFill(); $0.fill(CGRect(x: 0, y: 0, width: 78, height: 117)) }
        let long = Title(id: 2, title: String(repeating: "Extraordinarily ", count: 12), year: "", genre: "")
        let list = [Title(id: 1, title: ""), long, Title(id: 3, title: "Supercalifragilisticexpialidocious" + String(repeating: "x", count: 60))]
        for (id, posters) in [(1, ShareCard.Posters()), (2, .init(hero: poster, above: poster)), (3, .init(hero: poster))] as [(TitleID, ShareCard.Posters)] {
            for isTV in [true, false] {
                let image = await ShareCard(ShareItem(id, in: list, isTV: isTV)!, name: "Ann Lee", format: format, posters: posters).image()
                #expect(image.size == CGSize(width: 1080, height: format == .feed ? 1350 : 1920) && image.scale == 1)
            }
        }
    }

    @Test func missingPostersAreNoticed() {
        let list = [Title(id: 1, title: "A", poster: "/a"), Title(id: 2, title: "B")]
        let item = ShareItem(1, in: list, isTV: false)!
        #expect(!ShareCard.Posters().isComplete(for: item))
        // B has none to load.
        #expect(ShareCard.Posters(hero: UIImage()).isComplete(for: item))
    }
}
