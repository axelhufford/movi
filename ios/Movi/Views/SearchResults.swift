import MoviCore
import SwiftUI

/// The titles in the app at once, then any others TMDB has.
struct SearchResults: View {
    enum Purpose { case rank, watchlist }

    let query: String
    let model: BrowseModel
    let purpose: Purpose
    /// After adding a title of their own to the watchlist, which no search finds.
    var onAddedOwn: () -> Void = {}
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var bundled: [Title] = []
    /// TMDB's answer to a search. Without titles when it couldn't be reached.
    @State private var online: (query: String, titles: [Title]?) = ("", [])
    /// Goes up to ask the same thing again.
    @State private var tries = 0

    var body: some View {
        let theme = Theme.of(model.kind)
        let text = query.trimmingCharacters(in: .whitespaces)
        // The last results stay up for the moment it takes to find the next.
        let found = BrowseList.mixed([bundled + (online.query == text ? online.titles ?? [] : [])])
        let isAnswered = online.query == text, isUnreachable = isAnswered && online.titles == nil && text.count >= 2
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
          if isUnreachable {
              VStack(alignment: .leading, spacing: 10) {
                  Text("Couldn’t search TMDB. Check your connection and try again.").foregroundStyle(theme.muted)
                  Button("Try again") { tries += 1 }.buttonStyle(.bordered)
              }
              .listRowBackground(theme.background).listRowSeparator(.hidden)
          } else if found.isEmpty && text.count >= 2 {
              Group {
                  if isAnswered { Text("Nothing called “\(text)” on TMDB.").foregroundStyle(theme.muted) }
                  else { ProgressView().frame(maxWidth: .infinity) }
              }
              .listRowBackground(theme.background).listRowSeparator(.hidden)
          }
          // For what TMDB doesn't have, as on the website. Once a search has had its answer,
          // so it isn't offered for a title about to appear.
          if !text.isEmpty && (isAnswered && !isUnreachable || text.count < 2) {
              Button { addOwn(text) } label: {
                  Label("Add “\(text)” as your own \(model.kind.noun)", systemImage: "plus.circle").foregroundStyle(theme.accentText)
              }
              .listRowBackground(theme.surface)
          }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .task(id: Search(text: text, tries: tries)) {
            let titles = await Catalog.find(text, in: model.kind)
            guard !Task.isCancelled else { return }
            bundled = titles
            // Waits for a pause in typing.
            guard text.count >= 2, (try? await Task.sleep(for: .milliseconds(350))) != nil else { return }
            let others: [Title]? = await model.search(text)
            if !Task.isCancelled { online = (text, others) }
        }
    }

    private struct Search: Equatable { let text: String, tries: Int }

    /// A title of their own: just a name, no poster or year.
    private func addOwn(_ text: String) {
        let title = Title(id: .custom("custom_\(Int(Date.now.timeIntervalSince1970 * 1000))"), title: text)
        if purpose == .rank { return ranker.start(title, in: model.kind) }
        ranker.toggleWatchlist(title, in: model.kind)
        // Or a second tap would add it again.
        onAddedOwn()
    }

    private func label(isRanked: Bool, isWaiting: Bool) -> String {
        switch purpose {
        case .rank: isRanked ? "Re-rank" : "Rank"
        case .watchlist: isRanked ? "Ranked" : isWaiting ? "Added" : "Add"
        }
    }
}
