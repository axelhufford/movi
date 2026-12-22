import MoviCore
import SwiftUI

/// A title to open the page of, from any list.
struct TitleRef: Hashable, Identifiable {
    let title: Title
    let kind: MediaKind
    /// False when only its name and poster are known, as in a post.
    var isWhole = true
    var id: Self { self }
}

extension EnvironmentValues {
    @Entry var titleSource: any TitleSource = TMDB()
}

extension View {
    /// Opens titles' pages, and the profiles of people who reviewed them. For the first
    /// screen of a navigation stack.
    func titlePages() -> some View {
        navigationDestination(for: TitleRef.self) { TitlePage(ref: $0) }
            .navigationDestination(for: Person.ID.self) { ProfileView(uid: $0) }
    }
}

/// What a movie or show is, where it stands with you, and what you can do about it.
struct TitlePage: View {
    let ref: TitleRef
    /// Only the description, for a look before choosing.
    var isGlance = false
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(Social.self) private var social
    @Environment(\.titleSource) private var source
    @State private var info: TitleInfo?
    @State private var failed = false
    @State private var isRemoving = false

    private var kind: MediaKind { ref.kind }
    private var id: TitleID { ref.title.id }
    private var theme: Theme { .of(kind) }

    var body: some View {
        let ranked = store.ranked(kind)
        let index = ranked.firstIndex { $0.id == id }
        let whole = whole(ranked: index.map { ranked[$0] })
        let title = whole ?? ref.title
        ScrollView {
            VStack(spacing: 18) {
                Poster(title: title.poster == nil ? info?.title ?? title : title, size: "w500")
                    .frame(maxWidth: 190).shadow(color: .black.opacity(0.25), radius: 14, y: 8)
                heading(title)
                if let index { standing(index, of: ranked.count) }
                if !isGlance { actions(title, whole: whole, isRanked: index != nil) }
                if !isGlance, social.state == .ready || social.state == .needsUsername, let whole { TitleDiary(title: whole, kind: kind) }
                if !isGlance, let options = info?.watch[WhereToWatch.region] { WhereToWatch(options: options, region: WhereToWatch.region, theme: theme) }
                description
                if !isGlance { TitleReviews(title: title, kind: kind, isRanked: index != nil).padding(.top, 8) }
            }
            .padding()
            .frame(maxWidth: .infinity)
        }
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .tint(theme.accent)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !isGlance { tools(title, isRanked: index != nil) }
        }
        .alert("Remove \(title.title)?", isPresented: $isRemoving) {
            Button("Remove", role: .destructive) { store.remove(id, from: kind.ranked) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("It leaves your ranking. You can rank it again later.")
        }
        .noticeBar()
        .task(id: ref) { await load() }
    }

    /// The title as it would be stored. Nil until enough of it is known.
    private func whole(ranked: Title?) -> Title? {
        if let known = ranked ?? store.watchlist(kind).first(where: { $0.id == id }) ?? (ref.isWhole ? ref.title : info?.title) { return known }
        return Catalog.titles(kind).first { $0.id == id }
    }

