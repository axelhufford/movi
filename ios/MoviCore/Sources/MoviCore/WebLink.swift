import Foundation

/// A movirank.com address the app can open itself: someone's profile, or a title's page.
/// The same addresses as the website's (functions/_profile.js, functions/_title.js, the
/// ?user= that 404.html forwards, and the ?u= shared by people without a username).
public enum WebLink: Equatable, Sendable {
    case profile(username: String)
    /// Someone by their account's id.
    case person(uid: String)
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
        } else if path.isEmpty, let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems {
            // As on the website, ?u= goes before ?user=.
            if let uid = items.first(where: { $0.name == "u" })?.value.flatMap(Self.uid) {
                self = .person(uid: uid)
            } else if let name = items.first(where: { $0.name == "user" })?.value.flatMap(Self.username) {
                self = .profile(username: name)
            } else {
                return nil
            }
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

    /// An account's id: letters, digits, - and _, so never a path to somewhere else.
    private static func uid(_ text: String) -> String? {
        let isID = (1...128).contains(text.count) && text.unicodeScalars.allSatisfy {
            ("a"..."z").contains($0) || ("A"..."Z").contains($0) || ("0"..."9").contains($0) || $0 == "-" || $0 == "_"
        }
        return isID ? text : nil
    }

    /// A TMDB id: no leading zero, at most ten digits.
    private static func id(_ text: String) -> Int? {
        guard (1...10).contains(text.count), text.first != "0", text.allSatisfy({ ("0"..."9").contains($0) }) else { return nil }
        return Int(text)
    }
}
