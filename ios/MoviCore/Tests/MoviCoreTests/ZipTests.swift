import Foundation
import MoviCore
import Testing

// Made with zip(1): watched.csv (deflated), a folder, and ratings.csv (deflated); and
// ratings.csv stored without compression.
private let deflated = Data(base64Encoded: "UEsDBBQAAAAIADxUhF0/B0NTeQAAAO4gAAALAAAAd2F0Y2hlZC5jc3btyjEKg0AQQNHeU3iA0d1skcIukCYgFgELy1UHFCIJZgqv5Dm8mHoJqw+/+fCe0VSqOKk0Gmcp1Uzn9rv0af1+JcGHe+ZvR/KYtvUzqgR/zGD2+xfOnTAfzXVIJBKJRCKRSCQSiUQikUgkEolEIpFIJBKJRCKRF8kdUEsDBAoAAAAAADxUhF0AAAAAAAAAAAAAAAAIAAAAZGVsZXRlZC9QSwMEFAAAAAgAPFSEXeTp9jJrAAAAgwAAAAsAAAByYXRpbmdzLmNzdnNJLEnV8UvMTdWJTE0s0vFJLSlJLUrKr0hRCA3y1AlKLMnMS+cyMjAy0zUw1DUw0lEKSCzKLNZRCEmtSCxW0jG0tDDRySgpKSi20tcHadPLLNFP1DHRM0VoMtbxSE0sASq1NMVQmqRjygUAUEsBAh4DFAAAAAgAPFSEXT8HQ1N5AAAA7iAAAAsAAAAAAAAAAQAAAKSBAAAAAHdhdGNoZWQuY3N2UEsBAh4DCgAAAAAAPFSEXQAAAAAAAAAAAAAAAAgAAAAAAAAAAAAQAO1BogAAAGRlbGV0ZWQvUEsBAh4DFAAAAAgAPFSEXeTp9jJrAAAAgwAAAAsAAAAAAAAAAQAAAKSByAAAAHJhdGluZ3MuY3N2UEsFBgAAAAADAAMAqAAAAFwBAAAAAA==")!
private let stored = Data(base64Encoded: "UEsDBAoAAAAAADxUhF3k6fYygwAAAIMAAAALAAAAcmF0aW5ncy5jc3ZEYXRlLE5hbWUsWWVhcixMZXR0ZXJib3hkIFVSSSxSYXRpbmcKMjAyNi0wMS0wMiwiUGFyaXMsIFRleGFzIiwxOTg0LGh0dHBzOi8vYm94ZC5pdC9hLDQuNQoyMDI2LTAxLTAzLEhlYXQsMTk5NSxodHRwczovL2JveGQuaXQvYiw1ClBLAQIeAwoAAAAAADxUhF3k6fYygwAAAIMAAAALAAAAAAAAAAAAAACkgQAAAAByYXRpbmdzLmNzdlBLBQYAAAAAAQABADkAAACsAAAAAAA=")!

@Test func readsDeflatedAndStoredFiles() throws {
    let zip = try ZipArchive(deflated)
    #expect(zip.names == ["watched.csv", "deleted/", "ratings.csv"])
    #expect(ratingsFileName(zip.names) == "ratings.csv")
    let ratings = String(decoding: try zip.file("ratings.csv"), as: UTF8.self)
    #expect(try parseLetterboxdRatings(ratings) == [
        LetterboxdEntry(title: "Heat", year: "1995", lbRating: 5),
        LetterboxdEntry(title: "Paris, Texas", year: "1984", lbRating: 4.5),
    ])
    let watched = String(decoding: try zip.file("watched.csv"), as: UTF8.self)
    #expect(watched.components(separatedBy: "Amélie").count == 201)
    #expect(try ZipArchive(stored).file("ratings.csv") == zip.file("ratings.csv"))
}

@Test func refusesWhatIsntAZip() {
    #expect(throws: ZipArchive.Problem.self) { try ZipArchive(Data("Date,Name,Rating\n".utf8)) }
    #expect(throws: ZipArchive.Problem.self) { try ZipArchive(Data()) }
    #expect(throws: ZipArchive.Problem.self) { try ZipArchive(deflated.prefix(deflated.count - 30)) }
    #expect(throws: ZipArchive.Problem.self) { try ZipArchive(deflated).file("missing.csv") }
}
