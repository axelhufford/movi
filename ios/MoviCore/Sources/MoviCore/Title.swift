import Foundation

/// TMDB titles have numeric ids; titles the user typed in have "custom_…" ids.
public enum TitleID: Hashable, Sendable, Codable, CustomStringConvertible {
    case tmdb(Int)
    case custom(String)

    /// A numeric string is the same title as the number, as on the website.
    public init(_ string: String) {
        if let number = Int(string), String(number) == string { self = .tmdb(number) } else { self = .custom(string) }
    }

    public var description: String {
        switch self {
        case .tmdb(let number): String(number)
        case .custom(let string): string
        }
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(Int.self) { self = .tmdb(number) } else { self.init(try container.decode(String.self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .tmdb(let number): try container.encode(number)
        case .custom(let string): try container.encode(string)
        }
    }
}

extension TitleID: ExpressibleByIntegerLiteral, ExpressibleByStringLiteral {
    public init(integerLiteral value: Int) { self = .tmdb(value) }
    public init(stringLiteral value: String) { self.init(value) }
}

/// A movie or show, with the fields the website stores in a profile.
public struct Title: Hashable, Sendable, Codable, Identifiable {
    public var id: TitleID
    public var title: String
    public var year: String
    public var genre: String
    public var poster: String?
    public var rating: Double?

    public init(id: TitleID, title: String = "", year: String = "", genre: String = "", poster: String? = nil, rating: Double? = nil) {
        self.id = id
        self.title = title
        self.year = year
        self.genre = genre
        self.poster = poster
        self.rating = rating
    }

    // Old profiles can lack fields or store the year as a number. Decoding must
    // tolerate that: failing would hide someone's whole list.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(TitleID.self, forKey: .id)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        if let text = try? c.decode(String.self, forKey: .year) { year = text }
        else if let number = try? c.decode(Int.self, forKey: .year) { year = String(number) }
        else { year = "" }
        genre = (try? c.decode(String.self, forKey: .genre)) ?? ""
        // Often missing, and expecting them would make each one an error to catch.
        poster = try? c.decodeIfPresent(String.self, forKey: .poster)
        rating = try? c.decodeIfPresent(Double.self, forKey: .rating)
    }
}
