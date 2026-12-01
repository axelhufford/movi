import SwiftUI

/// The website's film strip, 3-1-2, and wordmark.
struct Logo: View {
    let kind: MediaKind
    /// The wordmark's size. Fixed rather than following text size, as a logo does.
    var size: CGFloat = 30

    var body: some View {
        let theme = Theme.of(kind)
        HStack(spacing: size * 0.32) {
            HStack(spacing: 0) {
                frame("3", theme)
                frame("1", theme, isActive: true).scaleEffect(1.14).zIndex(1)
                frame("2", theme)
            }
            Text("Movi")
                .font(.system(size: size, weight: .black, design: .serif)).tracking(-size * 0.034)
                .foregroundStyle(theme.text)
        }
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Movi")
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
            .background { if isActive { shape.fill(theme.surface) } }
            .overlay { shape.strokeBorder(isActive ? theme.accent : theme.text.opacity(0.2), lineWidth: isActive ? 2 : 1.5) }
    }

    private func edge(_ theme: Theme, _ isActive: Bool) -> Color { isActive ? theme.accent.opacity(0.35) : theme.text.opacity(0.12) }
}

/// TMDB's logo, which opens its site.
struct TMDBLogo: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { openURL(URL(string: "https://www.themoviedb.org")!) } label: {
            Image("TMDB").resizable().scaledToFit().frame(height: 11)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Data from TMDB, opens themoviedb.org")
    }
}

/// What the app is, and whose data it shows.
struct AboutView: View {
    @Environment(Ranker.self) private var ranker

    private var version: String {
        let info = Bundle.main.infoDictionary ?? [:]
        return "Version \(info["CFBundleShortVersionString"] as? String ?? "") (\(info["CFBundleVersion"] as? String ?? ""))"
    }

    var body: some View {
        Form {
            Section {
                VStack(spacing: 14) {
                    Logo(kind: ranker.kind, size: 44)
                    Text("Every movie and TV show ranked, one matchup at a time.").multilineTextAlignment(.center)
                    Text(version).font(.caption).foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity).padding(.vertical, 8)
            }
            Section {
                Link("movirank.com", destination: URL(string: "https://movirank.com")!)
                Link("Privacy", destination: URL(string: "https://movirank.com/privacy")!)
                Link("Support", destination: URL(string: "https://movirank.com/support")!)
                Link("Made by Axel Hufford", destination: URL(string: "https://axelhufford.com")!)
            }
            // TMDB's terms ask for this wording, in an About or Credits section.
            Section("Credits") {
                VStack(alignment: .leading, spacing: 8) {
                    TMDBLogo()
                    Text("Movie and TV details, lists and posters are from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.")
                        .font(.caption2)
                }
                .padding(.vertical, 4)
            }
        }
        .navigationTitle("About")
        .navigationBarTitleDisplayMode(.inline)
    }
}
