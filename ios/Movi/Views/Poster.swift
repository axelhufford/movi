import MoviCore
import SwiftUI

struct Poster: View {
    let title: Title
    var size = "w342"

    var body: some View {
        Color.clear
            .aspectRatio(2 / 3, contentMode: .fit)
            .overlay {
                if let path = title.poster {
                    // Lists use the smallest size, so a phone that has shown one has that copy.
                    Picture(url: URL(string: "https://image.tmdb.org/t/p/\(size)\(path)"),
                            smaller: size == "w154" ? nil : URL(string: "https://image.tmdb.org/t/p/w154\(path)")) { placeholder }
                } else {
                    placeholder
                }
            }
            .clipShape(.rect(cornerRadius: 8))
            .accessibilityHidden(true)
    }

    private var placeholder: some View {
        Rectangle().fill(.quaternary).overlay {
            Text(title.title).font(.caption2).multilineTextAlignment(.center).minimumScaleFactor(0.5).padding(4)
        }
    }
}
