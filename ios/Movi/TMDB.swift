import Foundation
import MoviCore

/// Where the browsing lists come from; tests supply their own.
nonisolated protocol TitleSource: Sendable {
    func page(_ endpoint: TMDBEndpoint, _ page: Int, isTV: Bool) async throws -> TMDBPage
}

/// TMDB, asked for the same lists as the website. Nothing about the person using
/// the app is sent beyond the titles being looked up.
nonisolated struct TMDB: TitleSource {
    // The website's key. It is public there too, and can only read.
    private static let key = "39a17d2f20e6ebc19af8eadbf015f5ab"
    private static let session: URLSession = {
        let settings = URLSessionConfiguration.default
        settings.timeoutIntervalForRequest = 10
        return URLSession(configuration: settings)
    }()

    func page(_ endpoint: TMDBEndpoint, _ page: Int, isTV: Bool) async throws -> TMDBPage {
        #if DEBUG
        if ProcessInfo.processInfo.environment["MOVI_OFFLINE"] == "1" { throw URLError(.notConnectedToInternet) }
        #endif
        let (data, response) = try await Self.session.data(from: endpoint.url(key: Self.key, page: page))
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try TMDBPage(data, isTV: isTV)
    }
}
