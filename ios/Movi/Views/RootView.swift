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
    @State private var questions: PlaceQuestions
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
    /// Waits for a matchup, a card or something being written that's already open.
    @State private var arrived: Opened?
    @Environment(\.accessibilityVoiceOverEnabled) private var isReadAloud
    /// The notice last read out.
    @State private var announced = 0

    init(store: LibraryStore, link: Binding<WidgetLink?>, webLink: Binding<WebLink?> = .constant(nil)) {
        _ranker = State(initialValue: Ranker(store: store))
        _questions = State(initialValue: PlaceQuestions(store: store))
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
        // Load the catalog before the first search needs it.
        .task { await Catalog.warmUp() }
        // A page opened from a link shows these itself, over it.
        .modifier(RankerScreens(ranker: ranker, isOnTop: opened == nil))
        .onChange(of: webLink, initial: true) {
            guard let webLink else { return }
            self.webLink = nil
            Task { await open(webLink) }
        }
        .onChange(of: arrived != nil && !ranker.isShowingScreen) { _, isReady in
            guard isReady else { return }
            opened = arrived
            arrived = nil
        }
        .sheet(item: $opened) { OpenedView(opened: $0) }
        // Signed out without asking to be, as when the account was deleted on another device.
        .onChange(of: account.uid == nil ? account.notice : nil) { _, notice in
            if let notice { withAnimation { ranker.notice = notice } }
        }
        // Once the matchup has closed and its new place has shown.
        .task(id: ranker.ratingMoments) {
            guard ranker.ratingMoments > 0 else { return }
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled, ranker.matchup == nil, ranker.explaining == nil else { return }
            requestReview()
        }
        .onAppear { ranker.social = social }
        // Outside the sheets, so what they show has it too.
        .tint(Theme.of(ranker.kind).accent)
        .environment(ranker)
        .environment(questions)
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
        .task(id: [ranker.said, ranker.explaining == nil ? 0 : 1]) {
            guard let notice = ranker.notice else { return }
            if announced != ranker.said {
                announced = ranker.said
                announce(notice)
            }
            // It waits behind the question.
            if ranker.explaining != nil { return }
            // With VoiceOver, one with buttons stays until it's used or closed: there's no
            // finding them in a few seconds.
            if ranker.offersMore && isReadAloud { return }
            // Longer for longer words.
            let seconds = max(ranker.offersMore ? 6 : 4, Double(notice.count) / 14)
            guard (try? await Task.sleep(for: .seconds(seconds))) != nil else { return }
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
            arrived = .title(TitleRef(title: Title(id: .tmdb(id)), kind: isTV ? .tv : .movies, isWhole: false))
        case .person(let uid):
            arrived = .profile(uid)
        case .profile(let username):
            do {
                if let uid = try await social.uid(of: username) { arrived = .profile(uid) }
                else { withAnimation { ranker.notice = "There’s no @\(username) on Movirank." } }
            } catch {
                withAnimation { ranker.notice = "Couldn’t open @\(username). Check your connection and try again." }
            }
        }
    }
}

private extension Ranker {
    /// Whether the notice comes with something to do next.
    var offersMore: Bool { shareable != nil || reviewable != nil || note != nil || canChangeAnswer }
    var isShowingScreen: Bool { matchup != nil || sharing != nil || reviewing != nil || explaining != nil || logging != nil || writing > 0 }
}

/// The matchup, share card and review, wherever they were asked for. Only the screen on
/// top shows them: one underneath can't.
private struct RankerScreens: ViewModifier {
    @Bindable var ranker: Ranker
    let isOnTop: Bool

