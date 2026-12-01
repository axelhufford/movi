import SwiftUI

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
