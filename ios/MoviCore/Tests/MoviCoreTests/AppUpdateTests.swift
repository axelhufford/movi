import Foundation
import MoviCore
import Testing

@Test(arguments: [
    ("1.0.3", "1.0.2", true),
    ("1.0.10", "1.0.9", true),
    ("1.1", "1.0.9", true),
    ("2.0", "1.9.9", true),
    ("1.0.1", "1.0", true),
    ("1.0.2", "1.0.2", false),
    ("1.0", "1.0.0", false),
    ("1.0.2", "1.0.3", false),
    ("1.0.9", "1.0.10", false),
    ("", "1.0.2", false),
    ("beta", "1.0.2", false),
])
func comparesVersions(_ version: String, _ other: String, _ newer: Bool) {
    #expect(isNewer(version, than: other) == newer)
}

private func lookup(_ version: String, minimumOS: String = "18.0", url: String? = "https://apps.apple.com/us/app/movirank/id6841715070") -> Data {
    var result: [String: Any] = ["version": version, "minimumOsVersion": minimumOS]
    if let url { result["trackViewUrl"] = url }
    return try! JSONSerialization.data(withJSONObject: ["resultCount": 1, "results": [result]])
}

@Test func offersANewerVersion() {
    let update = AppUpdate(lookup: lookup("1.0.3"), current: "1.0.2", system: "26.1")
    #expect(update?.version == "1.0.3")
    #expect(update?.url.absoluteString == "https://apps.apple.com/us/app/movirank/id6841715070")
}

@Test func leavesTheSameOrAnOlderVersionAlone() {
    #expect(AppUpdate(lookup: lookup("1.0.2"), current: "1.0.2", system: "26.1") == nil)
    // The App Store can lag behind a build being tried out.
    #expect(AppUpdate(lookup: lookup("1.0.2"), current: "1.0.3", system: "26.1") == nil)
}

@Test func leavesAnUpdateThisIPhoneCantRunAlone() {
    #expect(AppUpdate(lookup: lookup("1.1", minimumOS: "27.0"), current: "1.0.3", system: "26.1") == nil)
    #expect(AppUpdate(lookup: lookup("1.1", minimumOS: "26.1"), current: "1.0.3", system: "26.1") != nil)
}

@Test func linksToTheAppStoreWithoutAnAddress() {
    #expect(AppUpdate(lookup: lookup("1.0.3", url: nil), current: "1.0.2", system: "26.1")?.url.absoluteString == "https://apps.apple.com/app/id6841715070")
}

@Test func ignoresAnswersItCantRead() {
    #expect(AppUpdate(lookup: Data("{\"resultCount\":0,\"results\":[]}".utf8), current: "1.0.2", system: "26.1") == nil)
    #expect(AppUpdate(lookup: Data("<html>".utf8), current: "1.0.2", system: "26.1") == nil)
}