    func body(content: Content) -> some View {
        content
            .fullScreenCover(item: Binding { isOnTop ? ranker.matchup : nil } set: { ranker.matchup = $0 }, onDismiss: ranker.matchupClosed) { matchup in
                let title = matchup.session.newTitle
                let canWait = !ranker.isRanked(title.id, in: matchup.kind) && !ranker.isOnWatchlist(title.id, in: matchup.kind)
                MatchupView(session: matchup.session, kind: matchup.kind,
                            onQuick: { ranker.isQuick = $0 },
                            onWatchLater: canWait ? { ranker.watchLater(title, in: matchup.kind) } : nil) { session in
                    ranker.finish(session, in: matchup.kind)
                }
            }
            .sheet(item: Binding { isOnTop ? ranker.sharing : nil } set: { ranker.sharing = $0 }) { ShareCardView(item: $0) }
            .sheet(item: Binding { isOnTop ? ranker.reviewing : nil } set: { ranker.reviewing = $0 }) {
                ReviewEditor(title: $0.title, kind: $0.kind, mine: nil, lookUp: true)
            }
            .sheet(item: Binding { isOnTop ? ranker.logging : nil } set: { ranker.logging = $0 }) {
                NotedWatch(note: $0).presentationDetents([.medium, .large])
            }
            .alert("New movies go in your diary", isPresented: Binding { isOnTop && ranker.explaining != nil } set: { if !$0 { ranker.explaining = nil } },
                   presenting: ranker.explaining) { note in
                Button("OK") { ranker.answerDiary(.on, for: note) }
                Button("Don’t add them", role: .cancel) { ranker.answerDiary(.off, for: note) }
            } message: { _ in
                Text("A new movie you rank is added for that day. You can change the day, take it out, or turn this off in your diary. Anyone who can see your lists can see your diary.")
            }
    }
}

/// A profile or title from a link, with everything it can open from there.
private struct OpenedView: View {
    let opened: RootView.Opened
    @Environment(Ranker.self) private var ranker
    @Environment(\.dismiss) private var dismiss

    private var kind: MediaKind { if case .title(let ref) = opened { ref.kind } else { ranker.kind } }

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
        .modifier(RankerScreens(ranker: ranker, isOnTop: true))
        .tint(Theme.of(kind).accent)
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
                ToolbarItem(placement: .principal) {
                    // My Ranking has two more buttons, which leave little room on the narrowest phones.
                    ViewThatFits(in: .horizontal) {
                        Logo(kind: ranker.kind, size: 25)
                        Logo(kind: ranker.kind, size: 21)
                        Logo(kind: ranker.kind, size: 18)
                        Logo(kind: ranker.kind, size: 15)
                    }
                }
            }
            .toolbarBackground(theme.background, for: .navigationBar)
            .sheet(isPresented: $showAccount) { AccountView() }
    }
}

private struct NoticeBar: ViewModifier {
    @Environment(Ranker.self) private var ranker
    @Environment(Social.self) private var social
    @Environment(\.accessibilityVoiceOverEnabled) private var isReadAloud

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .bottom) {
            if let notice = ranker.notice {
                let hasActions = ranker.shareable != nil || (ranker.reviewable != nil && social.state == .ready) || (ranker.note != nil && social.keepsDiary) || ranker.canChangeAnswer
                // One line when it all fits; otherwise the words above and the buttons below,
                // so a long title never squeezes a button's label onto two lines.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 14) {
                        Text(notice).fixedSize()
                        if hasActions { actions }
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(notice).fixedSize(horizontal: false, vertical: true).padding(.top, hasActions ? 10 : 0)
                        if hasActions { actions }
                    }
                }
                .font(.subheadline.bold()).foregroundStyle(.white)
                // Larger than this, the buttons lose their words and cover the screen.
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .buttonStyle(.plain)
                .padding(.leading, 18).padding(.trailing, hasActions ? 10 : 18).padding(.vertical, hasActions ? 2 : 12)
                .background(Theme.of(ranker.kind).fill, in: .rect(cornerRadius: 22))
                .padding(.horizontal).padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
    }

    /// What can be done next with the title just ranked: in a row, or two when there isn't
    /// the width, with less said if need be, or one under another when the words are large.
    private var actions: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { first(); second }
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) { first() }
                HStack(spacing: 10) { second }
            }
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) { first(isShort: true) }
                HStack(spacing: 10) { second }
            }
            VStack(alignment: .leading, spacing: 0) { first(); second }
        }
    }

    /// Paired so that two rows keep their words on the smallest iPhone.
    @ViewBuilder private func first(isShort: Bool = false) -> some View {
        if let item = ranker.shareable {
            Button {
                withAnimation { ranker.notice = nil }
                ranker.sharing = item
            } label: { pill("Share", "square.and.arrow.up") }
        }
        if let note = ranker.note, social.keepsDiary {
            let label = note.entry == nil ? "Add to diary" : "Edit diary"
            Button { ranker.openDiary(note) } label: { pill(isShort ? nil : label, note.entry == nil ? "calendar.badge.plus" : "calendar") }
                .accessibilityLabel("\(label), \(note.title.title)")
        }
    }

    @ViewBuilder private var second: some View {
        if let target = ranker.reviewable, social.state == .ready {
            Button {
                withAnimation { ranker.notice = nil }
                ranker.reviewing = target
            } label: { pill("Review", "text.bubble") }
                .accessibilityLabel("Review \(target.title.title)")
        }
        if ranker.canChangeAnswer {
            Button { withAnimation { ranker.changeAnswer() } } label: { pill("Change answer", "arrow.uturn.backward") }
        }
        if isReadAloud {
            Button { withAnimation { ranker.notice = nil } } label: { pill(nil, "xmark") }.accessibilityLabel("Close")
        }
    }

    /// Darker than the bar rather than lighter, so its words stand out. Taller to the touch
    /// than it's drawn.
    private func pill(_ label: String?, _ image: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: image)
            if let label { Text(label).lineLimit(1) }
        }
        .padding(.horizontal, label == nil ? 10 : 12).padding(.vertical, 6)
        .background(.black.opacity(0.18), in: .capsule)
        .frame(minWidth: 44, minHeight: 44).contentShape(.rect)
    }
}

