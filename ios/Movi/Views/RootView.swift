import MoviCore
import StoreKit
import SwiftUI

/// For movies or for TV shows: titles to choose from, your ranking, and what you want
/// to watch. Then what the people you follow are ranking.
struct RootView: View {
    private enum Screen { case browse, ranking, watchlist, feed }

    @Environment(Account.self) private var account
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @Environment(\.requestReview) private var requestReview
    @State private var screen = Screen.browse
    @State private var ranker: Ranker
    /// A new one shows a list from its start, not a page left open over it.
    @State private var visits = 0
    @State private var movies = BrowseModel(kind: .movies)
    @State private var tv = BrowseModel(kind: .tv)

    private var model: BrowseModel { ranker.kind == .movies ? movies : tv }

    /// From a widget: the list to open.
    @Binding private var link: WidgetLink?
    /// From a movirank.com link: a profile or title to show.
    @Binding private var webLink: WebLink?
    @State private var opened: Opened?

    init(store: LibraryStore, link: Binding<WidgetLink?>, webLink: Binding<WebLink?> = .constant(nil)) {
        _ranker = State(initialValue: Ranker(store: store))
        _link = link
        _webLink = webLink
    }

    var body: some View {
        TabView(selection: $screen) {
            Tab(ranker.kind.rawValue, systemImage: ranker.kind == .movies ? "film" : "tv", value: Screen.browse) {
                BrowseView(model: model)
                    // Each kind keeps its own scroll position and open list.
                    .id(ranker.kind)
            }
            Tab("My Ranking", systemImage: "list.number", value: Screen.ranking) {
                RankingView { screen = .browse }.id(visits)
            }
            Tab("Watchlist", systemImage: "bookmark", value: Screen.watchlist) {
                WatchlistView(model: model) { screen = .browse }.id("\(ranker.kind) \(visits)")
            }
            Tab("Feed", systemImage: "person.2", value: Screen.feed) {
                FeedView(movies: movies, tv: tv)
            }
            .badge(social.badge)
        }
        .onChange(of: link, initial: true) {
            guard let link else { return }
            visits += 1
            ranker.kind = link.kind
            screen = link.list == .ranked ? .ranking : .watchlist
            self.link = nil
        }
        .onChange(of: store.library, initial: true) {
            // Lists that couldn't be read aren't empty.
            if store.loadError == nil { WidgetFeed.update(store.library) }
        }
        .tint(Theme.of(ranker.kind).accent)
        // Load the catalog before the first search needs it.
        .task { await Catalog.warmUp() }
        .fullScreenCover(item: $ranker.matchup) { matchup in
            let title = matchup.session.newTitle
            let canWait = !ranker.isRanked(title.id, in: matchup.kind) && !ranker.isOnWatchlist(title.id, in: matchup.kind)
            MatchupView(session: matchup.session, kind: matchup.kind,
                        onWatchLater: canWait ? { ranker.watchLater(title, in: matchup.kind) } : nil) { session in
                ranker.finish(session, in: matchup.kind)
            }
        }
        .sheet(item: $ranker.sharing) { ShareCardView(item: $0) }
        .sheet(item: $ranker.reviewing) { ReviewEditor(title: $0.title, kind: $0.kind, mine: nil, lookUp: true) }
        .onChange(of: webLink, initial: true) {
            guard let webLink else { return }
            self.webLink = nil
            Task { await open(webLink) }
        }
        .sheet(item: $opened) { OpenedView(opened: $0) }
        // Once the matchup has closed and its new place has shown.
        .task(id: ranker.ratingMoments) {
            guard ranker.ratingMoments > 0 else { return }
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled, ranker.matchup == nil else { return }
            requestReview()
        }
        .environment(ranker)
        .task(id: store.status) {
            switch store.status {
            case .waiting: await account.stopIfDeleted()
            case .synced: account.reconnected()
            default: break
            }
        }
        // Once a change of privacy is saved, what follows from it.
        .task(id: [store.status == .synced, store.library.isPrivate, social.state == .ready]) {
            if store.status == .synced, !store.isPending { await social.settlePrivacy(isPrivate: store.library.isPrivate) }
        }
        // Reviews show where I rank their titles now: once the lists are saved, the
        // ranks on my reviews follow them.
        .task(id: ReviewPlaces(saved: store.status == .synced && !store.isPending && social.state == .ready,
                               movies: store.ranked(.movies).map(\.id), tv: store.ranked(.tv).map(\.id))) {
            guard store.status == .synced, social.state == .ready, (try? await Task.sleep(for: .seconds(4))) != nil else { return }
            await social.keepReviewRanks(movies: store.ranked(.movies), tv: store.ranked(.tv))
        }
        .sensoryFeedback(.success, trigger: ranker.said)
        .task(id: ranker.said) {
            guard ranker.notice != nil, (try? await Task.sleep(for: .seconds(ranker.shareable == nil ? 4 : 6))) != nil else { return }
            withAnimation { ranker.notice = nil }
        }
    }
}

extension RootView {
    /// What the ranks on my reviews depend on.
    private struct ReviewPlaces: Hashable {
        let saved: Bool
        let movies, tv: [TitleID]
    }

