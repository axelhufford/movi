import MoviCore
import SwiftUI

/// Your own list, in order.
struct RankingView: View {
    let browse: () -> Void
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(Social.self) private var social
    @Environment(GenreBook.self) private var genreBook
    @Environment(PlaceQuestions.self) private var questions
    @Environment(\.scenePhase) private var scenePhase
    @State private var removing: Title?
    @State private var query = ""
    /// Only titles of this genre, as the website's genre buttons do.
    @State private var genre: String?
    @State private var opened: Extra?

    /// What the toolbar opens.
    private enum Extra: Hashable { case stats, diary(String) }

    private var kind: MediaKind { ranker.kind }
    private var theme: Theme { .of(kind) }
    private var ranked: [Title] { store.ranked(kind) }

    var body: some View {
        // Counted from every title, so once each time this is drawn.
        let genres = genres
        NavigationStack {
            List {
                ProblemLabel().listRowBackground(theme.surface)
                if genres.count > 1 { genreButtons(genres) }
                if !isNarrowed && (questions.answer != nil || questions.current != nil) {
                    PlaceCheckCard(kind: kind)
                        .listRowBackground(theme.surface).moveDisabled(true)
                }
                rankings
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .navigationTitle("My Ranking")
            .mainToolbar()
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if social.keepsDiary, let uid = social.uid {
                        Button("Diary", systemImage: "calendar") { opened = .diary(uid) }
                    }
                    // One button, so the logo keeps its room.
                    if social.keepsDiary, !ranked.isEmpty {
                        Menu("More", systemImage: "ellipsis") {
                            Button("Stats", systemImage: "chart.bar") { opened = .stats }
                            if let compare {
                                ShareLink(item: compare) {
                                    Text("Compare")
                                    Text("A link for friends to compare their taste with yours")
                                    Image(systemName: "person.2")
                                }
                            }
                        }
                    } else if !ranked.isEmpty {
                        Button("Stats", systemImage: "chart.bar") { opened = .stats }
                    }
                    // Moving titles needs the whole list, or one genre of it, in view.
                    if !ranked.isEmpty && query.isEmpty { EditButton() }
                }
            }
            .modifier(Searching(query: $query, isShown: ranked.count >= Self.enoughToSearch, kind: kind))
            .overlay {
                if ranked.isEmpty && store.loadError == nil {
                    if let awaited = store.awaited { ListAwaited(what: "ranking", awaited: awaited) } else { empty }
                }
            }
            .onChange(of: Asked(kind: kind, ranked: ranked.map(\.id), rough: store.rough(kind), isActive: scenePhase == .active), initial: true) {
                questions.refresh(kind)
            }
            // Movies and shows have different genres.
            .onChange(of: kind) { genre = nil }
            // Without its button, or any buttons, there'd be nothing to turn it off with.
            .onChange(of: genres.map(\.name)) { _, names in
                if let chosen = genre, names.count < 2 || !names.contains(chosen) { genre = nil }
            }
            .task(id: [kind.rawValue] + ranked.map(\.id.description)) { await genreBook.fill(ranked, kind: kind) }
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
            Text("It leaves your ranking. You can rank it again later.")
        }
    }

    /// What the daily question depends on. The day may be another when the app comes back.
    private struct Asked: Equatable {
        let kind: MediaKind
        let ranked: [TitleID]
        let rough: Set<String>
        let isActive: Bool
    }

    /// Where friends can compare with me, if they could see my list there and it's long enough.
    private var compare: URL? {
        guard social.state == .ready else { return nil }
        return Self.compare(social.me, isPrivate: store.library.isPrivate, ranked, kind)
    }

    static func compare(_ me: Person?, isPrivate: Bool, _ list: [Title], _ kind: MediaKind) -> URL? {
        guard let me, !me.username.isEmpty, !me.isPrivate, !isPrivate, comparable(list) >= compareTitles else { return nil }
        return compareLink(username: me.username, isTV: kind == .tv)
    }

    private var empty: some View {
        ContentUnavailableView {
            Label("Nothing ranked yet", systemImage: "list.number")
        } description: {
            Text("Choose a \(kind.noun) you’ve seen to start your list.")
        } actions: {
            Button(action: browse) { Text("Choose a \(kind.noun)").foregroundStyle(.white) }.prominent(theme)
        }
    }

    /// Fewer than this fit on a screen or two, and a search bar would only crowd them.
    static let enoughToSearch = 12

    /// The genres in the list, most titles first.
    private var genres: [(name: String, count: Int)] {
        Genres.counted(ranked) { genreBook.genres(of: $0, in: kind) }
    }

    private func isOf(_ genre: String, _ title: Title) -> Bool {
        Genres.of(title, known: genreBook.genres(of: title.id, in: kind)).contains(genre)
    }

    /// When only some of the list is in view.
    private var isNarrowed: Bool { !query.isEmpty || genre != nil }

    /// Every title, or those of the genre and search chosen, each with its place in the whole list.
    private var shown: [(offset: Int, element: Title)] {
        let words = searchWords(query)
        return Array(ranked.enumerated()).filter { _, title in
            (genre.map { isOf($0, title) } ?? true) && (query.isEmpty || matchesSearch(words: words, displayName: title.title))
        }
    }

    /// Within a genre, a title lands just above the one it's dropped in front of.
    private func move(from source: IndexSet, to destination: Int) {
        guard genre != nil else { return store.move(from: source, to: destination, in: kind) }
        guard let whole = wholeListMove(from: source, to: destination, shown: shown.map(\.offset)) else { return }
        store.move(from: whole.source, to: whole.destination, in: kind)
    }

    private func genreButtons(_ genres: [(name: String, count: Int)]) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    pill("All", isOn: genre == nil, label: "All \(kind.nouns)") { genre = nil }
                    ForEach(genres, id: \.name) { name, count in
                        pill(name, isOn: genre == name, label: "\(name), \(count) \(count == 1 ? kind.noun : kind.nouns)") {
                            genre = genre == name ? nil : name
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            if let genre {
                let count = ranked.count { isOf(genre, $0) }
                Text("\(count) of \(ranked.count) \(ranked.count == 1 ? kind.noun : kind.nouns) · \(genre)")
                    .font(.footnote).foregroundStyle(theme.muted).padding(.horizontal, 16).padding(.bottom, 5)
            }
        }
        .padding(.vertical, 1)
        .listRowInsets(EdgeInsets())
        .listRowBackground(theme.background)
        .listRowSeparator(.hidden)
        .moveDisabled(true)
    }

    private func pill(_ name: String, isOn: Bool, label: String, action: @escaping () -> Void) -> some View {
        Button { withAnimation(.snappy) { action() } } label: {
            Text(name).font(.subheadline.weight(.semibold))
                .foregroundStyle(isOn ? .white : theme.text)
                .padding(.horizontal, 14).padding(.vertical, 7)
                .background(isOn ? theme.fill : theme.accent.opacity(0.1), in: .capsule)
                // Room to tap above and below what's drawn.
                .padding(.vertical, 5).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    @ViewBuilder private var rankings: some View {
        let shown = shown
        if isNarrowed && shown.isEmpty {
            Group {
                if query.isEmpty { Text("No \(genre ?? "") \(kind.nouns) in your ranking.") }
                else { Text("No \(genre.map { "\($0) " } ?? "")\(kind.nouns) in your ranking match “\(query)”.") }
            }
            .foregroundStyle(theme.muted).frame(maxWidth: .infinity)
            .listRowBackground(theme.background).listRowSeparator(.hidden)
        }
        ForEach(shown, id: \.element.id) { index, title in
            let isRough = store.isRough(title.id, in: kind)
            NavigationLink(value: TitleRef(title: title, kind: kind)) {
                RankedRow(index: index, total: ranked.count, title: title, theme: theme, isRough: isRough)
            }
            .navigationLinkIndicatorVisibility(.hidden)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(RankedRow.spoken(index, of: ranked.count, title, isRough: isRough))
            .listRowBackground(theme.surface)
            .swipeActions(edge: .leading) {
                Button("Re-rank", systemImage: "arrow.up.arrow.down") { ranker.start(title) }.tint(theme.accent)
                Button("Share", systemImage: "square.and.arrow.up") { ranker.share(title, in: kind) }.tint(theme.scoreMid)
            }
            .swipeActions(allowsFullSwipe: false) {
                Button("Remove", systemImage: "trash") { removing = title }.tint(.red)
            }
        }
        .onMove(perform: query.isEmpty ? { move(from: $0, to: $1) } : nil)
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
