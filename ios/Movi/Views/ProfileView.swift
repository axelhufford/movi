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
    @State private var isRemoving = false
    @State private var counts: [FollowSide: Int] = [:]

    private var isMe: Bool { uid == social.uid }

    var body: some View {
        let kind = kind ?? ranker.kind, theme = Theme.of(kind)
        // Your own lists are the ones on this phone.
        let rankings = isMe ? Rankings(movies: store.library.movies, tvShows: store.library.tvShows) : profile?.rankings
        List {
            if let person = profile?.person ?? social.people[uid] { header(person, rankings, theme).listRowBackground(theme.background).listRowSeparator(.hidden) }
            if let rankings {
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
        .navigationTitle(social.people[uid]?.displayName ?? "")
        .overlay {
            if profile == nil && !isMe {
                if failed {
                    ContentUnavailableView {
                        Label("Couldn't load this profile", systemImage: "wifi.slash")
                    } actions: {
                        Button("Try Again") { Task { await load() } }.buttonStyle(.borderedProminent)
                    }
                } else {
                    ProgressView()
                }
            }
        }
        .noticeBar()
        .navigationDestination(item: $open) { FollowListView(list: $0) }
        .toolbar {
            if !isMe, social.connections.followers[uid] != nil {
                Menu("More", systemImage: "ellipsis") {
                    Button("Remove follower", systemImage: "person.badge.minus", role: .destructive) { isRemoving = true }
                }
            }
        }
        .confirmationDialog("Remove this follower?", isPresented: $isRemoving, titleVisibility: .visible) {
            Button("Remove", role: .destructive) {
                guard let person = social.people[uid] else { return }
                Task {
                    let said = await social.removeFollower(person)
                    withAnimation { ranker.notice = said }
                }
            }
        } message: {
            Text("They won't be told.")
        }
        // A private account's lists open the moment a request is approved, and close
        // again on unfollowing.
        .task(id: social.following.contains(uid)) { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        failed = false
        do { profile = try await social.profile(uid) } catch is CancellationError {} catch { failed = profile == nil }
        for side in [FollowSide.followers, .following] { counts[side] = (try? await social.follows(of: uid, side))?.count }
    }

    private func header(_ person: Person, _ rankings: Rankings?, _ theme: Theme) -> some View {
        VStack(spacing: 6) {
            Avatar(name: person.displayName, photo: person.photo, size: 84)
            Text(person.displayName).font(.system(.title2, design: .serif, weight: .bold))
            HStack(spacing: 8) {
                Text("@\(person.username)").foregroundStyle(theme.muted)
                if social.connections.followers[uid] != nil { Text("Follows you").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 3).background(.quaternary, in: .capsule) }
            }
            .font(.subheadline)
            HStack(spacing: 20) {
                count(.followers, counts[.followers] == 1 ? "follower" : "followers")
                count(.following, "following")
            }
            .font(.subheadline).padding(.vertical, 2)
            if !isMe, let rankings, let score = Social.match(store.library, rankings) {
                HStack(spacing: 4) {
                    MatchBadge(score: score, theme: theme)
                    Text("match").font(.subheadline).foregroundStyle(theme.muted).accessibilityHidden(true)
                }
            }
            FollowButton(person: person, theme: theme)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    /// A button rather than a link: a link in a list row takes over the whole row.
    private func count(_ side: FollowSide, _ label: String) -> some View {
        Button { open = FollowList(uid: uid, side: side) } label: {
            Text("\(Text(counts[side].map { $0 >= 200 ? "200+" : "\($0)" } ?? "–").bold()) \(label)")
        }
        .buttonStyle(.plain)
        .disabled(counts[side] == nil)
    }

    private var locked: some View {
        let isPrivate = profile?.person?.isPrivate == true
        return ContentUnavailableView {
            Label(isPrivate ? "This account is private" : "These rankings aren't available", systemImage: "lock")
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
            let value = score(index: index, total: titles.count)
            HStack(spacing: 12) {
                HStack(spacing: 12) {
                    Text("\(index + 1)").font(.headline.monospacedDigit()).foregroundStyle(theme.muted).frame(minWidth: 28)
                    TitleRow(title: title, theme: theme)
                    Text(value, format: .number.precision(.fractionLength(1))).font(.headline.monospacedDigit()).foregroundStyle(theme.score(value))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Number \(index + 1), \(title.title), score \(value.formatted(.number.precision(.fractionLength(1))))")
                if !isMe { TitleMenu(title: title, kind: kind, theme: theme) }
            }
            .listRowBackground(theme.surface)
        }
    }
}
