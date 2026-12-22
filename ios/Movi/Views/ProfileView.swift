import MoviCore
import SwiftUI

/// Someone's rankings.
struct ProfileView: View {
    let uid: String
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @State private var profile: Social.Profile?
    @State private var failed = false
    @State private var kind: MediaKind?
    /// Nil while loading or hidden.
    @State private var open: FollowList?
    @State private var asking: Question?
    @State private var isReporting = false
    @State private var showDiary = false

    private enum Question { case block, remove }
    private var isBlocked: Bool { social.connections.blocked.contains(uid) }

    @State private var counts: [FollowSide: Int] = [:]
    @State private var loaded = Loaded<Social.Standing>()

    private var isMe: Bool { uid == social.uid }

    private func say(_ action: @escaping () async -> String) {
        Task {
            let said = await action()
            withAnimation { ranker.notice = said }
        }
    }

    var body: some View {
        let kind = kind ?? ranker.kind, theme = Theme.of(kind)
        // Your own lists are the ones on this phone.
        let rankings = isMe ? Rankings(store.library) : profile?.rankings
        List {
            if let person = social.people[uid] ?? profile?.person { header(person, rankings, theme).listRowBackground(theme.background).listRowSeparator(.hidden) }
            if isBlocked {
                ContentUnavailableView("You blocked this person", systemImage: "hand.raised").listRowBackground(theme.background).listRowSeparator(.hidden)
            } else if let rankings {
                Picker("List", selection: Binding { kind } set: { self.kind = $0 }) {
                    Text("Movies (\(rankings.movies.count))").tag(MediaKind.movies)
                    Text("TV Shows (\(rankings.tvShows.count))").tag(MediaKind.tv)
                }
                .pickerStyle(.segmented)
                .listRowBackground(theme.background).listRowSeparator(.hidden)
                rows(kind == .movies ? rankings.movies : rankings.tvShows, kind, theme)
            } else if profile != nil {
                locked.listRowBackground(theme.background).listRowSeparator(.hidden)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .tint(theme.accent)
        .navigationBarTitleDisplayMode(.inline)
        .navigationTitle((social.people[uid] ?? profile?.person)?.displayName ?? "")
        .overlay {
            if profile == nil && !isMe {
                if failed {
                    LoadFailed(title: "Couldn’t load this profile") { await load() }
                } else {
                    ProgressView()
                }
            }
        }
        .noticeBar()
        .navigationDestination(item: $open) { FollowListView(list: $0) }
        .navigationDestination(isPresented: $showDiary) { DiaryView(uid: uid) }
        .toolbar {
            if !isMe, social.state == .ready, let person = social.people[uid] {
                Menu("More", systemImage: "ellipsis") {
                    if social.connections.followers[uid] != nil {
                        Button("Remove follower", systemImage: "person.badge.minus") { asking = .remove }
                    }
                    if isBlocked {
                        Button("Unblock", systemImage: "hand.raised.slash") { say { await social.unblock(person) } }
                    } else {
                        Button("Block", systemImage: "hand.raised", role: .destructive) { asking = .block }
                    }
                    Button("Report", systemImage: "flag", role: .destructive) { isReporting = true }
                }
                .confirmationDialog(asking == .block ? "Block \(person.displayName)?" : "Remove \(person.displayName) from your followers?",
                                    isPresented: Binding { asking != nil } set: { if !$0 { asking = nil } }, titleVisibility: .visible, presenting: asking) { asked in
                    switch asked {
                    case .block: Button("Block", role: .destructive) { say { await social.block(person) } }
                    case .remove: Button("Remove", role: .destructive) { say { await social.removeFollower(person) } }
                    }
                } message: { asked in
                    Text(asked == .block ? "You’ll stop following each other, and they won’t be told." : "They won’t be told. They can follow you again.")
                }
            }
        }
        .sheet(isPresented: $isReporting) {
            if let person = social.people[uid] { ReportView(person: person) { withAnimation { ranker.notice = "Thanks. We’ll take a look." } } }
        }
        // A private account's lists open the moment a request is approved, and close
        // again on unfollowing. Signing in from here can open them too.
        .task(id: Viewer(uid: social.uid, isFollowing: social.following.contains(uid))) {
            if !loaded.isFresh(social.standing(with: uid)) { await load() }
        }
        .refreshable { await load() }
    }

    /// Who is looking.
    private struct Viewer: Equatable { let uid: String?, isFollowing: Bool }

    private func load() async {
        let standing = social.standing(with: uid)
        var isWhole = true
        loaded.forget()
        failed = false
        async let followers = social.followCount(of: uid, .followers)
        async let following = social.followCount(of: uid, .following)
        do {
            profile = try await social.profile(uid)
        } catch {
            isWhole = false
            if !(error is CancellationError) { failed = profile == nil }
        }
        do { counts[.followers] = try await followers } catch { (counts[.followers], isWhole) = (nil, false) }
        do { counts[.following] = try await following } catch { (counts[.following], isWhole) = (nil, false) }
        if isWhole { loaded.note(standing) }
    }

    private func header(_ person: Person, _ rankings: Rankings?, _ theme: Theme) -> some View {
        VStack(spacing: 6) {
            Avatar(name: person.displayName, photo: person.photo, size: 84)
            Text(person.displayName).font(.system(.title2, design: .serif, weight: .bold)).multilineTextAlignment(.center)
            HStack(spacing: 8) {
                Text("@\(person.username)").foregroundStyle(theme.muted)
                if social.connections.followers[uid] != nil { Text("Follows you").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 3).background(.quaternary, in: .capsule) }
            }
            .font(.subheadline)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 20) { stats(rankings) }
                VStack(spacing: 14) { stats(rankings) }
            }
            .font(.subheadline).padding(.vertical, 2)
            if !isMe, !isBlocked, let rankings, let score = Social.match(store.library, rankings) {
                HStack(spacing: 4) {
                    MatchBadge(score: score, theme: theme, name: person.displayName)
                    Text("match").font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true)
                }
            }
            FollowButton(person: person, theme: theme)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    @ViewBuilder private func stats(_ rankings: Rankings?) -> some View {
        // Nobody signed out may see who follows whom.
        if social.state != .signedOut {
            count(.followers, counts[.followers] == 1 ? "follower" : "followers")
            count(.following, "following")
        }
        // The diary is seen by whoever can see the lists.
        if rankings != nil, !isBlocked {
            Button { showDiary = true } label: {
                HStack(spacing: 4) {
                    Image(systemName: "calendar").accessibilityHidden(true)
                    Text("Diary")
                }
                .bold().tapArea(8, 12)
            }
            .buttonStyle(.plain)
        }
    }

