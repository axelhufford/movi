import SwiftUI
import WidgetKit

/// The website's film strip, 3-1-2, and wordmark.
struct Logo: View {
    let kind: MediaKind
    /// The wordmark's size. Fixed rather than following text size, as a logo does.
    var size: CGFloat = 30
    /// On a tinted or clear Home Screen everything drawn takes one color, so a filled
    /// frame would swallow its number.
    @Environment(\.widgetRenderingMode) private var rendering

    var body: some View {
        let theme = Theme.of(kind)
        HStack(spacing: size * 0.32) {
            HStack(spacing: 0) {
                frame("3", theme)
                frame("1", theme, isActive: true).scaleEffect(1.14).zIndex(1)
                frame("2", theme)
            }
            Text("Movirank")
                .font(.system(size: size, weight: .black, design: .serif)).tracking(-size * 0.034)
                .foregroundStyle(theme.text)
        }
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Movirank")
    }

    /// TV frames have rounded corners, like little screens.
    private func frame(_ number: String, _ theme: Theme, isActive: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: kind == .tv ? size * 0.16 : 0), sprocket = RoundedRectangle(cornerRadius: 1)
        return Text(number)
            .font(.system(size: size * 0.4, weight: isActive ? .black : .semibold, design: .serif))
            .foregroundStyle(isActive ? theme.accent : theme.muted)
            .frame(width: size * 0.77, height: size * 0.95)
            .overlay(alignment: .top) { sprocket.frame(width: size * 0.2, height: size * 0.06).foregroundStyle(edge(theme, isActive)).padding(.top, size * 0.08) }
            .overlay(alignment: .bottom) { sprocket.frame(width: size * 0.2, height: size * 0.06).foregroundStyle(edge(theme, isActive)).padding(.bottom, size * 0.08) }
            .background { if isActive && rendering == .fullColor { shape.fill(theme.surface) } }
            .overlay { shape.strokeBorder(isActive ? theme.accent : theme.text.opacity(0.2), lineWidth: isActive ? 2 : 1.5) }
    }

    private func edge(_ theme: Theme, _ isActive: Bool) -> Color { isActive ? theme.accent.opacity(0.35) : theme.text.opacity(0.12) }
}
