import MoviCore
import SwiftUI

/// Your own list, in order.
struct RankingView: View {
    let browse: () -> Void
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var removing: Title?

    private var kind: MediaKind { ranker.kind }
    private var theme: Theme { .of(kind) }
    private var ranked: [Title] { store.ranked(kind) }

    var body: some View {
        NavigationStack {
            List {
                ProblemLabel().listRowBackground(theme.surface)
                rankings
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .navigationTitle("My Ranking")
            .mainToolbar()
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    if !ranked.isEmpty { EditButton() }
                }
            }
            .overlay { if ranked.isEmpty && store.loadError == nil { empty } }
            .titlePages()
            .noticeBar()
        }
        .alert("Remove \(removing?.title ?? "")?", isPresented: Binding { removing != nil } set: { if !$0 { removing = nil } }, presenting: removing) { title in
            Button("Remove", role: .destructive) { withAnimation { store.remove(title.id, from: kind.ranked) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It leaves your rankings. You can rank it again later.")
        }
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("Nothing ranked yet", systemImage: "list.number")
        } description: {
            Text("Choose a \(kind.noun) you've seen to start your list.")
        } actions: {
            Button("Choose a \(kind.noun)", action: browse).buttonStyle(.borderedProminent)
        }
    }

    private var rankings: some View {
        ForEach(Array(ranked.enumerated()), id: \.element.id) { index, title in
            let value = score(index: index, total: ranked.count)
            NavigationLink(value: TitleRef(title: title, kind: kind)) {
                HStack(spacing: 12) {
                    Text("\(index + 1)").font(.headline.monospacedDigit()).foregroundStyle(theme.muted).frame(minWidth: 28)
                    TitleRow(title: title, theme: theme)
                    Text(value, format: .number.precision(.fractionLength(1)))
                        .font(.headline.monospacedDigit()).foregroundStyle(theme.score(value))
                }
            }
            .navigationLinkIndicatorVisibility(.hidden)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel("Number \(index + 1), \(title.title), score \(value.formatted(.number.precision(.fractionLength(1))))")
            .listRowBackground(theme.surface)
            .swipeActions(edge: .leading) {
                Button("Re-rank", systemImage: "arrow.up.arrow.down") { ranker.start(title) }.tint(theme.accent)
                Button("Share", systemImage: "square.and.arrow.up") { ranker.share(title, in: kind) }.tint(theme.scoreMid)
            }
            .swipeActions(allowsFullSwipe: false) {
                Button("Remove", systemImage: "trash") { removing = title }.tint(.red)
            }
        }
        .onMove { store.move(from: $0, to: $1, in: kind) }
    }
}
