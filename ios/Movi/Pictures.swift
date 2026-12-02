import SwiftUI
import UIKit

/// Posters and photos, kept on the phone so they show at once, and without a connection.
nonisolated enum Pictures {
    /// There is no picture there, so asking again won't help.
    struct Missing: Error {}

    /// Tests put their own here.
    nonisolated(unsafe) static var session: URLSession = {
        let settings = URLSessionConfiguration.default
        settings.urlCache = URLCache(memoryCapacity: 4_000_000, diskCapacity: 150_000_000, directory: URL.cachesDirectory.appending(path: "Pictures"))
        // A picture's address changes when it does.
        settings.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: settings)
    }()

    /// Ready to draw. The system empties it when memory is short.
    private nonisolated(unsafe) static let drawn: NSCache<NSURL, UIImage> = {
        let cache = NSCache<NSURL, UIImage>()
        cache.totalCostLimit = 60_000_000
        return cache
    }()

    static func kept(_ url: URL) -> UIImage? { drawn.object(forKey: url as NSURL) }

    @concurrent static func load(_ url: URL) async throws -> UIImage {
        if let image = kept(url) { return image }
        let image = try await fetch(url)
        let ready = await image.byPreparingForDisplay() ?? image
        drawn.setObject(ready, forKey: url as NSURL, cost: Int(ready.size.width * ready.scale * ready.size.height * ready.scale * 4))
        return ready
    }

    /// A copy already on the phone, without going online for it. Nil if there's none.
    @concurrent static func saved(_ url: URL) async -> UIImage? {
        if let image = kept(url) { return image }
        return try? await fetch(url, cacheOnly: true)
    }

    @concurrent static func fetch(_ url: URL, timeout: TimeInterval = 15, cacheOnly: Bool = false) async throws -> UIImage {
        var request = URLRequest(url: url, cachePolicy: cacheOnly ? .returnCacheDataDontLoad : .returnCacheDataElseLoad, timeoutInterval: timeout)
        #if DEBUG
        if ProcessInfo.processInfo.environment["MOVI_OFFLINE"] == "1" { request.cachePolicy = .returnCacheDataDontLoad }
        #endif
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let image = UIImage(data: data) else {
            if cacheOnly { throw Missing() }
            // Or the next attempt would get this answer again.
            session.configuration.urlCache?.removeCachedResponse(for: request)
            throw status == 200 || (400..<500).contains(status) && status != 429 ? Missing() : URLError(.badServerResponse)
        }
        return image
    }
}

/// A picture from the internet. Unlike AsyncImage, one that didn't load is tried again
/// for as long as it is on screen, and one seen before shows at once.
struct Picture<Placeholder: View>: View {
    let url: URL?
    /// A smaller copy of the same picture, shown until `url` arrives if the phone has it:
    /// offline, a page's big poster still shows the one from the list.
    var smaller: URL? = nil
    @ViewBuilder let placeholder: Placeholder
    @State private var loaded: (url: URL, image: UIImage)?
    @State private var standIn: (url: URL, image: UIImage)?

    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFill() } else { placeholder }
        }
        .task(id: url) { await load() }
    }

    private var image: UIImage? {
        guard let url else { return nil }
        return loaded?.url == url ? loaded?.image : Pictures.kept(url) ?? (standIn?.url == url ? standIn?.image : nil)
    }

    private func load() async {
        guard let url, loaded?.url != url else { return }
        if let smaller, Pictures.kept(url) == nil, let image = await Pictures.saved(smaller), !Task.isCancelled {
            standIn = (url, image)
        }
        var wait = 2
        while !Task.isCancelled {
            do {
                let image = try await Pictures.load(url)
                if !Task.isCancelled { loaded = (url, image) }
                return
            } catch is Pictures.Missing {
                return
            } catch {
                guard (try? await Task.sleep(for: .seconds(wait))) != nil else { return }
                wait = min(wait * 2, 30)
            }
        }
    }
}
