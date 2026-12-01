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
}
