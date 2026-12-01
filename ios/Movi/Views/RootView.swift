import MoviCore
import SwiftUI

/// Two tabs, for movies or for TV shows: titles to choose from, and your ranking.
struct RootView: View {
    private enum Screen { case browse, ranking }

    @State private var screen = Screen.browse
    @State private var ranker: Ranker
    @State private var movies = BrowseModel(kind: .movies)
    @State private var tv = BrowseModel(kind: .tv)

    init(store: LibraryStore) { _ranker = State(initialValue: Ranker(store: store)) }

    var body: some View {
        TabView(selection: $screen) {
            Tab(ranker.kind.rawValue, systemImage: ranker.kind == .movies ? "film" : "tv", value: Screen.browse) {
                BrowseView(model: ranker.kind == .movies ? movies : tv)
                    // Each kind keeps its own scroll position and open list.
                    .id(ranker.kind)
            }
            Tab("My Ranking", systemImage: "list.number", value: Screen.ranking) {
                RankingView { screen = .browse }
            }
        }
        .environment(ranker)
        .tint(Theme.of(ranker.kind).accent)
        // Load the catalog before the first search needs it.
        .task { await Catalog.warmUp() }
        .fullScreenCover(item: $ranker.matchup) { matchup in
            MatchupView(session: matchup.session, theme: .of(matchup.kind)) { title, index in
                ranker.finish(title, at: index, in: matchup.kind)
            }
        }
        .sensoryFeedback(.success, trigger: ranker.notice) { $1 != nil }
        .task(id: ranker.notice) {
            guard ranker.notice != nil, (try? await Task.sleep(for: .seconds(4))) != nil else { return }
            withAnimation { ranker.notice = nil }
        }
    }
}

extension View {
    /// What both tabs share: the account button and the movies or TV switch.
    func mainToolbar() -> some View { modifier(MainToolbar()) }

    /// Says what was just ranked, above the tab bar.
    func rankedNotice() -> some View { modifier(RankedNotice()) }
}

private struct MainToolbar: ViewModifier {
    @Environment(Ranker.self) private var ranker
    @Environment(LibraryStore.self) private var store
    @State private var showAccount = false

    private var accountIcon: String {
        switch store.status {
        case .signedOut: "person.crop.circle"
        case .waiting: "exclamationmark.icloud"
        default: "person.crop.circle.badge.checkmark"
        }
    }

    func body(content: Content) -> some View {
        @Bindable var ranker = ranker
        let theme = Theme.of(ranker.kind)
        content
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Account", systemImage: accountIcon) { showAccount = true }
                }
                ToolbarItem(placement: .principal) {
                    Picker("List", selection: $ranker.kind) {
                        ForEach(MediaKind.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .fixedSize()
                }
            }
            .sheet(isPresented: $showAccount) { AccountView() }
    }
}

private struct RankedNotice: ViewModifier {
    @Environment(Ranker.self) private var ranker

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom) {
            if let notice = ranker.notice {
                Text(notice)
                    .font(.subheadline.bold()).foregroundStyle(.white)
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(Theme.of(ranker.kind).accent, in: .capsule)
                    .padding(.bottom, 8)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
    }
}

/// Shown when the saved lists can't be read or written.
struct ProblemLabel: View {
    @Environment(LibraryStore.self) private var store

    var body: some View {
        if let problem = store.loadError ?? store.saveError { Label(problem, systemImage: "exclamationmark.triangle") }
    }
}

struct TitleRow: View {
    let title: Title
    let theme: Theme

    var body: some View {
        HStack(spacing: 12) {
            Poster(title: title, size: "w154").frame(width: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(title.title).font(.system(.body, design: .serif, weight: .semibold)).lineLimit(2)
                Text([title.year, title.genre].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(theme.muted)
            }
            Spacer(minLength: 0)
        }
    }
}
