import SwiftUI

/// The website's Matinee colors (the :root, .tv-mode and .night-mode tokens in
/// index.html): tomato for movies, bottle green for TV, light and dark.
struct Theme {
    let background, surface, text, muted, accent, accentText, scoreHigh, scoreMid: Color
    /// The accent behind white words: a little darker in dark mode, so they can be read.
    let fill: Color

    /// For words that say something worked, is waiting or went wrong. The system's green,
    /// orange and red are too pale on white.
    static let good = Color.pair(0x2F6B45, 0x5FB77A), caution = Color.pair(0x8A6400, 0xE0B84A), problem = Color.pair(0xC0392B, 0xFF7B6E)

    static func of(_ kind: MediaKind) -> Theme { kind == .movies ? movies : tv }

    private static let movies = Theme(
        background: .pair(0xF5EFE4, 0x0F0E0D), surface: .pair(0xFFFBF3, 0x1C1A18),
        text: .pair(0x1C1A17, 0xF5EFE4), muted: .pair(0x6A635A, 0xA39A8C),
        accent: .pair(0xC8361F, 0xE0492F), accentText: .pair(0xB8321F, 0xF0725A),
        scoreHigh: .pair(0x2F6B45, 0x5FB77A), scoreMid: .pair(0x8A6400, 0xE0B84A), fill: .pair(0xC8361F, 0xD0412A))
    private static let tv = Theme(
        background: .pair(0xEEF0E5, 0x0D120F), surface: .pair(0xF8F9F2, 0x151C18),
        text: .pair(0x1A1D19, 0xEEF0E5), muted: .pair(0x5F665C, 0x9AA095),
        accent: .pair(0x1F6B4E, 0x2A8A64), accentText: .pair(0x1F6B4E, 0x5CC196),
        scoreHigh: .pair(0x1A1D19, 0xEEF0E5), scoreMid: .pair(0x8A6400, 0xE0B84A), fill: .pair(0x1F6B4E, 0x258059))

    func score(_ value: Double) -> Color { value >= 7 ? scoreHigh : value >= 4 ? scoreMid : muted }
}

extension Color {
    // Nonisolated because SwiftUI resolves colors off the main thread while
    // animating; a main-actor closure here crashes.
    nonisolated static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { @Sendable traits in traits.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    nonisolated convenience init(hex: UInt32) {
        self.init(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
