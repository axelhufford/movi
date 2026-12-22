import Foundation

/// Where to watch a title in one country, from TMDB's watch/providers (its data comes
/// from JustWatch, which has to be credited). Mirrors src/core/watch.mjs, held
/// together by shared/fixtures/watch.json.
public struct WatchOptions: Equatable, Sendable {
    public struct Provider: Equatable, Sendable, Identifiable {
        public let id: Int
        public let name: String
        /// A TMDB image path.
        public let logo: String?

        public init(id: Int, name: String, logo: String?) {
            self.id = id
            self.name = name
            self.logo = logo
        }
    }

    /// TMDB's page for watching it there, which links on to each service.
    public let link: URL?
    /// With a subscription.
    public let stream: [Provider]
    /// Free, with or without ads.
    public let free: [Provider]
    /// To rent or buy.
    public let buy: [Provider]
}

private struct Entry {
    let provider: WatchOptions.Provider
    let priority: Double
}

/// TMDB's own order for each country, then the name. Each service once per row.
private func row(_ lists: [Any?]) -> [WatchOptions.Provider] {
    let entries: [Entry] = lists.flatMap { ($0 as? [Any]) ?? [] }.compactMap { item in
        guard let item = item as? [String: Any], let number = item["provider_id"] as? NSNumber,
              let id = Int(exactly: number.doubleValue), CFGetTypeID(number) != CFBooleanGetTypeID(),
              let name = item["provider_name"] as? String else { return nil }
        let priority = (item["display_priority"] as? NSNumber)?.doubleValue ?? 9999
        return Entry(provider: .init(id: id, name: name, logo: item["logo_path"] as? String), priority: priority)
    }
    var seen = Set<Int>()
    return entries.enumerated().sorted { a, b in
        if a.element.priority != b.element.priority { return a.element.priority < b.element.priority }
        if a.element.provider.name != b.element.provider.name { return a.element.provider.name < b.element.provider.name }
        return a.offset < b.offset
    }
    .map(\.element.provider).filter { seen.insert($0.id).inserted }
}

/// What one country has: streaming with a subscription, free, and renting or buying.
/// A service only in a better row isn't repeated lower down. Nil when there's nothing.
/// `results` is TMDB's watch/providers results, as JSONSerialization reads it.
public func watchOptions(_ results: Any?, region: String) -> WatchOptions? {
    guard let found = (results as? [String: Any])?[region.uppercased()] as? [String: Any] else { return nil }
    let stream = row([found["flatrate"]])
    var taken = Set(stream.map(\.id))
    let free = row([found["free"], found["ads"]]).filter { !taken.contains($0.id) }
    taken.formUnion(free.map(\.id))
    let buy = row([found["rent"], found["buy"]]).filter { !taken.contains($0.id) }
    if stream.isEmpty && free.isEmpty && buy.isEmpty { return nil }
    let link = (found["link"] as? String).flatMap { $0.hasPrefix("https://") ? URL(string: $0) : nil }
    return WatchOptions(link: link, stream: stream, free: free, buy: buy)
}

/// The country to show, from a language tag like "en-GB". The US without one.
public func watchRegion(_ locale: String) -> String {
    let parts = locale.split(omittingEmptySubsequences: false) { $0 == "-" || $0 == "_" }
    let region = parts.dropFirst().first { $0.count == 2 && $0.allSatisfy { $0.isASCII && $0.isLetter } }
    return region.map { $0.uppercased() } ?? "US"
}

/// Countries whose names take "the".
private let withThe: Set = ["AE", "BS", "CD", "CF", "DO", "FK", "GB", "GM", "IM", "KM", "KY", "MH", "MP", "MV", "NL", "PH", "SB", "SC", "TC", "US", "VG", "VI"]

/// "the United States", from "US": in English, like the rest of the app. Nil for a code
/// that isn't a country's.
public func countryName(_ region: String) -> String? {
    guard Locale.Region(region).isISORegion, let name = Locale(identifier: "en_US").localizedString(forRegionCode: region) else { return nil }
    return (withThe.contains(region) ? "the " : "") + name.replacing(" SAR China", with: "")
}