    /// A button rather than a link: a link in a list row takes over the whole row.
    private func count(_ side: FollowSide, _ label: String) -> some View {
        let number = counts[side].map { $0 >= 200 ? "200+" : "\($0)" }
        return Button { open = FollowList(uid: uid, side: side) } label: {
            Text("\(Text(number ?? "–").bold()) \(label)").tapArea(8, 12)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(number.map { "\($0) \(label)" } ?? label.capitalized)
        .disabled(counts[side] == nil)
    }

    private var locked: some View {
        let isPrivate = profile?.person?.isPrivate == true
        return ContentUnavailableView {
            Label(isPrivate ? "This account is private" : "These rankings aren’t available", systemImage: "lock")
        } description: {
            if isPrivate { Text(social.requested.contains(uid) ? "Your request is waiting for approval." : "Only followers they approve can see their rankings.") }
        }
    }

    @ViewBuilder private func rows(_ titles: [Title], _ kind: MediaKind, _ theme: Theme) -> some View {
        if titles.isEmpty {
            Text("Nothing ranked yet.").foregroundStyle(theme.muted).frame(maxWidth: .infinity)
                .listRowBackground(theme.background).listRowSeparator(.hidden)
        }
        // By position: an old list could hold the same title twice.
        ForEach(Array(titles.enumerated()), id: \.offset) { index, title in
            HStack(spacing: 12) {
                NavigationLink(value: TitleRef(title: title, kind: kind)) {
                    RankedRow(index: index, total: titles.count, title: title, theme: theme)
                }
                .navigationLinkIndicatorVisibility(.hidden)
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel(RankedRow.spoken(index, of: titles.count, title))
                if !isMe { TitleMenu(title: title, kind: kind, theme: theme) }
            }
            .listRowBackground(theme.surface)
        }
    }
}
