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

    private enum Page: String, CaseIterable { case feed = "Feed", following = "Following", find = "Find" }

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
                    case .find: FindPeople(theme: theme)
                    }
                }
            }
            .navigationTitle("Feed")
            .accountToolbar()
            .toolbar {
                if social.state == .ready {
                    ToolbarItem(placement: .principal) {
                        Picker("Show", selection: $page) { ForEach(Page.allCases, id: \.self) { Text($0.rawValue) } }
                            .pickerStyle(.segmented).fixedSize()
                    }
                }
            }
            .navigationDestination(for: Person.ID.self) { ProfileView(uid: $0) }
            .navigationDestination(for: FollowList.self) { FollowListView(list: $0) }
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
        AsyncImage(url: photo) { $0.resizable().scaledToFill() } placeholder: {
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

    var body: some View {
        List {
            if social.feedFailed {
                Label("Couldn't refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background)
            }
            NewConnections(theme: theme)
            ForEach(social.posts ?? []) { PostRow(post: $0, theme: theme).listRowBackground(theme.surface) }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await social.loadFeed(force: true) }
        .overlay {
            if social.posts == nil && !social.feedFailed {
                ProgressView()
            } else if social.posts?.isEmpty == true {
                ContentUnavailableView {
                    Label("Nothing here yet", systemImage: "person.2")
                } description: {
                    Text(social.following.isEmpty ? "Follow people to see what they're ranking." : "Nothing yet from the people you follow.")
                } actions: {
                    if social.following.isEmpty { Button("Find people", action: find).buttonStyle(.borderedProminent) }
                }
            }
        }
        .task(id: social.following) { await social.loadFeed() }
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
                Poster(title: title, size: "w154").frame(width: 34)
                if post.uid != social.uid { TitleMenu(title: title, kind: post.isTV ? .tv : .movies, isWhole: false, theme: theme) }
            }
        }
    }

    private func text(_ name: String) -> Text {
        let who = Text(name).bold()
        return switch post.event {
        case .joined: Text("\(who) joined Movi!")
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

private struct FollowingList: View {
    let theme: Theme
    let find: () -> Void
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store

    var body: some View {
        let library = store.library
        let scores = (social.rankings ?? [:]).compactMapValues { Social.match(library, $0) }
        let people = social.following.compactMap { social.people[$0] }
            .sorted { (scores[$0.uid] ?? -1, $1.displayName, $1.uid) > (scores[$1.uid] ?? -1, $0.displayName, $0.uid) }
        List(people) { person in
            PersonRow(person: person, theme: theme) {
                if let score = scores[person.uid] { MatchBadge(score: score, theme: theme) }
            }
        }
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

struct MatchBadge: View {
    let score: Int
    let theme: Theme

    var body: some View {
        Text("\(score)%").font(.subheadline.bold().monospacedDigit())
            .foregroundStyle(score >= 70 ? theme.scoreHigh : score >= 40 ? theme.scoreMid : theme.muted)
            .accessibilityLabel("\(score) percent match with your rankings")
    }
}
