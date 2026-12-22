import MoviCore
import SwiftUI

/// The titles in the app at once, then any others TMDB has.
struct SearchResults: View {
    enum Purpose { case rank, watchlist }

    let query: String
    let model: BrowseModel
    let purpose: Purpose
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var bundled: [Title] = []
    @State private var online: (query: String, titles: [Title]) = ("", [])
    /// The search TMDB couldn't be asked.
    @State private var unanswered: String?

    var body: some View {
        let theme = Theme.of(model.kind)
        let text = query.trimmingCharacters(in: .whitespaces)
        // The last results stay up for the moment it takes to find the next.
        let found = BrowseList.mixed([bundled + (online.query == text ? online.titles : [])])
        let ranked = Set(store.ranked(model.kind).map(\.id)), waiting = Set(store.watchlist(model.kind).map(\.id))
        List {
          ForEach(found) { title in
            let isRanked = ranked.contains(title.id), isWaiting = waiting.contains(title.id)
            HStack(spacing: 12) {
                NavigationLink(value: TitleRef(title: title, kind: model.kind)) { TitleRow(title: title, theme: theme) }
                    .navigationLinkIndicatorVisibility(.hidden)
                Button {
                    if purpose == .rank { ranker.start(title, in: model.kind) } else { ranker.toggleWatchlist(title, in: model.kind) }
                } label: {
                    Text(label(isRanked: isRanked, isWaiting: isWaiting)).font(.subheadline.bold())
                        .foregroundStyle(purpose == .watchlist && (isRanked || isWaiting) ? theme.muted : theme.accentText)
                        .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.borderless)
                .disabled(purpose == .watchlist && (isRanked || isWaiting))
                .accessibilityLabel("\(label(isRanked: isRanked, isWaiting: isWaiting)) \(title.title)")
            }
            .swipeActions(allowsFullSwipe: false) {
                if purpose == .rank && !isRanked {
                    Button(isWaiting ? "Remove" : "Watchlist", systemImage: isWaiting ? "bookmark.slash" : "bookmark") { ranker.toggleWatchlist(title) }
                        .tint(theme.accent)
                }
            }
            .listRowBackground(theme.surface)
          }
          if found.isEmpty && online.query == text && text.count >= 2 {
              Text("Nothing called “\(text)” on TMDB.").foregroundStyle(theme.muted)
                  .listRowBackground(theme.background).listRowSeparator(.hidden)
          }
          if unanswered == text {
              Text("Couldn’t search TMDB. Check your connection and try again.").foregroundStyle(theme.muted)
                  .listRowBackground(theme.background).listRowSeparator(.hidden)
          }
          // For what TMDB doesn't have, as on the website. Once a search has had its answer,
          // so it isn't offered for a title about to appear.
          if !text.isEmpty && (online.query == text || text.count < 2) {
              Button { addOwn(text) } label: {
                  Label("Add “\(text)” as your own \(model.kind.noun)", systemImage: "plus.circle").foregroundStyle(theme.accentText)
              }
              .listRowBackground(theme.surface)
          }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .task(id: text) {
            let titles = await Catalog.find(text, in: model.kind)
            guard !Task.isCancelled else { return }
            bundled = titles
            unanswered = nil
            // Waits for a pause in typing.
            guard text.count >= 2, (try? await Task.sleep(for: .milliseconds(350))) != nil else { return }
            let others = await model.search(text)
            guard !Task.isCancelled else { return }
            if let others { online = (text, others) } else { unanswered = text }
        }
    }

    /// A title of their own: just a name, no poster or year.
    private func addOwn(_ text: String) {
        let title = Title(id: .custom("custom_\(Int(Date.now.timeIntervalSince1970 * 1000))"), title: text)
        if purpose == .rank { ranker.start(title, in: model.kind) } else { ranker.toggleWatchlist(title, in: model.kind) }
    }

    private func label(isRanked: Bool, isWaiting: Bool) -> String {
        switch purpose {
        case .rank: isRanked ? "Re-rank" : "Rank"
        case .watchlist: isRanked ? "Ranked" : isWaiting ? "Added" : "Add"
        }
    }
}
