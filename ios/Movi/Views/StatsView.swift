import MoviCore
import SwiftUI

/// Your list by genre and decade, with a few insights. As on the website, without its
/// NYT lists.
struct StatsView: View {
    let kind: MediaKind
    @Environment(LibraryStore.self) private var store
    @Environment(GenreBook.self) private var genreBook
    @Environment(\.dynamicTypeSize) private var textSize
    @ScaledMetric(relativeTo: .subheadline) private var nameWidth = 110.0

    var body: some View {
        let theme = Theme.of(kind)
        let stats = Stats(store.ranked(kind), isTV: kind == .tv, watchlist: store.watchlist(kind).count) { genreBook.genres(of: $0, in: kind) }
        ScrollView {
            if stats.total == 0 {
                ContentUnavailableView("No stats yet", systemImage: "chart.bar", description: Text("Rank some \(kind.nouns) to see your stats."))
                    .padding(.top, 60)
            } else {
                VStack(alignment: .leading, spacing: 26) {
                    cards(stats, theme)
                    section("Genres") { bars(Array(stats.genres.prefix(10)), theme) }
                    section("By decade") { bars(stats.decades, theme) }
                    section("Insights") {
                        VStack(alignment: .leading, spacing: 10) {
                            ForEach(stats.insights, id: \.text) { insight in
                                HStack(alignment: .firstTextBaseline, spacing: 10) {
                                    Text(insight.icon).accessibilityHidden(true)
                                    Text(insight.text)
                                }
                                .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                                .background(theme.surface, in: .rect(cornerRadius: 12))
                            }
                        }
                    }
                }
                .padding()
            }
        }
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .task { await genreBook.fill(store.ranked(kind), kind: kind) }
        .navigationTitle("Stats")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func cards(_ stats: Stats, _ theme: Theme) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            card("\(stats.total)", "\(stats.total == 1 ? kind.noun : kind.nouns) ranked", theme)
            card("\(stats.watchlist)", "on your watchlist", theme)
            card(stats.topGenre, "top genre", theme)
            card("\(stats.genres.count)", stats.genres.count == 1 ? "genre" : "genres", theme)
        }
    }

    private func card(_ value: String, _ label: String, _ theme: Theme) -> some View {
        VStack(spacing: 4) {
            Text(value).font(.system(.title2, design: .serif, weight: .bold)).foregroundStyle(theme.accentText)
                .lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.caption).foregroundStyle(theme.muted)
        }
        .padding(.vertical, 14).padding(.horizontal, 8).frame(maxWidth: .infinity)
        .background(theme.surface, in: .rect(cornerRadius: 14))
        .accessibilityElement(children: .combine)
    }

    private func section(_ name: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(name).font(.system(.title3, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
            content()
        }
    }

    private func bars(_ rows: [(name: String, count: Int)], _ theme: Theme) -> some View {
        let most = max(rows.map(\.count).max() ?? 1, 1)
        // The name goes above its bar when large words would leave the bar no room.
        let isStacked = textSize.isAccessibilitySize
        let layout = isStacked ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 10))
        return VStack(spacing: isStacked ? 14 : 8) {
            ForEach(rows, id: \.name) { row in
                layout {
                    Text(row.name).font(.subheadline).lineLimit(2).frame(width: isStacked ? nil : nameWidth, alignment: .leading)
                    HStack(spacing: 10) {
                        GeometryReader { space in
                            Capsule().fill(theme.accent.opacity(0.85))
                                .frame(width: max(6, space.size.width * Double(row.count) / Double(most)))
                        }
                        .frame(height: 12)
                        Text("\(row.count)").font(.subheadline.monospacedDigit()).foregroundStyle(theme.muted).frame(minWidth: 28, alignment: .trailing)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(row.name): \(row.count)")
            }
        }
    }
}