    /// What a link opens, over whatever was showing.
    enum Opened: Identifiable {
        case profile(String)
        case title(TitleRef)

        var id: String {
            switch self {
            case .profile(let uid): "u \(uid)"
            case .title(let ref): "t \(ref.kind) \(ref.title.id)"
            }
        }
    }

    private func open(_ link: WebLink) async {
        switch link {
        case .title(let id, let isTV):
            opened = .title(TitleRef(title: Title(id: .tmdb(id)), kind: isTV ? .tv : .movies, isWhole: false))
        case .profile(let username):
            do {
                if let uid = try await social.uid(of: username) { opened = .profile(uid) }
                else { withAnimation { ranker.notice = "There's no @\(username) on Movirank." } }
            } catch {
                withAnimation { ranker.notice = "Couldn't open @\(username). Check your connection." }
            }
        }
    }
}

/// A profile or title from a link, with everything it can open from there.
private struct OpenedView: View {
    let opened: RootView.Opened
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                switch opened {
                case .profile(let uid): ProfileView(uid: uid)
                case .title(let ref): TitlePage(ref: ref)
                }
            }
            .titlePages()
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Done") { dismiss() } } }
        }
    }
}

extension View {
    /// What the tabs share: the logo, the account button and the movies or TV switch.
    func mainToolbar() -> some View { modifier(MainToolbar { KindSwitch() }) }

    /// The same with another switch, or none.
    func mainToolbar(@ViewBuilder switcher: @escaping () -> some View) -> some View { modifier(MainToolbar(switcher: switcher)) }

    /// Says what was just done, above the tab bar.
    func noticeBar() -> some View { modifier(NoticeBar()) }
}

private struct KindSwitch: View {
    @Environment(Ranker.self) private var ranker

    var body: some View {
        @Bindable var ranker = ranker
        Picker("List", selection: $ranker.kind) {
            ForEach(MediaKind.allCases) { Text($0.rawValue).tag($0) }
        }
        .pickerStyle(.segmented)
    }
}

private struct MainToolbar<Switcher: View>: ViewModifier {
    @ViewBuilder let switcher: () -> Switcher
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
        let theme = Theme.of(ranker.kind)
        content
            .safeAreaInset(edge: .top, spacing: 0) {
                VStack(spacing: 8) {
                    switcher()
                    UpdateBanner(theme: theme)
                }
                .padding(.horizontal).padding(.bottom, 8).background(theme.background)
            }
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Account", systemImage: accountIcon) { showAccount = true }
                }
                ToolbarItem(placement: .principal) { Logo(kind: ranker.kind, size: 25) }
            }
            .toolbarBackground(theme.background, for: .navigationBar)
            .sheet(isPresented: $showAccount) { AccountView() }
    }
}

private struct NoticeBar: ViewModifier {
    @Environment(Ranker.self) private var ranker
    @Environment(Social.self) private var social

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom) {
            if let notice = ranker.notice {
                let hasActions = ranker.shareable != nil || (social.state == .ready && (ranker.reviewable != nil || ranker.loggable != nil))
                // One line when it all fits; otherwise the words above and the buttons below,
                // so a long title never squeezes a button's label onto two lines.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 14) {
                        Text(notice).fixedSize()
                        if hasActions { actions }
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        Text(notice)
                        if hasActions { actions }
                    }
                }
                .font(.subheadline.bold()).foregroundStyle(.white)
                .padding(.leading, 18).padding(.trailing, hasActions ? 10 : 18).padding(.vertical, hasActions ? 8 : 12)
                .background(Theme.of(ranker.kind).accent, in: .rect(cornerRadius: 22))
                .padding(.horizontal).padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
    }

    /// What can be done next with the title just ranked.
    private var actions: some View {
        HStack(spacing: 10) {
            if let item = ranker.shareable {
                Button("Share", systemImage: "square.and.arrow.up") {
                    withAnimation { ranker.notice = nil }
                    ranker.sharing = item
                }
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(.white.opacity(0.22), in: .capsule)
            }
            if let target = ranker.reviewable, social.state == .ready {
                Button("Review", systemImage: "text.bubble") {
                    withAnimation { ranker.notice = nil }
                    ranker.reviewing = target
                }
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(.white.opacity(0.22), in: .capsule)
                .accessibilityLabel("Review \(target.title.title)")
            }
            if let target = ranker.loggable, social.state == .ready {
                Button("Watched today", systemImage: "calendar.badge.plus") {
                    let seen = seenBefore(social.diary ?? [], title: target.title.id, isTV: target.kind == .tv, wasRanked: false)
                    withAnimation { ranker.notice = nil }
                    Task {
                        let said = await social.logWatch(target.title, isTV: target.kind == .tv, day: dayOf(.now), rewatch: seen)
                        withAnimation { ranker.notice = said ?? "Added to your diary" }
                    }
                }
                .labelStyle(.iconOnly)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(.white.opacity(0.22), in: .capsule)
                .accessibilityLabel("Log \(target.title.title) as watched today")
            }
        }
        .fixedSize()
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
