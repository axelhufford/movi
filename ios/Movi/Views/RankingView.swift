import MoviCore
import SwiftUI

/// Your own list, in order.
struct RankingView: View {
    let browse: () -> Void
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(Social.self) private var social
    @State private var removing: Title?
    @State private var query = ""
    @State private var opened: Extra?

    /// What the toolbar opens.
    private enum Extra: Hashable { case stats, diary(String) }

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
                ToolbarItemGroup(placement: .topBarTrailing) {
                    // One button, so the logo keeps its room.
                    if social.state == .ready, let uid = social.uid {
                        Menu("More", systemImage: "ellipsis") {
                            Button("Diary", systemImage: "calendar") { opened = .diary(uid) }
                            if !ranked.isEmpty { Button("Stats", systemImage: "chart.bar") { opened = .stats } }
                        }
                    } else if !ranked.isEmpty {
                        Button("Stats", systemImage: "chart.bar") { opened = .stats }
                    }
                    // Moving titles needs the whole list in view.
                    if !ranked.isEmpty && query.isEmpty { EditButton() }
                }
            }
            .modifier(Searching(query: $query, isShown: ranked.count >= Self.enoughToSearch, kind: kind))
            .overlay { if ranked.isEmpty && store.loadError == nil { empty } }
            .titlePages()
            .navigationDestination(item: $opened) { extra in
                switch extra {
                case .stats: StatsView(kind: kind)
                case .diary(let uid): DiaryView(uid: uid)
                }
            }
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

    /// Fewer than this fit on a screen or two, and a search bar would only crowd them.
    static let enoughToSearch = 12

    /// Every title, or those a search finds, each with its place in the whole list.
    private var shown: [(offset: Int, element: Title)] {
        let all = Array(ranked.enumerated())
        guard !query.isEmpty else { return all }
        return all.filter { matchesSearch(query, displayName: $0.element.title, username: "") }
    }

    @ViewBuilder private var rankings: some View {
        if !query.isEmpty && shown.isEmpty {
            Text("No \(kind.nouns) in your ranking match “\(query)”.")
                .foregroundStyle(theme.muted).frame(maxWidth: .infinity)
                .listRowBackground(theme.background).listRowSeparator(.hidden)
        }
        ForEach(shown, id: \.element.id) { index, title in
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
        // Places in a search's results aren't places in the list.
        .onMove(perform: query.isEmpty ? { store.move(from: $0, to: $1, in: kind) } : nil)
    }
}

/// A search bar once the list is long enough to need one.
private struct Searching: ViewModifier {
    @Binding var query: String
    let isShown: Bool
    let kind: MediaKind

    func body(content: Content) -> some View {
        if isShown {
            content
                .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search your \(kind.nouns)")
                .autocorrectionDisabled()
        } else {
            content.onAppear { query = "" }
        }
    }
}
