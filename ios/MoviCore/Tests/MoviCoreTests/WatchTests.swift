import Foundation
import Testing
@testable import MoviCore

/// The answers the website's src/core/watch.mjs gave (shared/fixtures/watch.json).
@Test func whereToWatchMatchesTheWebsite() throws {
    var url = URL(filePath: #filePath)
    for _ in 0..<5 { url.deleteLastPathComponent() }
    let cases = try JSONSerialization.jsonObject(with: Data(contentsOf: url.appending(path: "shared/fixtures/watch.json"))) as! [[String: Any]]
    func providers(_ list: Any?) -> [WatchOptions.Provider] {
        (list as! [[String: Any]]).map { .init(id: $0["id"] as! Int, name: $0["name"] as! String, logo: $0["logo"] as? String) }
    }
    var options = 0, regions = 0, countries = 0
    for c in cases {
        if let country = c["country"] as? String {
            #expect(countryName(country) ?? "" == c["name"] as? String, "\(country)")
            countries += 1
            continue
        }
        if let locale = c["locale"] as? String {
            #expect(watchRegion(locale) == c["region"] as? String, "\(locale)")
            regions += 1
            continue
        }
        let region = c["region"] as! String
        let found = watchOptions(c["results"], region: region)
        if let expected = c["expected"] as? [String: Any] {
            #expect(found?.link?.absoluteString == expected["link"] as? String, "\(region)")
            #expect(found?.stream == providers(expected["stream"]), "\(region)")
            #expect(found?.free == providers(expected["free"]), "\(region)")
            #expect(found?.buy == providers(expected["buy"]), "\(region)")
        } else {
            #expect(found == nil, "\(region)")
        }
        options += 1
    }
    #expect(options == 9 && regions == 8 && countries > 25)
}

@Test func titleDetailsCarryWhereToWatch() throws {
    let json = #"{"id":550,"title":"Fight Club","watch/providers":{"results":{"US":{"link":"https://www.themoviedb.org/movie/550/watch?locale=US","flatrate":[{"provider_id":8,"provider_name":"Netflix","display_priority":1,"logo_path":"/n.png"}]},"FR":{"flatrate":[]}}}}"#
    let info = try TitleInfo(Data(json.utf8), isTV: false)
    #expect(info.watch["US"]?.stream.map(\.name) == ["Netflix"])
    #expect(info.watch["FR"] == nil)
    #expect(try TitleInfo(Data(#"{"id":1,"title":"T","watch/providers":7}"#.utf8), isTV: false).watch.isEmpty)
}
