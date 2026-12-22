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
    /// The Activity screen, opened from the heart at the top.
    private struct ActivityPage: Hashable {}

    private var theme: Theme { .of(ranker.kind) }

    var body: some View {
        NavigationStack {
            Group {
                switch social.state {
                case .signedOut:
                    message("See what friends are ranking", "person.2", "Sign in with the account button above to see the people you follow.")
                case .loading: ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                case .needsUsername:
                    message("Pick a username", "at", "It’s how friends find and follow you.", "Pick a username") { isPicking = true }
                case .failed:
                    message("Couldn’t load your feed", "wifi.slash", "Check your connection and try again.", "Try again") { social.retry() }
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
            .toolbar {
                if social.state == .ready {
                    ToolbarItem(placement: .topBarTrailing) {
                        NavigationLink(value: ActivityPage()) {
                            Image(systemName: social.activityBadge > 0 ? "heart.fill" : "heart")
                                .overlay(alignment: .topTrailing) {
                                    if social.activityBadge > 0 {
                                        Text("\(min(social.activityBadge, 99))").font(.caption2.bold().monospacedDigit()).foregroundStyle(.white)
                                            .padding(.horizontal, 4).frame(minWidth: 16, minHeight: 16).background(theme.fill, in: .capsule)
                                            .offset(x: 10, y: -8)
                                    }
                                }
                        }
                        .accessibilityLabel(social.activityBadge > 0 ? "Activity, \(social.activityBadge) new" : "Activity")
                    }
                }
            }
            .navigationDestination(for: ActivityPage.self) { _ in ActivityView() }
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
            if let action { Button(action: run) { Text(action).foregroundStyle(.white) }.prominent(theme) }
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

/// Asks once, at the top of the feed, whether to send notifications. Account has
/// them too, for later.
private struct PushOffer: View {
    let theme: Theme
    @Environment(Push.self) private var push
    @AppStorage("push-offer-dismissed") private var isDismissed = false

    var body: some View {
        if push.permission == .notDetermined && !isDismissed {
            VStack(alignment: .leading, spacing: 10) {
                Label("Get notified", systemImage: "bell.badge").font(.headline)
                Text("When someone follows you or likes your posts, and when the people you follow review something you’ve ranked.")
                    .font(.subheadline).foregroundStyle(theme.muted)
                HStack {
                    Button { Task { await push.ask() } } label: { Text("Turn on").foregroundStyle(.white) }.prominent(theme)
                    Button("Not now") { withAnimation { isDismissed = true } }.buttonStyle(.bordered)
                }
                .padding(.top, 2)
            }
            .padding(.vertical, 6)
            .listRowBackground(theme.surface)
        }
    }
}

private struct FeedList: View {
    let theme: Theme
    let find: () -> Void
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @State private var opened: TitleRef?
    @State private var likersOf: Post?

    /// No posts, and nobody to suggest above them.
    private var isBare: Bool { social.posts?.isEmpty == true && social.feedSuggestions.isEmpty }
    private var explanation: String { social.following.isEmpty ? "Follow people to see what they’re ranking." : "Nothing yet from the people you follow." }

    var body: some View {
        List {
            if social.feedFailed {
                Label("Couldn’t refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background)
            }
            PushOffer(theme: theme)
            NewConnections(theme: theme)
            SuggestedForYou(theme: theme, seeAll: find)
            // With only your own posts to show, too.
            if let posts = social.posts, !isBare, !posts.contains(where: { $0.uid != social.uid }) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(explanation).foregroundStyle(theme.muted)
                    if social.following.isEmpty { Button("Find people", action: find).buttonStyle(.bordered) }
                }
                .listRowBackground(theme.background).listRowSeparator(.hidden)
            }
            ForEach(social.posts ?? []) { post in
                PostRow(post: post, theme: theme, open: { opened = $0 }, showLikers: { likersOf = post }).listRowBackground(theme.surface)
            }
        }
        .navigationDestination(item: $opened) { TitlePage(ref: $0) }
        .navigationDestination(item: $likersOf) { LikersView(post: $0, theme: theme) }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // Posts first: suggestions take a few dozen queries and would slow them down.
        .refreshable {
            await social.loadFeed(force: true)
            await social.reloadLikes()
            await social.loadActivity()
            await social.loadSuggestions(store.library, force: true)
        }
        .overlay {
            if social.posts == nil && !social.feedFailed {
                ProgressView()
            } else if isBare {
                ContentUnavailableView {
                    Label("Nothing here yet", systemImage: "person.2")
                } description: {
                    Text(explanation)
                } actions: {
                    if social.following.isEmpty { Button(action: find) { Text("Find people").foregroundStyle(.white) }.prominent(theme) }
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
    let showLikers: () -> Void
    @Environment(Social.self) private var social
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let person = social.people[post.uid], name = person?.displayName ?? post.displayName
        VStack(alignment: .leading, spacing: 8) {
            heading(person, name)
            if case .review(_, let review) = post.event {
                ReviewWords(review: review, isMine: post.uid == social.uid, theme: theme).padding(.leading, 50)
            }
        }
    }

    private func heading(_ person: Person?, _ name: String) -> some View {
        // The buttons go underneath when the words are large.
        let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            NavigationLink(value: post.uid) {
                HStack(spacing: 12) {
                    Avatar(name: name, photo: person?.photo ?? post.photo, size: 38)
                    VStack(alignment: .leading, spacing: 2) {
                        // Wraps rather than cut short when a review's words sit below.
                        text(name).font(.subheadline).fixedSize(horizontal: false, vertical: true)
                        Text(timeAgo(post.date)).font(.caption).foregroundStyle(theme.muted)
                    }
                    Spacer(minLength: 0)
                }
            }
            .navigationLinkIndicatorVisibility(.hidden)
            .accessibilityHint("Shows \(name)’s rankings")
            HStack(spacing: 12) {
                LikeControl(post: post, theme: theme, showLikers: showLikers)
                if let title = post.aboutTitle {
                    // A button rather than a second link: a link in a list row takes over the whole row.
                    Button { open(TitleRef(title: title, kind: post.isTV ? .tv : .movies, isWhole: false)) } label: {
                        Poster(title: title, size: "w154").frame(width: 34).tapArea(5, 0)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(title.title)
                    if post.uid != social.uid { TitleMenu(title: title, kind: post.isTV ? .tv : .movies, isWhole: false, theme: theme) }
                }
            }
        }
    }

    private func text(_ name: String) -> Text {
        let who = Text(name).bold()
        return switch post.event {
        case .joined: Text("\(who) joined Movirank")
        case .milestone(let count): Text("🎉 \(who) ranked their \(ordinal(count)) \(post.isTV ? "TV show" : "movie")")
        case .topTen: Text("\(who)’s top 10 \(post.isTV ? "TV shows" : "movies") changed")
        case .ranked(let title, let rank): Text("\(who) ranked \(Text(title.title).bold()) at #\(rank)\(post.isTV ? " (TV)" : "")")
        case .review(let title, let review):
            Text("\(who) reviewed \(Text(title.title).bold())\(post.isTV ? " (TV)" : "")\(review.rank.map { " · ranks it #\($0)" } ?? "")")
        }
    }
}

/// A heart to like the post, and how many have: tapping the number lists them. On
/// your own posts only the number, since nobody likes their own.
private struct LikeControl: View {
    let post: Post
    let theme: Theme
    let showLikers: () -> Void
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker

    var body: some View {
        let likers = social.likers(of: post.id), isMine = post.uid == social.uid, isLiked = social.isLiked(post.id)
        // Drawn close together, but each is easy to tap: the heart reaches up, the number down.
        VStack(spacing: 0) {
            if !isMine {
                Button {
                    Task { if let said = await social.toggleLike(post) { withAnimation { ranker.notice = said } } }
                } label: {
                    Image(systemName: isLiked ? "heart.fill" : "heart").font(.title3)
                        .foregroundStyle(isLiked ? theme.accent : theme.muted)
                        .frame(width: 34, height: 30).contentShape(LikeReach(up: likers.isEmpty ? 7 : 14, down: likers.isEmpty ? 7 : 0))
                }
                .buttonStyle(.plain)
                .sensoryFeedback(.selection, trigger: isLiked)
                .accessibilityLabel(isLiked ? "Unlike" : "Like")
            }
            if !likers.isEmpty {
                Button(action: showLikers) {
                    VStack(spacing: 0) {
                        if isMine { Image(systemName: "heart.fill").font(.caption).foregroundStyle(theme.muted).frame(height: 20) }
                        Text("\(likers.count)").font(.caption.monospacedDigit()).foregroundStyle(theme.muted)
                            .frame(minWidth: 34, minHeight: 22)
                    }
                    .contentShape(LikeReach(up: isMine ? 2 : 0, down: isMine ? 2 : 16))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(likers.count) \(likers.count == 1 ? "like" : "likes")")
                .accessibilityHint("Shows who liked it.")
            }
        }
        .task(id: post.id) { await social.loadLikes(post.id) }
    }
}

/// The room to tap a heart or its number, which sit one above the other.
private nonisolated struct LikeReach: Shape {
    let up, down: CGFloat
    func path(in rect: CGRect) -> Path {
        Path(CGRect(x: rect.minX - 5, y: rect.minY - up, width: rect.width + 10, height: rect.height + up + down))
    }
}

/// Everyone who liked a post, newest first.
private struct LikersView: View {
    let post: Post
    let theme: Theme
    @Environment(Social.self) private var social
    @State private var isLoaded = false

    var body: some View {
        let uids = social.likers(of: post.id), people = uids.compactMap { social.people[$0] }
        List(people) { person in
            PersonRow(person: person, theme: theme) { if person.uid != social.uid { FollowButton(person: person, theme: theme) } }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(theme.background)
        .navigationTitle("Liked by")
        .overlay {
            if uids.isEmpty { ContentUnavailableView("No likes yet", systemImage: "heart") }
            else if people.isEmpty {
                if isLoaded { LoadFailed { await social.load(uids) } } else { ProgressView() }
            }
        }
        .noticeBar()
        .task(id: uids) {
            await social.load(uids)
            if !Task.isCancelled { isLoaded = true }
        }
    }
}

/// Likes on your posts and people who started following you, newest first. What
/// came since you last looked is tinted.
private struct ActivityView: View {
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var opened: TitleRef?
    @State private var isLoaded = false
    @Environment(\.dynamicTypeSize) private var textSize
    /// Coming back from a person or title is the same visit, so what's new stays marked.
    @State private var hasSeen = false

    var body: some View {
        let theme = Theme.of(ranker.kind), posts = social.likedPosts, since = social.activityShownSince
        let uids = Set(social.activity.map(\.uid))
        let items = social.activity.filter { social.people[$0.uid] != nil }
        List {
          if social.received != nil && social.activityFailed {
              Label("Couldn’t refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                  .listRowBackground(theme.background)
          }
          ForEach(items) { item in
            if let person = social.people[item.uid] {
                let post = item.post.flatMap { posts[$0] }
                let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
                layout {
                    NavigationLink(value: item.uid) {
                        HStack(spacing: 12) {
                            Avatar(name: person.displayName, photo: person.photo, size: 38)
                            VStack(alignment: .leading, spacing: 2) {
                                Group {
                                    if item.kind == .like { Text("\(Text(person.displayName).bold()) liked \(likedWhat(post))") }
                                    else { Text("\(Text(person.displayName).bold()) started following you") }
                                }
                                .font(.subheadline)
                                Text(timeAgo(item.at)).font(.caption).foregroundStyle(theme.muted)
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    .navigationLinkIndicatorVisibility(.hidden)
                    if let title = post?.aboutTitle, let post {
                        Button { opened = TitleRef(title: title, kind: post.isTV ? .tv : .movies, isWhole: false) } label: { Poster(title: title, size: "w154").frame(width: 34) }
                            .buttonStyle(.plain)
                            .accessibilityLabel(title.title)
                    }
                    if item.kind == .follow { FollowButton(person: person, theme: theme) }
                }
                .listRowBackground(item.at > since ? theme.accent.opacity(0.1) : theme.surface)
                .accessibilityElement(children: .contain)
                .accessibilityHint(item.at > since ? "New" : "")
            }
          }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(theme.background)
        .navigationTitle("Activity")
        .navigationDestination(item: $opened) { TitlePage(ref: $0) }
        .refreshable { await load() }
        .overlay {
            if social.received == nil && social.activityFailed {
                LoadFailed { await load() }
            } else if social.received == nil {
                ProgressView()
            } else if social.activity.isEmpty {
                ContentUnavailableView("Nothing yet", systemImage: "heart", description: Text("When people like your posts or follow you, you’ll see it here."))
            } else if items.isEmpty {
                if isLoaded { LoadFailed { await load() } } else { ProgressView() }
            }
        }
        .noticeBar()
        .task { await load() }
        // Someone may turn up who hasn't been seen before.
        .task(id: uids) { await social.load(uids) }
        .onAppear {
            guard !hasSeen else { return }
            hasSeen = true
            social.seeActivity()
        }
    }

    private func load() async {
        await social.loadActivity()
        await social.load(Set(social.activity.map(\.uid)))
        if !Task.isCancelled { isLoaded = true }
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
            Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.muted).accessibilityLabel("You’ve ranked this").frame(width: 32)
        } else {
            Menu {
                Button("Rank it", systemImage: "list.number") { act { ranker.start($0, in: kind) } }
                Button(isWaiting ? "Remove from watchlist" : "Add to watchlist", systemImage: isWaiting ? "bookmark.slash" : "bookmark") {
                    if isWaiting { ranker.toggleWatchlist(title, in: kind) } else { act { ranker.toggleWatchlist($0, in: kind) } }
                }
            } label: {
                Image(systemName: isWaiting ? "bookmark.fill" : "plus.circle").font(.title3).foregroundStyle(theme.accentText)
                    .frame(width: 32, height: 44).tapArea(6, 0)
            }
            .disabled(isBusy)
            .accessibilityLabel("\(title.title): rank it or add it to your watchlist")
        }
    }

    private func act(_ run: @escaping (Title) -> Void) {
        if isWhole { return run(title) }
        isBusy = true
        Task {
            if let whole = await details.find(title.id, kind) { run(whole) } else { ranker.notice = "Couldn’t load \(title.title). Check your connection and try again." }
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
                .contextMenu { Button("Remove follower", systemImage: "person.badge.minus", role: .destructive) { removing = person } }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        // An alert, which names them: a dialog would point at the list rather than the row.
        .alert(removing.map { "Remove \($0.displayName) from your followers?" } ?? "", isPresented: Binding { removing != nil } set: { if !$0 { removing = nil } },
               presenting: removing) { person in
            Button("Remove", role: .destructive) { remove(person) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("They won’t be told. They can follow you again.")
        }
        .overlay {
            if uids.isEmpty {
                ContentUnavailableView {
                    Label("No followers yet", systemImage: "person.2")
                } description: {
                    Text("Invite friends to follow you.")
                } actions: {
                    Button(action: find) { Text("Find people").foregroundStyle(.white) }.prominent(theme)
                }
            } else if people.isEmpty {
                if isLoaded { LoadFailed { await social.load(uids) } } else { ProgressView() }
            }
        }
        .task(id: uids) {
            await social.load(uids)
            if !Task.isCancelled { isLoaded = true }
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
    @State private var isLoaded = false

    private struct Opened: Hashable { let uid: String }
    private struct Entrants: Equatable { let rankings: [String: Rankings]?, mine: Rankings }

    var body: some View {
        let library = store.library
        let scores = (social.rankings ?? [:]).compactMapValues { Social.match(library, $0) }
        let people = social.following.compactMap { social.people[$0] }
            .sorted { a, b in
                let mine = scores[a.uid] ?? -1, other = scores[b.uid] ?? -1
                return mine != other ? mine > other : byName(a, b)
            }
        List {
            if social.followingFailed && !people.isEmpty {
                Label("Couldn’t refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background)
            }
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
                    Label("You aren’t following anyone yet", systemImage: "person.2")
                } actions: {
                    Button(action: find) { Text("Find people").foregroundStyle(.white) }.prominent(theme)
                }
            } else if people.isEmpty {
                if isLoaded { LoadFailed { await social.loadFollowing(force: true) } } else { ProgressView() }
            }
        }
        .task(id: social.following) {
            await social.loadFollowing()
            if !Task.isCancelled { isLoaded = true }
        }
    }
}

private extension FollowingList {
    @ViewBuilder func shelf(_ trophies: [Awards.Trophy]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("🏆 Awards among the people you follow").font(.system(.headline, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader).padding(.horizontal)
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
                .padding(.vertical, 4).tapArea(6, 8)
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
        "How alike \(name.map { "your rankings and \($0)’s" } ?? "your rankings") are. It looks at the movies and shows you’ve both ranked: mostly whether you put them in similar places, and partly how many you have in common."
    }
}
