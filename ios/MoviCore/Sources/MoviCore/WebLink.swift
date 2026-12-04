import Foundation

/// A movirank.com address the app can open itself: someone's profile, or a title's page.
/// The same addresses as the website's (functions/_profile.js, functions/_title.js and
/// the ?u= that 404.html forwards).
public enum WebLink: Equatable, Sendable {
    case profile(username: String)
    case title(id: Int, isTV: Bool)

    public init?(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http",
              let host = url.host()?.lowercased(), host == "movirank.com" || host == "www.movirank.com" else { return nil }
        let parts = url.path(percentEncoded: false).split(separator: "/", omittingEmptySubsequences: false).dropFirst().map(String.init)
        // A trailing slash leaves an empty last part.
        let path = parts.last == "" ? Array(parts.dropLast()) : parts
        if path.count == 2, path[0] == "u", let name = Self.username(path[1]) {
            self = .profile(username: name)
        } else if path.count == 2, path[0] == "movie" || path[0] == "tv", let id = Self.id(path[1]) {
            self = .title(id: id, isTV: path[0] == "tv")
        } else if path.isEmpty, let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
                  let name = (items.first { $0.name == "u" } ?? items.first { $0.name == "user" })?.value.flatMap(Self.username) {
            self = .profile(username: name)
        } else {
            return nil
        }
    }

    /// 3 to 20 of A-Z, 0-9 and _, perhaps after an @, as usernames are kept: lowercase.
    private static func username(_ text: String) -> String? {
        let name = text.hasPrefix("@") ? String(text.dropFirst()) : text
        let lowered = name.lowercased()
        return isUsername(lowered) && name.unicodeScalars.allSatisfy(\.isASCII) ? lowered : nil
    }

    /// A TMDB id: no leading zero, at most ten digits.
    private static func id(_ text: String) -> Int? {
        guard (1...10).contains(text.count), text.first != "0", text.allSatisfy({ ("0"..."9").contains($0) }) else { return nil }
        return Int(text)
    }
}
