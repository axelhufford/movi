import SwiftUI
import Testing
import UIKit
@testable import Movi

@MainActor
struct ThemeTests {
    /// SwiftUI does this while animating. It used to crash.
    @Test func colorsResolveOffTheMainThread() async {
        let color = UIColor(Color.pair(0xFF0000, 0x00FF00))
        let dark = await Task.detached {
            color.resolvedColor(with: UITraitCollection(userInterfaceStyle: .dark))
        }.value
        #expect(dark == UIColor(hex: 0x00FF00))
    }

    /// White words on the filled buttons, the notice and the badges.
    @Test(arguments: MediaKind.allCases) func whiteStandsOutOnTheFill(kind: MediaKind) {
        for style in [UIUserInterfaceStyle.light, .dark] {
            #expect(contrast(.white, Theme.of(kind).fill, style) >= 4.5)
        }
    }

    @Test func statusWordsStandOutOnAFormsBackground() {
        for (name, color) in [("good", Theme.good), ("caution", Theme.caution), ("problem", Theme.problem)] {
            for style in [UIUserInterfaceStyle.light, .dark] {
                #expect(contrast(color, Color(uiColor: .secondarySystemGroupedBackground), style) >= 4.5, "\(name)")
            }
        }
    }

    private func contrast(_ a: Color, _ b: Color, _ style: UIUserInterfaceStyle) -> Double {
        let lights = [a, b].map { color in
            var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0
            UIColor(color).resolvedColor(with: UITraitCollection(userInterfaceStyle: style)).getRed(&red, green: &green, blue: &blue, alpha: nil)
            let linear = [red, green, blue].map { $0 <= 0.04045 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4) }
            return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
        }.sorted()
        return Double((lights[1] + 0.05) / (lights[0] + 0.05))
    }
}
