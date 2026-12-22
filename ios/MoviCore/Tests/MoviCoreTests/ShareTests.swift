import Foundation
import MoviCore
import Testing

struct ShareTests {
    private let list = (1...5).map { Title(id: .tmdb($0), title: "T\($0)", year: "200\($0)", genre: "Drama", poster: "/\($0)") }
    private let home = URL(string: "https://movirank.com")!

    @Test func holdsTheTitlesAroundIt() {
        let middle = ShareItem(2, in: list, isTV: false)!
        #expect(middle.rank == 2 && middle.total == 5 && middle.score == 7.5)
        #expect(middle.above?.id == 1 && middle.below?.id == 3)
        #expect(ShareItem(1, in: list, isTV: false)!.above == nil)
        #expect(ShareItem(5, in: list, isTV: false)!.below == nil)
        #expect(ShareItem(9, in: list, isTV: false) == nil)
        let only = ShareItem(1, in: [list[0]], isTV: true)!
        #expect(only.score == 10 && only.above == nil && only.below == nil)
    }

    // Checked against the website's buildShareCaption.
    @Test func captionsAreTheWebsites() {
        let item = ShareItem(2, in: list, isTV: false)!
        #expect(item.caption(name: "Ann Lee", link: home) == "T2 (2002) just landed at #2 of 5 in Ann’s movie ranking: 7.5/10.\n\nRank yours: https://movirank.com\n\n#movirank #letterboxd #filmtwitter")
        #expect(item.caption(name: nil, link: home).contains("in my movie ranking"))
        #expect(item.caption(name: "  ", link: home).contains("in my movie ranking"))
        let show = ShareItem("custom_1", in: [Title(id: "custom_1", title: "Home")], isTV: true)!
        #expect(show.caption(name: nil, link: home) == "Home just landed at #1 of 1 in my TV show ranking: 10.0/10.\n\nRank yours: https://movirank.com\n\n#movirank #tvshows #ranking")
    }

    @Test func tagsGoWhenXWouldCutThemOff() {
        let long = ShareItem(1, in: [Title(id: 1, title: String(repeating: "x", count: 200))], isTV: false)!
        #expect(!long.caption(name: nil, link: home).contains("#movirank"))
        // A long link is no longer than a short one, to X.
        let link = URL(string: "https://movirank.com/" + String(repeating: "y", count: 200))!
        #expect(ShareItem(1, in: list, isTV: false)!.caption(name: nil, link: link).contains("#movirank"))
    }

    @Test func bylines() {
        let item = ShareItem(1, in: list, isTV: false)!
        #expect(item.byline(name: "Ann Lee") == "Ann’s movie ranking · 5 ranked")
        #expect(item.byline(name: nil) == "My movie ranking · 5 ranked")
        #expect(ShareItem(1, in: [list[0]], isTV: true)!.byline(name: "Ann") == "My first ranked TV show")
    }

    @Test func scoresAlwaysHaveOneDecimalAndADot() {
        #expect([10, 8.6, 0, 7.96].map(formatScore) == ["10.0", "8.6", "0.0", "8.0"])
    }

    @Test func fileNames() {
        #expect(ShareItem(1, in: [Title(id: 1, title: "Spider-Man: Homecoming")], isTV: false)!.fileName == "movirank-spider-man-homecoming-1.jpg")
        #expect(ShareItem(1, in: [Title(id: 1, title: "千と千尋")], isTV: false)!.fileName == "movirank-card-1.jpg")
    }

    @Test func linksNeverLeadToALockedPage() {
        func link(_ username: String?, _ uid: String?, _ isPrivate: Bool, _ isTV: Bool) -> String {
            rankingsLink(username: username, uid: uid, isPrivate: isPrivate, isTV: isTV).absoluteString
        }
        #expect(link("ann", "u1", false, false) == "https://movirank.com/u/ann")
        #expect(link("ann", "u1", false, true) == "https://movirank.com/u/ann?type=tv")
        #expect(link(nil, "u1", false, false) == "https://movirank.com/?u=u1")
        #expect(link(nil, "u1", false, true) == "https://movirank.com/?u=u1&type=tv")
        #expect(link("ann", "u1", true, true) == "https://movirank.com")
        #expect(link(nil, nil, false, true) == "https://movirank.com")
        #expect(titleLink(550, isTV: false)?.absoluteString == "https://movirank.com/movie/550")
        #expect(titleLink(1396, isTV: true)?.absoluteString == "https://movirank.com/tv/1396")
        #expect(titleLink("custom_1", isTV: false) == nil)
    }
}

struct TitleInfoTests {
    @Test func readsAMovie() throws {
        let info = try TitleInfo(Data(#"""
        {"id":550,"title":"Fight Club","release_date":"1999-10-15","genres":[{"id":18,"name":"Drama"}],"vote_average":8.4,"overview":"Rules.","runtime":139,
         "credits":{"cast":[{"name":"A"},{"name":"B"},{"name":"C"},{"name":"D"},{"name":"E"},{"name":"F"}],"crew":[{"name":"W","job":"Writer"},{"name":"X","job":"Director"},{"name":"Y","job":"Director"}]}}
        """#.utf8), isTV: false)
        #expect(info.title == Title(id: 550, title: "Fight Club", year: "1999", genre: "Drama", rating: 8.4))
        #expect(info.overview == "Rules." && info.length == "2h 19m" && info.seasons == nil)
        #expect(info.makers == ["X", "Y"] && info.cast == ["A", "B", "C", "D", "E"])
    }

    @Test func readsAShow() throws {
        let info = try TitleInfo(Data(#"{"id":1396,"name":"Breaking Bad","first_air_date":"2008-01-20","episode_run_time":[],"number_of_seasons":5,"created_by":[{"name":"V"}],"credits":{"cast":[],"crew":[]}}"#.utf8), isTV: true)
        #expect(info.seasons == 5 && info.length == nil && info.makers == ["V"] && info.cast.isEmpty)
    }

    @Test func oddExtrasDontLoseTheTitle() throws {
        let info = try TitleInfo(Data(#"{"id":1,"title":"T","overview":7,"runtime":"long","credits":{"cast":[{"character":"no name"}]}}"#.utf8), isTV: false)
        #expect(info.title.title == "T" && info.overview.isEmpty && info.length == nil && info.cast.isEmpty)
        #expect(throws: (any Error).self) { try TitleInfo(Data(#"{"success":false}"#.utf8), isTV: false) }
    }

    @Test func lengths() {
        func length(_ minutes: Int) -> String? { TitleInfo(title: Title(id: 1), runtime: minutes).length }
        #expect(length(45) == "45m" && length(120) == "2h" && length(61) == "1h 1m")
    }
}
