import SwiftUI
import WidgetKit

struct WidgetView: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var rendering

    private var theme: Theme { .of(entry.kind) }
    private var items: [WidgetSnapshot.Item] { entry.part.items }

    var body: some View {
        Group {
            if items.isEmpty { empty } else {
                switch family {
                case .systemSmall: small
                case .systemLarge: large
                default: medium
                }
            }
        }
        .foregroundStyle(theme.text)
        .containerBackground(for: .widget) { theme.background }
        .widgetURL(WidgetLink(entry.list, entry.kind).url)
    }

    private var heading: String {
        switch (entry.list, entry.kind) {
        case (.ranked, .movies): "Top movies"
        case (.ranked, .tv): "Top TV shows"
        case (.watchlist, .movies): "Watchlist"
        case (.watchlist, .tv): "TV watchlist"
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            Text(heading).font(.system(.subheadline, design: .serif, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8)
            Spacer(minLength: 0)
            if family != .systemSmall { Logo(kind: entry.kind, size: 14) }
        }
    }

    private var empty: some View {
        VStack(spacing: 8) {
            Logo(kind: entry.kind, size: 15)
            Text(entry.list == .ranked ? "Rank a \(entry.kind.noun) to see it here." : "Add a \(entry.kind.noun) to your watchlist to see it here.")
                .font(.caption).multilineTextAlignment(.center).foregroundStyle(theme.muted)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: Sizes

    @ViewBuilder private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            header
            if entry.list == .ranked {
                ForEach(items.prefix(5)) { item in
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        rank(item)
                        Text(item.title).font(.system(.footnote, design: .serif, weight: .semibold)).lineLimit(1)
                    }
                    .accessibilityElement(children: .ignore).accessibilityLabel(spoken(item))
                }
                Spacer(minLength: 0)
            } else if let next = items.first {
                HStack(alignment: .top, spacing: 8) {
                    poster(next).frame(width: 54, height: 81).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(next.title).font(.system(.footnote, design: .serif, weight: .semibold)).lineLimit(4)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(next.year).font(.caption2).foregroundStyle(theme.muted)
                    }
                }
                Spacer(minLength: 0)
                if entry.part.count > 1 { Text("and \(entry.part.count - 1) more").font(.caption2).foregroundStyle(theme.muted) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var medium: some View {
        VStack(spacing: 8) {
            header
            HStack(spacing: 8) {
                ForEach(0..<5, id: \.self) { index in
                    // Empty places keep the posters their size.
                    if index < items.count {
                        poster(items[index]).aspectRatio(2 / 3, contentMode: .fit)
                            .overlay(alignment: .topLeading) { if items[index].rank != nil { badge(items[index]) } }
                    } else {
                        Color.clear.aspectRatio(2 / 3, contentMode: .fit)
                    }
                }
            }
        }
    }

    private var large: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            ForEach(items.prefix(5)) { item in
                HStack(spacing: 10) {
                    if item.rank != nil { rank(item).frame(width: 20) }
                    poster(item).frame(width: 36, height: 54)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(item.title).font(.system(.subheadline, design: .serif, weight: .semibold)).lineLimit(2)
                        Text(item.year).font(.caption2).foregroundStyle(theme.muted)
                    }
                    Spacer(minLength: 0)
                    if let score = item.score {
                        Text(score, format: .number.precision(.fractionLength(1))).font(.subheadline.bold().monospacedDigit()).foregroundStyle(theme.score(score))
                    }
                }
                .accessibilityElement(children: .ignore).accessibilityLabel(spoken(item))
            }
            Spacer(minLength: 0)
        }
    }

    // MARK: Pieces

    private func rank(_ item: WidgetSnapshot.Item) -> some View {
        Text("\(item.rank ?? 0)").font(.footnote.bold().monospacedDigit()).foregroundStyle(theme.accentText).widgetAccentable()
    }

    @ViewBuilder private func badge(_ item: WidgetSnapshot.Item) -> some View {
        let number = Text("\(item.rank ?? 0)").font(.caption2.bold().monospacedDigit()).foregroundStyle(.white)
            .frame(minWidth: 18, minHeight: 18)
        Group {
            if rendering == .fullColor {
                number.background(theme.fill, in: .circle)
            } else {
                // A tinted Home Screen paints everything but images one color, which would
                // leave the number lost in its circle.
                Image(uiImage: Self.numeral(item.rank ?? 0)).widgetAccentedRenderingMode(.fullColor)
            }
        }
        .padding(3)
        .accessibilityHidden(true)
    }

    private static func numeral(_ rank: Int) -> UIImage {
        let size = CGSize(width: 18, height: 18)
        return UIGraphicsImageRenderer(size: size).image { _ in
            UIColor.black.withAlphaComponent(0.75).setFill()
            UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).fill()
            let words = NSAttributedString(string: "\(rank)", attributes: [
                .font: UIFont.monospacedDigitSystemFont(ofSize: 11, weight: .bold), .foregroundColor: UIColor.white
            ])
            let drawn = words.size()
            words.draw(at: CGPoint(x: (size.width - drawn.width) / 2, y: (size.height - drawn.height) / 2))
        }
    }

    /// "Number 1, Alien, score 9.5".
    private func spoken(_ item: WidgetSnapshot.Item) -> String {
        let score = item.score.map { "score " + $0.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US"))) }
        return [item.rank.map { "Number \($0)" }, item.title, score ?? (item.year.isEmpty ? nil : item.year)].compactMap(\.self).joined(separator: ", ")
    }

    private func poster(_ item: WidgetSnapshot.Item) -> some View {
        Color.clear.overlay {
            if let path = item.poster, let data = entry.posters[path], let image = UIImage(data: data) {
                Image(uiImage: image).resizable().widgetAccentedRenderingMode(.fullColor).scaledToFill()
            } else {
                Rectangle().fill(theme.text.opacity(0.1)).overlay {
                    Text(item.title).font(.caption2).multilineTextAlignment(.center).minimumScaleFactor(0.5).padding(3)
                }
            }
        }
        .clipShape(.rect(cornerRadius: 6))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken(item))
    }
}
