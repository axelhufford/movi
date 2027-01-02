import Foundation
import MoviCore
import Testing
@testable import Movi

@MainActor
struct WordingTests {
    @Test func whereToWatchNamesTheCountry() {
        #expect(WhereToWatch.heading("US") == "Where to watch in the United States")
        #expect(WhereToWatch.heading("GB") == "Where to watch in the United Kingdom")
        #expect(WhereToWatch.heading("CA") == "Where to watch in Canada")
        #expect(WhereToWatch.heading("XQ") == "Where to watch")
    }

    @Test func reportDetailsStopAtTheLimit() {
        let long = String(repeating: "a", count: 600)
        #expect(ReportView.held(long).utf16.count == ReportView.limit)
        #expect(ReportView.held("short") == "short")
        // Two units each, and never half of one.
        let faces = "a" + String(repeating: "😀", count: 300)
        #expect(ReportView.held(faces).utf16.count == ReportView.limit - 1)
        #expect(ReportView.held(faces).hasSuffix("😀"))
    }

    @Test func rankedRowsAreReadWithPlaceAndScore() {
        #expect(RankedRow.spoken(0, of: 3, Title(id: .tmdb(1), title: "Heat")) == "Number 1, Heat, score 10.0")
        #expect(RankedRow.spoken(2, of: 3, Title(id: .tmdb(1), title: "Heat"), isRough: true) == "Number 3, Heat, score 0.0, rough spot")
    }
}