/// Shown when the saved lists can't be read or written, with the way past a file that
/// can't be read.
struct ProblemLabel: View {
    @Environment(LibraryStore.self) private var store
    @Environment(Account.self) private var account
    @State private var isAsking = false
    @State private var failed = false

    var body: some View {
        if let problem = store.loadError ?? store.saveError {
            VStack(alignment: .leading, spacing: 10) {
                Label(problem, systemImage: "exclamationmark.triangle")
                if store.loadError != nil {
                    Button("Start over") { isAsking = true }.buttonStyle(.bordered)
                    if failed {
                        Text("Couldn’t start over. Close Movirank, open it and try again.").font(.footnote).foregroundStyle(Theme.problem)
                    }
                }
            }
            .alert("Start over on this phone?", isPresented: $isAsking) {
                Button("Start over", role: .destructive) { failed = !store.startOver() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(account.uid == nil
                    ? "First try closing Movirank and opening it again, or signing in if you have an account. Starting over begins with empty lists. The file that couldn’t be read stays on this phone."
                    : "Your lists come back as they are in your account. The file that couldn’t be read stays on this phone.")
            }
            .announces(failed ? "Couldn’t start over. Close Movirank, open it and try again." : nil)
        }
    }
}

struct TitleRow: View {
    let title: Title
    let theme: Theme
    /// A label after what it is.
    var tag: String?
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(spacing: 12) {
            Poster(title: title, size: "w154").frame(width: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(title.title).font(.system(.body, design: .serif, weight: .semibold)).lineLimit(textSize.isAccessibilitySize ? nil : 2)
                let what = [title.year, title.genre].filter { !$0.isEmpty }.joined(separator: " · ")
                if let tag {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 6) { Text(what).lineLimit(1); label(tag) }
                        VStack(alignment: .leading, spacing: 3) { Text(what); label(tag) }
                    }
                    .font(.caption).foregroundStyle(theme.muted)
                } else {
                    Text(what).font(.caption).foregroundStyle(theme.muted)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func label(_ words: String) -> some View {
        Text(words).padding(.horizontal, 7).padding(.vertical, 1)
            .overlay { Capsule().strokeBorder(theme.muted, style: StrokeStyle(lineWidth: 1, dash: [3, 2])) }
    }
}

/// A title in someone's ranking: its place, what it is and its score.
struct RankedRow: View {
    let index: Int
    let total: Int
    let title: Title
    let theme: Theme
    /// Placed quickly, so its place is a guess.
    var isRough = false
    @Environment(\.dynamicTypeSize) private var textSize

    private var row: some View { TitleRow(title: title, theme: theme, tag: isRough ? "Rough spot" : nil) }

    var body: some View {
        // Large words need the whole width for the title.
        if textSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    place
                    Spacer()
                    points
                }
                row
            }
        } else {
            HStack(spacing: 12) {
                place.frame(minWidth: 28)
                row
                points
            }
        }
    }

    private var value: Double { score(index: index, total: total) }
    private var place: some View { Text("\(index + 1)").font(.headline.monospacedDigit()).foregroundStyle(theme.muted) }
    private var points: some View {
        Text(formatScore(value)).font(.headline.monospacedDigit()).foregroundStyle(theme.score(value))
    }

    static func spoken(_ index: Int, of total: Int, _ title: Title, isRough: Bool = false) -> String {
        "Number \(index + 1), \(title.title), score \(formatScore(score(index: index, total: total)))\(isRough ? ", rough spot" : "")"
    }
}
