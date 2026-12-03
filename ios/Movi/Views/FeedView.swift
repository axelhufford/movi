import MoviCore
import SwiftUI

/// What the people you follow are ranking, and who they are.
struct FeedView: View {
    let movies: BrowseModel
    let tv: BrowseModel
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var page = Page.feed
    @State private var isPicking = false

    private enum Page: String, CaseIterable { case feed = "Feed", following = "Following", followers = "Followers", find = "Find" }

    private var theme: Theme { .of(ranker.kind) }

    var body: some View {
        NavigationStack {
            Group {
                switch social.state {
                case .signedOut:
                    message("See what friends are ranking", "person.2", "Sign in with the account button above to see the people you follow.")
                case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                case .needsUsername:
                    message("Pick a username", "at", "It's how friends find and follow you.", "Pick a username") { isPicking = true }
                case .failed:
                    message("Couldn't load your feed", "wifi.slash", "Check your connection and try again.", "Try Again") { social.retry() }
                case .ready:
                    switch page {
                    case .feed: FeedList(theme: theme) { page = .find }
                    case .following: FollowingList(theme: theme) { page = .find }
                    case .followers: FollowersList(theme: theme) { page = .find }
                    case .find: FindPeople(theme: theme)
                    }
                }
            }
            .navigationTitle("Feed")
            .mainToolbar {
                if social.state == .ready {
                    Picker("Show", selection: $page) { ForEach(Page.allCases, id: \.self) { Text($0.rawValue) } }
                        .pickerStyle(.segmented)
                }
            }
            .navigationDestination(for: Person.ID.self) { ProfileView(uid: $0) }
            .navigationDestination(for: FollowList.self) { FollowListView(list: $0) }
            .titlePages()
            .noticeBar()
        }
        .sheet(isPresented: $isPicking) { UsernameView(current: nil) }
        .environment(\.titleDetails, TitleDetails { id, kind in await (kind == .movies ? movies : tv).details(id) })
    }

    private func message(_ title: String, _ image: String, _ text: String, _ action: String? = nil, _ run: @escaping () -> Void = {}) -> some View {
        ContentUnavailableView {
            Label(title, systemImage: image)
        } description: {
            Text(text)
        } actions: {
            if let action { Button(action, action: run).buttonStyle(.borderedProminent) }
        }
    }
}

/// Finds a whole title from its id: posts keep only its name and poster, and a list
/// shouldn't be given half a title.
struct TitleDetails {
    var find: (TitleID, MediaKind) async -> Title? = { _, _ in nil }
}

extension EnvironmentValues {
    @Entry var titleDetails = TitleDetails()
}

struct Avatar: View {
    let name: String
    let photo: URL?
    var size: CGFloat = 40