    private func load() async {
        // Titles someone typed in aren't TMDB's.
        guard case .tmdb(let number) = id, info == nil else { return }
        failed = false
        do {
            let found = try await source.details(number, isTV: kind == .tv)
            withAnimation { info = found }
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    private func heading(_ title: Title) -> some View {
        VStack(spacing: 6) {
            Text(title.title).font(.system(.title, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
            let facts = [title.year, title.genre, info?.length, info?.seasons.map { "\($0) season\($0 == 1 ? "" : "s")" }]
            Text(facts.compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")).font(.subheadline).foregroundStyle(theme.muted)
            if let rating = info?.title.rating {
                Label("\(rating.formatted(.number.precision(.fractionLength(1))))/10 on TMDB", systemImage: "star.fill")
                    .font(.subheadline).foregroundStyle(theme.scoreMid)
                    .accessibilityLabel("Rated \(rating.formatted(.number.precision(.fractionLength(1)))) out of 10 on TMDB")
            }
        }
        .multilineTextAlignment(.center)
    }

    private func standing(_ index: Int, of total: Int) -> some View {
        let value = score(index: index, total: total)
        return HStack(spacing: 10) {
            Text("#\(index + 1)").font(.system(.title2, design: .serif, weight: .bold)).foregroundStyle(theme.accentText)
            Text("of \(total) in your ranking").font(.subheadline)
            Text(value, format: .number.precision(.fractionLength(1))).font(.title3.bold().monospacedDigit()).foregroundStyle(theme.score(value))
        }
        .padding(.horizontal, 18).padding(.vertical, 10)
        .background(theme.surface, in: .rect(cornerRadius: 14))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Number \(index + 1) of \(total) in your ranking, score \(value.formatted(.number.precision(.fractionLength(1))))")
    }

    private func actions(_ title: Title, whole: Title?, isRanked: Bool) -> some View {
        // Side by side when their words fit on one line each.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { choices(title, whole: whole, isRanked: isRanked, isWide: false) }
            VStack(spacing: 12) { choices(title, whole: whole, isRanked: isRanked, isWide: true) }
        }
        .controlSize(.large)
    }

    @ViewBuilder private func choices(_ title: Title, whole: Title?, isRanked: Bool, isWide: Bool) -> some View {
        if isRanked {
            primary("Share card", "square.and.arrow.up") { ranker.share(title, in: kind) }
            secondary("Re-rank", "arrow.up.arrow.down", isWide: true) { ranker.start(title, in: kind) }
        } else {
            let isWaiting = ranker.isOnWatchlist(id, in: kind)
            Group {
                primary("Rank it", "list.number") { if let whole { ranker.start(whole, in: kind) } }
                secondary(isWaiting ? "On your watchlist" : "Add to watchlist", isWaiting ? "bookmark.fill" : "bookmark", isWide: isWide) {
                    if let whole { ranker.toggleWatchlist(whole, in: kind) }
                }
                .accessibilityLabel(isWaiting ? "Remove from watchlist" : "Add to watchlist")
            }
            .disabled(whole == nil)
        }
    }

    private func primary(_ label: String, _ image: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Label(label, systemImage: image).foregroundStyle(.white).fixedSize().frame(maxWidth: .infinity) }.prominent(theme)
    }

    /// Only as wide as its words unless `isWide`, leaving the rest to the first button.
    private func secondary(_ label: String, _ image: String, isWide: Bool, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { Label(label, systemImage: image).fixedSize().frame(maxWidth: isWide ? .infinity : nil) }.buttonStyle(.bordered)
    }

    @ViewBuilder private var description: some View {
        if let info {
            VStack(alignment: .leading, spacing: 14) {
                if !info.overview.isEmpty { Text(info.overview) }
                people(kind == .tv ? "Created by" : info.makers.count > 1 ? "Directors" : "Director", info.makers)
                people("Cast", info.cast)
                TMDBLogo().padding(.top, 4)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else if failed {
            VStack(spacing: 10) {
                Text("Couldn’t load the description. Check your connection and try again.").foregroundStyle(theme.muted).multilineTextAlignment(.center)
                Button("Try again") { Task { await load() } }.buttonStyle(.bordered)
            }
            .font(.subheadline)
        } else if case .tmdb = id {
            ProgressView().padding()
        }
    }

    @ViewBuilder private func people(_ label: String, _ names: [String]) -> some View {
        if !names.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption.bold()).foregroundStyle(theme.muted)
                Text(names.joined(separator: ", ")).font(.subheadline)
            }
            .accessibilityElement(children: .combine)
        }
    }

    @ToolbarContentBuilder private func tools(_ title: Title, isRanked: Bool) -> some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if let link = titleLink(id, isTV: kind == .tv) {
                ShareLink(item: link, preview: SharePreview(title.title)) { Label("Share link", systemImage: "link") }
            }
            if isRanked {
                Menu("More", systemImage: "ellipsis") {
                    Button("Remove from ranking", systemImage: "trash", role: .destructive) { isRemoving = true }
                }
            }
        }
    }
}
