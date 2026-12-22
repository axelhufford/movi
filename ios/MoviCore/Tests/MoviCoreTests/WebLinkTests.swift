import Foundation
import MoviCore
import Testing

@Test(arguments: [
    ("https://movirank.com/u/axel_h", WebLink.profile(username: "axel_h")),
    ("https://movirank.com/u/@Axel_H/", .profile(username: "axel_h")),
    ("https://www.movirank.com/u/sam", .profile(username: "sam")),
    ("https://movirank.com/?u=Xk3fQ9aBcDeFgHiJkLmNoPqRsT12", .person(uid: "Xk3fQ9aBcDeFgHiJkLmNoPqRsT12")),
    ("https://movirank.com/?u=Xk3fQ9aBcDeFgHiJkLmNoPqRsT12&type=tv", .person(uid: "Xk3fQ9aBcDeFgHiJkLmNoPqRsT12")),
    ("https://www.movirank.com?user=sam&u=u1", .person(uid: "u1")),
    ("https://movirank.com/?user=Sam", .profile(username: "sam")),
    ("https://movirank.com/movie/550", .title(id: 550, isTV: false)),
    ("https://movirank.com/tv/1399/", .title(id: 1399, isTV: true)),
    ("http://movirank.com/movie/550", .title(id: 550, isTV: false)),
])
func opensMoviranksLinks(_ text: String, _ link: WebLink) {
    #expect(WebLink(URL(string: text)!) == link)
}

@Test(arguments: [
    "https://movirank.com/", "https://movirank.com/how-it-works", "https://movirank.com/u/ab", "https://movirank.com/u/sam/rankings",
    "https://movirank.com/movie/0550", "https://movirank.com/movie/abc", "https://movirank.com/movie/12345678901",
    "https://example.com/u/sam", "https://movirank.com.evil.com/u/sam", "movirank://ranked/movies", "https://movirank.com/u/sám",
    "https://movirank.com/privacy?u=sam", "https://movirank.com/?u=", "https://movirank.com/?u=a%2Fb", "https://movirank.com/?user=ab",
])
func leavesOtherLinksAlone(_ text: String) {
    #expect(WebLink(URL(string: text)!) == nil)
}