    var body: some View {
        Picture(url: photo) {
            Circle().fill(.quaternary).overlay { Text(name.prefix(1)).font(.system(size: size * 0.42, weight: .semibold)) }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

// MARK: Feed

private struct FeedList: View {
    let theme: Theme
    let find: () -> Void
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @State private var opened: TitleRef?

    var body: some View {
        List {
            if social.feedFailed {
                Label("Couldn't refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background)
            }
            NewConnections(theme: theme)
            SuggestedForYou(theme: theme, seeAll: find)
            if social.posts?.isEmpty == true && !social.feedSuggestions.isEmpty {
                Text(social.following.isEmpty ? "Follow people to see what they're ranking." : "Nothing yet from the people you follow.")
                    .foregroundStyle(theme.muted).listRowBackground(theme.background).listRowSeparator(.hidden)
            }
            ForEach(social.posts ?? []) { post in
                PostRow(post: post, theme: theme) { opened = $0 }.listRowBackground(theme.surface)
            }
        }
        .navigationDestination(item: $opened) { TitlePage(ref: $0) }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // Posts first: suggestions take a few dozen queries and would slow them down.
        .refreshable {
            await social.loadFeed(force: true)
            await social.loadSuggestions(store.library, force: true)
        }
        .overlay {
            if social.posts == nil && !social.feedFailed {
                ProgressView()
            } else if social.posts?.isEmpty == true && social.feedSuggestions.isEmpty {
                ContentUnavailableView {
                    Label("Nothing here yet", systemImage: "person.2")
                } description: {
                    Text(social.following.isEmpty ? "Follow people to see what they're ranking." : "Nothing yet from the people you follow.")
                } actions: {
                    if social.following.isEmpty { Button("Find people", action: find).buttonStyle(.borderedProminent) }
                }
            }
        }
        .task(id: social.following) {
            await social.loadFeed()
            await social.loadSuggestions(store.library)
        }
        .task(id: social.connections) { await social.load(Array(social.connections.requests.keys) + social.newFollowers) }
        // Seen once this has been open a moment.
        .task {
            guard (try? await Task.sleep(for: .seconds(1))) != nil else { return }
            social.markSeen()
        }
    }
}

private struct PostRow: View {
    let post: Post
    let theme: Theme
    let open: (TitleRef) -> Void
    @Environment(Social.self) private var social

    var body: some View {
        let person = social.people[post.uid], name = person?.displayName ?? post.displayName
        HStack(spacing: 12) {
            NavigationLink(value: post.uid) {
                HStack(spacing: 12) {
                    Avatar(name: name, photo: person?.photo ?? post.photo, size: 38)
                    VStack(alignment: .leading, spacing: 2) {
                        text(name).font(.subheadline)
                        Text(timeAgo(post.date)).font(.caption).foregroundStyle(theme.muted)
                    }
                    Spacer(minLength: 0)
                }
            }
            .navigationLinkIndicatorVisibility(.hidden)
            .accessibilityHint("Shows \(name)'s rankings")
            if case .ranked(let title, _) = post.event {
                // A button rather than a second link: a link in a list row takes over the whole row.
                Button { open(TitleRef(title: title, kind: post.isTV ? .tv : .movies, isWhole: false)) } label: { Poster(title: title, size: "w154").frame(width: 34) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(title.title)
                if post.uid != social.uid { TitleMenu(title: title, kind: post.isTV ? .tv : .movies, isWhole: false, theme: theme) }
            }
        }
    }

    private func text(_ name: String) -> Text {
        let who = Text(name).bold()
        return switch post.event {
        case .joined: Text("\(who) joined Movirank!")
        case .milestone(let count): Text("🎉 \(who) ranked their \(ordinal(count)) \(post.isTV ? "TV show" : "movie")!")
        case .topTen: Text("\(who)’s top 10 \(post.isTV ? "TV shows" : "movies") changed")
        case .ranked(let title, let rank): Text("\(who) ranked \(Text(title.title).bold()) at #\(rank)\(post.isTV ? " (TV)" : "")")
        }
    }
}

/// Where a title stands with you, and what you can do about it.
struct TitleMenu: View {
    let title: Title
    let kind: MediaKind
    /// False when only its name and poster are known.
    var isWhole = true
    let theme: Theme
    @Environment(Ranker.self) private var ranker
    @Environment(\.titleDetails) private var details
    @State private var isBusy = false

    var body: some View {
        let isRanked = ranker.isRanked(title.id, in: kind), isWaiting = ranker.isOnWatchlist(title.id, in: kind)
        if isRanked {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.muted).accessibilityLabel("You've ranked this").frame(width: 32)
        } else {
            Menu {
                Button("Rank it", systemImage: "list.number") { act { ranker.start($0, in: kind) } }
                Button(isWaiting ? "Remove from Watchlist" : "Add to Watchlist", systemImage: isWaiting ? "bookmark.slash" : "bookmark") {
                    if isWaiting { ranker.toggleWatchlist(title, in: kind) } else { act { ranker.toggleWatchlist($0, in: kind) } }
                }
            } label: {
                Image(systemName: isWaiting ? "bookmark.fill" : "plus.circle").font(.title3).foregroundStyle(theme.accentText)
                    .frame(width: 32, height: 44).contentShape(.rect)
            }
            .disabled(isBusy)
            .accessibilityLabel("\(title.title): rank it or add it to your watchlist")
        }
    }

    private func act(_ run: @escaping (Title) -> Void) {
        if isWhole { return run(title) }
        isBusy = true
        Task {
            if let whole = await details.find(title.id, kind) { run(whole) } else { ranker.notice = "Couldn't load \(title.title). Check your connection." }
            isBusy = false
        }
    }
}

// MARK: Following

/// Everyone who follows you, newest first: follow them back, or remove them.
private struct FollowersList: View {
    let theme: Theme
    let find: () -> Void
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var busy: Set<String> = []
    @State private var removing: Person?
    @State private var isLoaded = false

    var body: some View {
        let uids = social.followers
        let people = uids.compactMap { social.people[$0] }
        List(people) { person in
            PersonRow(person: person, theme: theme) { FollowButton(person: person, theme: theme) }
                .disabled(busy.contains(person.uid))
                .swipeActions { Button("Remove", role: .destructive) { removing = person } }
                .contextMenu { Button("Remove Follower", systemImage: "person.badge.minus", role: .destructive) { removing = person } }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // An alert, which names them: a dialog would point at the list rather than the row.
        .alert(removing.map { "Remove \($0.displayName) from your followers?" } ?? "", isPresented: Binding { removing != nil } set: { if !$0 { removing = nil } },
               presenting: removing) { person in
            Button("Remove", role: .destructive) { remove(person) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("They won't be told. They can follow you again.")
        }
        .overlay {
            if uids.isEmpty {
                ContentUnavailableView {
                    Label("No followers yet", systemImage: "person.2")
                } description: {
                    Text("Invite friends to follow you.")
                } actions: {
                    Button("Find people", action: find).buttonStyle(.borderedProminent)
                }
            } else if people.isEmpty {
                if isLoaded { ContentUnavailableView("Couldn't load", systemImage: "wifi.slash", description: Text("Check your connection and try again.")) }
                else { ProgressView() }
            }
        }
        .task(id: uids) {
            await social.load(uids)
            isLoaded = true
        }
        // Looking here counts as seeing everyone, so the Feed stops calling them new.
        .onAppear { social.seeAllFollowers() }
    }

    private func remove(_ person: Person) {
        busy.insert(person.uid)
        Task {
            let said = await social.removeFollower(person)
            withAnimation { ranker.notice = said }
            busy.remove(person.uid)
        }
    }
}

private struct FollowingList: View {
    let theme: Theme
    let find: () -> Void
    @Environment(Social.self) var social
    @Environment(LibraryStore.self) private var store
    @State private var awards: Awards?
    @State var trophy: Awards.Trophy?
    @State private var opened: Opened?

    private struct Opened: Hashable { let uid: String }
    private struct Entrants: Equatable { let rankings: [String: Rankings]?, mine: Rankings }

    var body: some View {
        let library = store.library
        let scores = (social.rankings ?? [:]).compactMapValues { Social.match(library, $0) }
        let people = social.following.compactMap { social.people[$0] }
            .sorted { (scores[$0.uid] ?? -1, $1.displayName, $1.uid) > (scores[$1.uid] ?? -1, $0.displayName, $0.uid) }
        List {
            if let awards, !awards.trophies.isEmpty, !people.isEmpty { shelf(awards.trophies) }
            ForEach(people) { person in
                PersonRow(person: person, theme: theme, badge: awards?.badges[person.uid]) {
                    if let score = scores[person.uid] { MatchBadge(score: score, theme: theme, name: person.displayName) }
                }
            }
        }
        .task(id: Entrants(rankings: social.rankings, mine: Rankings(library))) {
            guard let uid = social.uid, let others = social.rankings else { return }
            let found = await Awards.among(others, me: uid, Rankings(library))
            if !Task.isCancelled { awards = found }
        }
        .alert(trophy.map { "\($0.emoji) \($0.name)" } ?? "", isPresented: Binding { trophy != nil } set: { if !$0 { trophy = nil } }, presenting: trophy) { trophy in
            ForEach(trophy.winners, id: \.self) { uid in
                if let person = social.people[uid] { Button("See \(person.displayName)") { opened = Opened(uid: uid) } }
            }
            Button("Close", role: .cancel) {}
        } message: { trophy in
            Text("\(trophy.about). \(trophy.detail).")
        }
        .navigationDestination(item: $opened) { ProfileView(uid: $0.uid) }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await social.loadFollowing(force: true) }
        .overlay {
            if social.following.isEmpty {
                ContentUnavailableView {
                    Label("Not following anyone yet", systemImage: "person.2")
                } actions: {
                    Button("Find people", action: find).buttonStyle(.borderedProminent)
                }
            } else if people.isEmpty {
                ProgressView()
            }
        }
        .task(id: social.following) { await social.loadFollowing() }
    }
}

private extension FollowingList {
    @ViewBuilder func shelf(_ trophies: [Awards.Trophy]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("🏆 Awards among people you follow").font(.system(.headline, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader).padding(.horizontal)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(alignment: .top, spacing: 10) {
                    ForEach(trophies) { trophy in
                        let winners = trophy.winners.compactMap { social.people[$0] }
                        Button { self.trophy = trophy } label: {
                            VStack(spacing: 6) {
                                Text(trophy.emoji).font(.largeTitle)
                                Text(trophy.name).font(.caption.bold())
                                HStack(spacing: -6) { ForEach(winners) { Avatar(name: $0.displayName, photo: $0.photo, size: 24) } }
                                Text(winners.map { winners.count > 1 ? $0.displayName.split(separator: " ").first.map(String.init) ?? "" : $0.displayName }.joined(separator: " & "))
                                    .font(.caption)
                                Text(trophy.detail).font(.caption2).foregroundStyle(theme.muted)
                            }
                            .lineLimit(2, reservesSpace: false).multilineTextAlignment(.center)
                            .padding(10)
                            .frame(width: 124)
                            .frame(maxHeight: .infinity, alignment: .top)
                            .background(theme.surface, in: .rect(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(trophy.name), \(winners.map(\.displayName).joined(separator: " and ")), \(trophy.detail)")
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal)
            }
        }
        .padding(.vertical, 8)
        .listRowInsets(EdgeInsets())
        .listRowBackground(theme.background).listRowSeparator(.hidden)
    }
}

/// How alike someone's rankings are to yours. Tap it to see what that means.
struct MatchBadge: View {
    let score: Int
    let theme: Theme
    /// Whose it is, for the explanation.
    var name: String? = nil
    @State private var isShown = false

    var body: some View {
        Button { isShown = true } label: {
            Text("\(score)%").font(.subheadline.bold().monospacedDigit())
                .foregroundStyle(score >= 70 ? theme.scoreHigh : score >= 40 ? theme.scoreMid : theme.muted)
                .padding(.vertical, 4).contentShape(.rect)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("\(score) percent match with your rankings")
        .accessibilityHint("Shows what it means.")
        // Below the %, which sits at the edge of the row: beside it there's too little room.
        .popover(isPresented: $isShown, arrowEdge: .top) {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(score)% match").font(.system(.headline, design: .serif, weight: .bold))
                Text(Self.explanation(name)).font(.subheadline)
                Text("100% would be the same titles in the same order.").font(.caption).foregroundStyle(.secondary)
            }
            .frame(width: 270, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            .padding()
            .presentationCompactAdaptation(.popover)
        }
    }

    /// Matches `computeCompatibility`: mostly how alike the shared titles are placed,
    /// partly how many titles are shared.
    static func explanation(_ name: String?) -> String {
        "How alike \(name.map { "your rankings and \($0)'s" } ?? "your rankings") are. It looks at the movies and shows you've both ranked: mostly whether you put them in similar places, and partly how many you have in common."
    }
}
