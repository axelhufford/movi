import Foundation

/// A newer version of the app on the App Store, worth a gentle mention. Never forced:
/// the app works the same either way.
public struct AppUpdate: Equatable, Sendable {
    public let version: String
    public let url: URL

    /// What Apple's lookup (itunes.apple.com/lookup?id=…) says, if it's newer than this
    /// app and this iPhone can run it.
    public init?(lookup data: Data, current: String, system: String) {
        struct Lookup: Decodable {
            struct Result: Decodable {
                let version: String
                let trackViewUrl: String?
                let minimumOsVersion: String?
            }
            let results: [Result]
        }
        guard let found = (try? JSONDecoder().decode(Lookup.self, from: data))?.results.first,
              isNewer(found.version, than: current),
              !isNewer(found.minimumOsVersion ?? "0", than: system) else { return nil }
        version = found.version
        url = found.trackViewUrl.flatMap(URL.init(string:)) ?? URL(string: "https://apps.apple.com/app/id6841715070")!
    }
}

/// Whether one version ("1.0.10") comes after another ("1.0.9"), part by part, with
/// missing parts as 0. Anything that isn't a number counts as 0, so a strange answer
/// never says an update is out.
public func isNewer(_ version: String, than other: String) -> Bool {
    let parts = { (text: String) in text.split(separator: ".").map { Int($0) ?? 0 } }
    let a = parts(version), b = parts(other)
    for i in 0..<max(a.count, b.count) {
        let x = i < a.count ? a[i] : 0, y = i < b.count ? b[i] : 0
        if x != y { return x > y }
    }
    return false
}
