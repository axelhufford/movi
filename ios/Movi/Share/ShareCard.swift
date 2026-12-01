import CoreImage
import MoviCore
import UIKit

/// The website's share card: the same layout, colors and words, drawn with the phone's
/// own serif. Always light, so it looks the same from every phone.
nonisolated struct ShareCard {
    enum Format: String, CaseIterable, Identifiable, Sendable {
        case feed = "Feed 4:5", story = "Story 9:16"
        var id: Self { self }
    }

    struct Posters: Sendable {
        var hero, above, below: UIImage?
    }

    let item: ShareItem
    let byline: String
    let format: Format
    let posters: Posters

    init(_ item: ShareItem, name: String?, format: Format, posters: Posters) {
        self.item = item
        byline = item.byline(name: name)
        self.format = format
        self.posters = posters
    }

    private var layout: Layout { format == .feed ? .feed : .story }
    private var colors: Colors { item.isTV ? .tv : .movie }

    // Kept clear of the Story controls: nothing above 200 or below 1760.
    private struct Layout {
        let size: CGSize, pad, logoY, logoScale, wordmarkY, wordmarkSize, wordmarkTracking, bylineY, bylineSize: CGFloat
        let rowHeight, posterWidth, rowGap, aboveY, belowY: CGFloat
        let hero: CGRect
        let footerY, footerSize, taglineSize, taglineGap: CGFloat
        let titleSizes: [CGFloat]
        let rankSize, badgeHeight, scoreSize, pillHeight: CGFloat

        static let feed = Layout(
            size: CGSize(width: 1080, height: 1350), pad: 72, logoY: 40, logoScale: 0.88, wordmarkY: 178, wordmarkSize: 64, wordmarkTracking: -2,
            bylineY: 214, bylineSize: 25, rowHeight: 126, posterWidth: 84, rowGap: 24, aboveY: 232, belowY: 1124,
            hero: CGRect(x: 305, y: 382, width: 470, height: 705), footerY: 1296, footerSize: 40, taglineSize: 24, taglineGap: 34,
            titleSizes: [54, 48, 42, 36], rankSize: 44, badgeHeight: 74, scoreSize: 76, pillHeight: 112)
        static let story = Layout(
            size: CGSize(width: 1080, height: 1920), pad: 80, logoY: 210, logoScale: 1, wordmarkY: 372, wordmarkSize: 76, wordmarkTracking: -2.5,
            bylineY: 416, bylineSize: 28, rowHeight: 150, posterWidth: 100, rowGap: 28, aboveY: 452, belowY: 1490,
            hero: CGRect(x: 270, y: 626, width: 540, height: 810), footerY: 1706, footerSize: 46, taglineSize: 27, taglineGap: 40,
            titleSizes: [60, 53, 46, 40], rankSize: 50, badgeHeight: 84, scoreSize: 86, pillHeight: 126)
    }

    private struct Colors {
        let background, surface, surface2, text, muted, faint, ink, accent, shadow, scoreHigh: UIColor
        let frameRadius: CGFloat

        static let movie = Colors(
            background: UIColor(hex: 0xF5EFE4), surface: UIColor(hex: 0xFFFBF3), surface2: UIColor(hex: 0xEBE3D4), text: UIColor(hex: 0x1C1A17),
            muted: UIColor(hex: 0x6A635A), faint: UIColor(hex: 0xA0978A), ink: UIColor(hex: 0x1C1A17), accent: UIColor(hex: 0xC8361F),
            shadow: UIColor(hex: 0x3C2814).withAlphaComponent(0.38), scoreHigh: UIColor(hex: 0x2F6B45), frameRadius: 3)
        static let tv = Colors(
            background: UIColor(hex: 0xEEF0E5), surface: UIColor(hex: 0xF8F9F2), surface2: UIColor(hex: 0xE2E6D8), text: UIColor(hex: 0x1A1D19),
            muted: UIColor(hex: 0x5F665C), faint: UIColor(hex: 0x9AA095), ink: UIColor(hex: 0x1A1D19), accent: UIColor(hex: 0x1F6B4E),
            shadow: UIColor(hex: 0x1E2D23).withAlphaComponent(0.38), scoreHigh: UIColor(hex: 0x1A1D19), frameRadius: 10)
    }

    private static let paper = UIColor(hex: 0xFFFBF3)

    private func serif(_ size: CGFloat, _ weight: UIFont.Weight, italic: Bool = false) -> UIFont {
        var face = UIFont.systemFont(ofSize: size, weight: weight).fontDescriptor
        face = face.withDesign(.serif) ?? face
        if italic { face = face.withSymbolicTraits(face.symbolicTraits.union(.traitItalic)) ?? face }
        return UIFont(descriptor: face, size: size)
    }

    private func sans(_ size: CGFloat, _ weight: UIFont.Weight) -> UIFont { .systemFont(ofSize: size, weight: weight) }

    // MARK: Drawing

    @concurrent func image() async -> UIImage {
        let settings = UIGraphicsImageRendererFormat()
        settings.scale = 1
        settings.opaque = true
        settings.preferredRange = .standard
        return UIGraphicsImageRenderer(size: layout.size, format: settings).image { draw(in: $0.cgContext) }
    }

    private func draw(in context: CGContext) {
        backdrop(context)
        header(context)
        if let above = item.above {
            neighbor(above, rank: item.rank - 1, posters.above, y: layout.aboveY, context)
        } else {
            sentinel("▲  TOP OF MY LIST", y: layout.aboveY, context)
        }
        if let below = item.below {
            neighbor(below, rank: item.rank + 1, posters.below, y: layout.belowY, context)
        } else {
            sentinel("▼  BOTTOM OF MY LIST", y: layout.belowY, context)
        }
        hero(context)
        badge(context)
        pill(context)
        let middle = layout.size.width / 2
        write("movirank.com", serif(layout.footerSize, .bold), colors.accent, x: middle, baseline: layout.footerY, .center)
        write("Every \(item.isTV ? "show" : "movie") ranked, one matchup at a time.", serif(layout.taglineSize, .medium, italic: true), colors.muted,
              x: middle, baseline: layout.footerY + layout.taglineGap, .center)
    }

    private func backdrop(_ context: CGContext) {
        let whole = CGRect(origin: .zero, size: layout.size)
        colors.background.setFill()
        context.fill(whole)
        guard let poster = posters.hero, let blurred = blurred(poster) else { return }
        blurred.draw(in: whole, blendMode: .normal, alpha: 0.8)
        // A paper veil, heaviest at the top and bottom, keeps the words there legible.
        gradient(context, colors.background, [(0, 0.84), (0.2, 0.5), (0.5, 0.2), (0.8, 0.5), (1, 0.88)], from: 0, to: layout.size.height)
    }

    /// Filling the card, at a quarter of its size: a blur has no detail to lose.
    private func blurred(_ image: UIImage) -> UIImage? {
        let scale: CGFloat = 0.25, bleed: CGFloat = 80
        let size = CGSize(width: layout.size.width * scale, height: layout.size.height * scale)
        let settings = UIGraphicsImageRendererFormat()
        settings.scale = 1
        settings.opaque = true
        let small = UIGraphicsImageRenderer(size: size, format: settings).image { context in
            context.cgContext.scaleBy(x: scale, y: scale)
            cover(image, CGRect(origin: .zero, size: layout.size).insetBy(dx: -bleed, dy: -bleed), radius: 0, context.cgContext)
        }
        guard let input = CIImage(image: small) else { return nil }
        let output = input.clampedToExtent().applyingGaussianBlur(sigma: 60 * scale)
            .applyingFilter("CIColorControls", parameters: [kCIInputSaturationKey: 1.15]).cropped(to: input.extent)
        return CIContext().createCGImage(output, from: input.extent).map { UIImage(cgImage: $0) }
    }

    private func header(_ context: CGContext) {
        let middle = layout.size.width / 2
        strip(context)
        write("Movi", serif(layout.wordmarkSize, .heavy), colors.text, x: middle, baseline: layout.wordmarkY, .center, tracking: layout.wordmarkTracking)
        let font = serif(layout.bylineSize, .medium, italic: true)
        write(fit(byline, font, layout.size.width - layout.pad * 2), font, colors.muted, x: middle, baseline: layout.bylineY, .center)
    }

    /// The film strip, 198 by 82 before scaling.
    private func strip(_ context: CGContext) {
        context.saveGState()
        context.translateBy(x: layout.size.width / 2 - 99 * layout.logoScale, y: layout.logoY)
        context.scaleBy(x: layout.logoScale, y: layout.logoScale)
        for (x, label) in [(CGFloat(0), "3"), (136, "2")] {
            stroke(CGRect(x: x, y: 8, width: 62, height: 74), colors.frameRadius, colors.ink.withAlphaComponent(0.22), 2.5)
            fill(CGRect(x: x + 24, y: 13, width: 14, height: 4), 1, colors.ink.withAlphaComponent(0.12))
            fill(CGRect(x: x + 24, y: 73, width: 14, height: 4), 1, colors.ink.withAlphaComponent(0.12))
            write(label, serif(30, .semibold), colors.faint, x: x + 31, baseline: 56, .center)
        }
        context.translateBy(x: 93, y: 45)
        context.scaleBy(x: 1.1, y: 1.1)
        context.translateBy(x: -93, y: -45)
        let frame = CGRect(x: 62, y: 0, width: 62, height: 82)
        fill(frame, colors.frameRadius, colors.surface)
        stroke(frame, colors.frameRadius, colors.accent, 3.5)
        fill(CGRect(x: 86, y: 5, width: 14, height: 4), 1, colors.accent.withAlphaComponent(0.35))
        fill(CGRect(x: 86, y: 73, width: 14, height: 4), 1, colors.accent.withAlphaComponent(0.35))
        write("1", serif(36, .heavy), colors.accent, x: 93, baseline: 54, .center)
        context.restoreGState()
    }

    private func neighbor(_ title: Title, rank: Int, _ poster: UIImage?, y: CGFloat, _ context: CGContext) {
        context.saveGState()
        context.setAlpha(0.72)
        context.beginTransparencyLayer(auxiliaryInfo: nil)
        let frame = CGRect(x: layout.pad + 96, y: y, width: layout.posterWidth, height: layout.rowHeight), middle = y + layout.rowHeight / 2
        write("#\(rank)", serif(rank > 999 ? 34 : 42, .bold, italic: true), colors.ink.withAlphaComponent(0.4), x: layout.pad + 78, baseline: middle + 14, .right)
        picture(poster, frame, radius: 6, context)
        let x = frame.maxX + layout.rowGap, width = layout.size.width - x - layout.pad
        let (font, lines) = fit(title.title, width, lines: 1, [36, 32, 28].map { sans($0, .semibold) })
        write(lines.first ?? "", font, colors.text, x: x, baseline: middle + 2, .left)
        write(fit(facts(title), sans(26, .regular), width), sans(26, .regular), colors.muted, x: x, baseline: middle + 42, .left)
        context.endTransparencyLayer()
        context.restoreGState()
    }

    /// Stands in when there is no title above or below.
    private func sentinel(_ label: String, y: CGFloat, _ context: CGContext) {
        let font = sans(26, .bold), middle = layout.size.width / 2, center = y + layout.rowHeight / 2
        let width = write(label, font, colors.ink.withAlphaComponent(0.42), x: middle, baseline: center + font.capHeight / 2, .center, tracking: 4)
        colors.ink.withAlphaComponent(0.14).setStroke()
        context.setLineWidth(2)
        context.strokeLineSegments(between: [
            CGPoint(x: layout.pad, y: center), CGPoint(x: middle - width / 2 - 28, y: center),
            CGPoint(x: middle + width / 2 + 28, y: center), CGPoint(x: layout.size.width - layout.pad, y: center),
        ])
    }

    private func hero(_ context: CGContext) {
        let frame = layout.hero
        context.saveGState()
        context.setShadow(offset: CGSize(width: 0, height: 22), blur: 50, color: colors.shadow.cgColor)
        fill(frame, 14, colors.surface)
        context.restoreGState()
        picture(posters.hero, frame, radius: 14, context)

        context.saveGState()
        UIBezierPath(roundedRect: frame, cornerRadius: 14).addClip()
        gradient(context, colors.ink, [(0, 0), (0.55, 0.72), (1, 0.94)], from: frame.maxY - 300, to: frame.maxY)
        let x = frame.minX + 28, baseline = frame.maxY - 40
        write(fit(facts(item.title), sans(26, .regular), max(150, frame.width - pillWidth - 18)), sans(26, .regular), Self.paper.withAlphaComponent(0.78), x: x, baseline: baseline, .left)
        let (font, lines) = fit(item.title.title, frame.width - 56, lines: 2, layout.titleSizes.map { serif($0, .bold) })
        for (index, line) in lines.enumerated() {
            write(line, font, Self.paper, x: x, baseline: baseline - 46 - CGFloat(lines.count - 1 - index) * font.pointSize * 1.12, .left)
        }
        context.restoreGState()
        stroke(frame.insetBy(dx: -8, dy: -8), 21, colors.accent, 4)
    }

    private func badge(_ context: CGContext) {
        let font = serif(layout.rankSize, .bold, italic: true), label = "#\(item.rank)"
        let frame = CGRect(x: layout.hero.minX - 24, y: layout.hero.minY - 28, width: max(92, width(label, font) + 42), height: layout.badgeHeight)
        context.saveGState()
        context.setShadow(offset: CGSize(width: 0, height: 8), blur: 24, color: colors.shadow.cgColor)
        fill(frame, 16, colors.accent)
        context.restoreGState()
        write(label, font, Self.paper, x: frame.midX, baseline: frame.midY + (layout.rankSize * 0.34).rounded(), .center)
    }

    private var scoreText: String { String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), item.score) }
    private var scoreFont: UIFont { serif(layout.scoreSize, .bold) }
    private var suffixFont: UIFont { serif((layout.scoreSize * 0.36).rounded(), .semibold) }
    private var pillPad: CGFloat { (layout.scoreSize * 0.4).rounded() }
    private var pillWidth: CGFloat { width(scoreText, scoreFont) + 8 + width("/10", suffixFont) + pillPad * 2 }

    /// Larger than the rank, with "/10" so it reads as a score and not another position.
    private func pill(_ context: CGContext) {
        let frame = CGRect(x: layout.hero.maxX + 26 - pillWidth, y: layout.hero.maxY - layout.pillHeight / 2 - 10, width: pillWidth, height: layout.pillHeight)
        context.saveGState()
        context.setShadow(offset: CGSize(width: 0, height: 10), blur: 30, color: colors.shadow.cgColor)
        fill(frame, frame.height / 2, colors.surface)
        context.restoreGState()
        stroke(frame, frame.height / 2, colors.ink.withAlphaComponent(0.14), 2)
        let baseline = frame.midY + (layout.scoreSize * 0.34).rounded()
        let color = item.score >= 7 ? colors.scoreHigh : item.score >= 4 ? UIColor(hex: 0x8A6400) : colors.muted
        let score = write(scoreText, scoreFont, color, x: frame.minX + pillPad, baseline: baseline, .left)
        write("/10", suffixFont, colors.muted, x: frame.minX + pillPad + score + 8, baseline: baseline, .left)
    }

    // MARK: Pieces

    private func facts(_ title: Title) -> String { [title.year, title.genre].filter { !$0.isEmpty }.joined(separator: "  ·  ") }

    private func fill(_ rect: CGRect, _ radius: CGFloat, _ color: UIColor) {
        color.setFill()
        UIBezierPath(roundedRect: rect, cornerRadius: radius).fill()
    }

    private func stroke(_ rect: CGRect, _ radius: CGFloat, _ color: UIColor, _ width: CGFloat) {
        color.setStroke()
        let path = UIBezierPath(roundedRect: rect, cornerRadius: radius)
        path.lineWidth = width
        path.stroke()
    }

    private func gradient(_ context: CGContext, _ color: UIColor, _ stops: [(CGFloat, CGFloat)], from top: CGFloat, to bottom: CGFloat) {
        let colors = stops.map { color.withAlphaComponent($0.1).cgColor } as CFArray
        guard let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: colors, locations: stops.map(\.0)) else { return }
        context.drawLinearGradient(gradient, start: CGPoint(x: 0, y: top), end: CGPoint(x: 0, y: bottom), options: [])
    }

    private func cover(_ image: UIImage, _ rect: CGRect, radius: CGFloat, _ context: CGContext) {
        context.saveGState()
        UIBezierPath(roundedRect: rect, cornerRadius: radius).addClip()
        let scale = max(rect.width / image.size.width, rect.height / image.size.height)
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        image.draw(in: CGRect(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2, width: size.width, height: size.height))
        context.restoreGState()
    }

    /// The poster, or an empty film frame.
    private func picture(_ image: UIImage?, _ rect: CGRect, radius: CGFloat, _ context: CGContext) {
        if let image { return cover(image, rect, radius: radius, context) }
        fill(rect, radius, colors.surface2)
        stroke(rect.insetBy(dx: 1, dy: 1), radius, colors.ink.withAlphaComponent(0.12), 2)
        let scale = max(0.5, rect.width / 190), color = colors.ink.withAlphaComponent(0.18)
        context.saveGState()
        context.translateBy(x: rect.midX - 31 * scale, y: rect.minY + rect.height * 0.42 - 41 * scale)
        context.scaleBy(x: scale, y: scale)
        stroke(CGRect(x: 0, y: 0, width: 62, height: 82), 4, color, 3)
        fill(CGRect(x: 24, y: 5, width: 14, height: 5), 1, color)
        fill(CGRect(x: 24, y: 72, width: 14, height: 5), 1, color)
        context.restoreGState()
    }

    // MARK: Words

    private func width(_ text: String, _ font: UIFont) -> CGFloat { NSAttributedString(string: text, attributes: [.font: font]).size().width }

    @discardableResult
    private func write(_ text: String, _ font: UIFont, _ color: UIColor, x: CGFloat, baseline: CGFloat, _ alignment: NSTextAlignment, tracking: CGFloat = 0) -> CGFloat {
        let string = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .kern: tracking])
        // The space after the last letter isn't part of the word.
        let width = string.size().width - tracking
        let left = alignment == .center ? x - width / 2 : alignment == .right ? x - width : x
        string.draw(at: CGPoint(x: left, y: baseline - font.ascender))
        return width
    }

    private func fit(_ text: String, _ font: UIFont, _ limit: CGFloat) -> String {
        guard width(text, font) > limit else { return text }
        var kept = text
        while !kept.isEmpty, width(kept + "…", font) > limit { kept.removeLast() }
        return kept.trimmingCharacters(in: .whitespaces) + "…"
    }

    /// The largest of these that fits whole, or the smallest, cut short.
    private func fit(_ text: String, _ limit: CGFloat, lines count: Int, _ fonts: [UIFont]) -> (UIFont, [String]) {
        for font in fonts {
            let lines = wrap(text, font, limit)
            if lines.count <= count, lines.allSatisfy({ width($0, font) <= limit }) { return (font, lines) }
        }
        let font = fonts[fonts.count - 1]
        var lines = wrap(text, font, limit)
        if lines.count > count { lines = Array(lines.prefix(count - 1)) + [lines[(count - 1)...].joined(separator: " ")] }
        return (font, lines.map { fit($0, font, limit) })
    }

    private func wrap(_ text: String, _ font: UIFont, _ limit: CGFloat) -> [String] {
        var lines: [String] = []
        for word in text.split(whereSeparator: \.isWhitespace).map(String.init) {
            if let last = lines.last, width("\(last) \(word)", font) <= limit { lines[lines.count - 1] = "\(last) \(word)" } else { lines.append(word) }
        }
        return lines
    }
}

extension ShareCard.Posters {
    /// Nil for any that can't be had: the card shows an empty frame instead.
    @concurrent static func load(for item: ShareItem) async -> Self {
        async let hero = image(item.title.poster, "w780")
        async let above = image(item.above?.poster, "w342")
        async let below = image(item.below?.poster, "w342")
        return await Self(hero: hero, above: above, below: below)
    }

    func isComplete(for item: ShareItem) -> Bool {
        (hero != nil || item.title.poster == nil) && (above != nil || item.above?.poster == nil) && (below != nil || item.below?.poster == nil)
    }

    private static func image(_ path: String?, _ size: String) async -> UIImage? {
        #if DEBUG
        if ProcessInfo.processInfo.environment["MOVI_OFFLINE"] == "1" { return nil }
        #endif
        guard let path, let url = URL(string: "https://image.tmdb.org/t/p/\(size)\(path)") else { return nil }
        guard let (data, response) = try? await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 8)),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return UIImage(data: data)
    }
}
