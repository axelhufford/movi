import MoviCore
import SwiftUI

struct RankView: View {
    @Environment(LibraryStore.self) private var store
    @State private var showAccount = false
    @State private var kind = MediaKind.movies
    @State private var query = ""
    @State private var isSearching = false
    @State private var matchup: Matchup?
    @State private var notice: String?
    @State private var removing: Title?

    struct Matchup: Identifiable {
        let id = UUID()
        let kind: MediaKind
        let session: RankingSession
    }

    private var accountIcon: String {
        switch store.status {
        case .signedOut: "person.crop.circle"
        case .waiting: "exclamationmark.icloud"
        default: "person.crop.circle.badge.checkmark"
        }
    }

    private var theme: Theme { .of(kind) }
    private var ranked: [Title] { store.ranked(kind) }

    var body: some View {
        NavigationStack {
            List {
                if let problem = store.loadError ?? store.saveError {
                    Label(problem, systemImage: "exclamationmark.triangle").listRowBackground(theme.surface)
                }
                if query.isEmpty { rankings } else { results }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .navigationTitle("Movi")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, isPresented: $isSearching, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search for a \(kind.noun) to rank")
            .autocorrectionDisabled()
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Account", systemImage: accountIcon) { showAccount = true }
                }
                ToolbarItem(placement: .principal) {
                    Picker("List", selection: $kind) {
                        ForEach(MediaKind.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .fixedSize()
                }
                ToolbarItem(placement: .topBarTrailing) {
                    if !ranked.isEmpty && query.isEmpty { EditButton() }
                }
            }
            .safeAreaInset(edge: .bottom) { noticeBar }
        }
        .tint(theme.accent)
        .sheet(isPresented: $showAccount) { AccountView() }
        // Load the catalog before the first search needs it.
        .task { await Catalog.warmUp() }
        .fullScreenCover(item: $matchup) { matchup in
            MatchupView(session: matchup.session, theme: .of(matchup.kind)) { title, index in
                finish(title, at: index, in: matchup.kind)
            }
        }
        .alert("Remove \(removing?.title ?? "")?", isPresented: Binding { removing != nil } set: { if !$0 { removing = nil } }, presenting: removing) { title in
            Button("Remove", role: .destructive) { withAnimation { store.remove(title.id, from: kind) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("It leaves your rankings. You can rank it again later.")
        }
        .sensoryFeedback(.success, trigger: notice) { $1 != nil }
        .task(id: notice) {
            guard notice != nil, (try? await Task.sleep(for: .seconds(4))) != nil else { return }
            withAnimation { notice = nil }
        }
    }

    @ViewBuilder private var rankings: some View {
        if ranked.isEmpty {
            ContentUnavailableView("Nothing ranked yet", systemImage: "film.stack",
                description: Text("Search for a \(kind.noun) you've seen to start your list."))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        ForEach(Array(ranked.enumerated()), id: \.element.id) { index, title in
            let value = score(index: index, total: ranked.count)
            HStack(spacing: 12) {
                Text("\(index + 1)").font(.headline.monospacedDigit()).foregroundStyle(theme.muted).frame(minWidth: 28)
                TitleRow(title: title, theme: theme)
                Text(value, format: .number.precision(.fractionLength(1)))
                    .font(.headline.monospacedDigit()).foregroundStyle(theme.score(value))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Number \(index + 1), \(title.title), score \(value.formatted(.number.precision(.fractionLength(1))))")
            .listRowBackground(theme.surface)
            .swipeActions(edge: .leading) {
                Button("Re-rank", systemImage: "arrow.up.arrow.down") { start(title) }.tint(theme.accent)
            }
            .swipeActions(allowsFullSwipe: false) {
                Button("Remove", systemImage: "trash") { removing = title }.tint(.red)
            }
        }
        .onMove { store.move(from: $0, to: $1, in: kind) }
    }

    @ViewBuilder private var results: some View {
        let found = Catalog.search(query, in: kind)
        if found.isEmpty && query.count >= 2 {
            ContentUnavailableView.search(text: query).listRowBackground(Color.clear).listRowSeparator(.hidden)
        }
        ForEach(found) { title in
            let isRanked = ranked.contains { $0.id == title.id }
            Button { start(title) } label: {
                HStack(spacing: 12) {
                    TitleRow(title: title, theme: theme)
                    Text(isRanked ? "Re-rank" : "Rank").font(.subheadline.bold()).foregroundStyle(theme.accentText)
                }
            }
            .listRowBackground(theme.surface)
        }
    }

    @ViewBuilder private var noticeBar: some View {
        if let notice {
            Text(notice)
                .font(.subheadline.bold()).foregroundStyle(.white)
                .padding(.horizontal, 18).padding(.vertical, 12)
                .background(theme.accent, in: .capsule)
                .padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    private func start(_ title: Title) {
        guard store.loadError == nil else { return }
        // The list without this title, so re-ranking compares it with the rest.
        // Nothing is stored until the last choice, so cancelling changes nothing.
        let others = ranked.filter { $0.id != title.id }
        if others.isEmpty && !ranked.isEmpty {
            withAnimation { notice = "That's your only ranked \(kind.noun)." }
            return
        }
        let session = RankingSession(newTitle: title, list: others)
        if let index = session.insertIndex { finish(title, at: index, in: kind) } else { matchup = Matchup(kind: kind, session: session) }
    }

    private func finish(_ title: Title, at index: Int, in kind: MediaKind) {
        store.place(title, at: index, in: kind)
        matchup = nil
        query = ""
        isSearching = false
        let value = score(index: index, total: store.ranked(kind).count)
        withAnimation { notice = "\(title.title) ranked #\(index + 1) (\(value.formatted(.number.precision(.fractionLength(1)))))" }
    }
}

private struct TitleRow: View {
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
