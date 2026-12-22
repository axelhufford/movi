import MoviCore
import SwiftUI

/// Which services have a title in this country, on its page. TMDB gets the list from
/// JustWatch, whose terms ask for the credit underneath.
struct WhereToWatch: View {
    let options: WatchOptions
    let region: String
    let theme: Theme
    @Environment(\.openURL) private var openURL

    /// The phone's country.
    static var region: String { Locale.current.region?.identifier.uppercased() ?? "US" }

    /// Countries whose names need "the" in a sentence.
    private static let withArticle: Set = ["AE", "BS", "CD", "CF", "CG", "DO", "GB", "GM", "KM", "MV", "NL", "PH", "PS", "SC", "US"]

    /// "Where to watch in the United States".
    static func heading(_ region: String) -> String {
        // English, like the rest of the app.
        guard let name = Locale(identifier: "en_US").localizedString(forRegionCode: region) else { return "Where to watch" }
        return "Where to watch in \(withArticle.contains(region) || name.hasSuffix("Islands") ? "the " : "")\(name)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(Self.heading(region)).font(.headline).accessibilityAddTraits(.isHeader)
            row("Stream", options.stream)
            row("Free", options.free)
            row("Rent or buy", options.buy)
            if let link = options.link {
                Button { openURL(link) } label: {
                    HStack(spacing: 4) {
                        Text("Prices and links on TMDB")
                        Image(systemName: "arrow.up.right").imageScale(.small)
                    }
                    .font(.subheadline).tapArea(8, 12)
                }
                .accessibilityHint("Opens themoviedb.org")
            }
            Text("Streaming data from JustWatch").font(.caption).foregroundStyle(theme.muted)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface, in: .rect(cornerRadius: 14))
    }

    @ViewBuilder private func row(_ label: String, _ providers: [WatchOptions.Provider]) -> some View {
        if !providers.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text(label).font(.caption.bold()).foregroundStyle(theme.muted)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(providers.prefix(12)) { provider in
                            Picture(url: provider.logo.flatMap { URL(string: "https://image.tmdb.org/t/p/w92\($0)") }) {
                                Rectangle().fill(.quaternary).overlay {
                                    Text(provider.name).font(.system(size: 8)).multilineTextAlignment(.center).minimumScaleFactor(0.5).padding(2)
                                }
                            }
                            .frame(width: 44, height: 44)
                            .clipShape(.rect(cornerRadius: 10))
                            .accessibilityElement()
                            .accessibilityLabel(provider.name)
                        }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(label)
            }
        }
    }
}
