import MoviCore
import SwiftUI

/// A title to review, from the notice after ranking it.
struct ReviewTarget: Identifiable, Hashable {
    let title: Title
    let kind: MediaKind
    var id: String { "\(kind) \(title.id)" }
}

/// A review's words. Ones marked as spoilers stay hidden until asked for, except from
/// their author. One with a slur, which the apps won't post but the database can't
/// tell, is hidden from everyone else.
struct ReviewWords: View {
    let review: Review
    let isMine: Bool
    let theme: Theme
    @State private var isShown = false

    var body: some View {
        if !isMine && hasSlur(review.text) {
            Text("Review hidden").font(.subheadline).italic().foregroundStyle(theme.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else if review.spoilers && !isMine && !isShown {
            Button { withAnimation { isShown = true } } label: {
                Label("Has spoilers. Show the review", systemImage: "eye.slash")
                    .font(.subheadline).foregroundStyle(theme.muted)
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .tapArea(0, 6)
                    .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(theme.muted.opacity(0.6), style: StrokeStyle(lineWidth: 1, dash: [4])) }
            }
            .buttonStyle(.plain)
        } else {
            Text(review.text).font(.subheadline).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Writing a review, or rewording mine.
struct ReviewEditor: View {
    let title: Title
    let kind: MediaKind
    /// Mine, when rewording it.
    let mine: Post?
    /// Whether to look for mine first, when it isn't known.
    var lookUp = false
    var onSaved: () -> Void = {}
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var spoilers = false
    @State private var found: Post?
    @State private var isReady = false
    /// Couldn't find out whether there's one already.
    @State private var failed = false
    @State private var isBusy = false
    @State private var problem: String?
    @FocusState private var isFocused: Bool

    private var existing: Post? { mine ?? found }
    private var theme: Theme { .of(kind) }

    var body: some View {
        let count = reviewLength(text), over = count > reviewLimit
        // Why Post is off, beyond what the count already shows (a slur), or why saving failed.
        let said = problem ?? (count > 0 && !over ? reviewProblem(text) : nil)
        NavigationStack {
            Form {
                Section {
                    TextField("What did you think?", text: $text, axis: .vertical)
                        .lineLimit(6...14)
                        .focused($isFocused)
                        .accessibilityLabel("Your review")
                } footer: {
                    HStack {
                        if let said { Text(said).foregroundStyle(Theme.problem) }
                        Spacer()
                        Text("\(count)/\(reviewLimit)").monospacedDigit().foregroundStyle(over ? Theme.problem : theme.muted).bold(over)
                            .accessibilityLabel("\(count) of \(reviewLimit) characters")
                    }
                }
                Section {
                    Toggle("Has spoilers", isOn: $spoilers)
                } footer: {
                    Text("People see a review with spoilers only once they ask to.")
                }
            }
            .disabled(isBusy || !isReady)
            .overlay {
                if failed {
                    LoadFailed(title: "Couldn’t load your review") {
                        failed = false
                        await start()
                    }
                    .background { theme.background.ignoresSafeArea(.all) }
                } else if !isReady {
                    ProgressView()
                }
            }
            .navigationTitle(title.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(existing == nil ? "Post" : "Save") { Task { await save() } }
                        .disabled(isBusy || !isReady || reviewProblem(text) != nil)
                }
            }
        }
        .tint(theme.accent)
        .announces(problem)
        .interactiveDismissDisabled(isBusy || !text.isEmpty)
        .task { await start() }
    }

    private func start() async {
        if lookUp, mine == nil {
            // Without knowing, one already there would be refused as a second.
            do { found = try await social.reviews(of: title.id, isTV: kind == .tv).first { $0.uid == social.uid } }
            catch { return failed = true }
        }
        if case .review(_, let review) = existing?.event {
            text = review.text
            spoilers = review.spoilers
        }
        isReady = true
        isFocused = true
    }

    private func save() async {
        isBusy = true
        let rank = store.ranked(kind).firstIndex { $0.id == title.id }.map { $0 + 1 }
        let isNew = existing == nil
        problem = await social.saveReview(title, isTV: kind == .tv, text: text, spoilers: spoilers, rank: rank, isNew: isNew, isPrivate: store.library.isPrivate)
        isBusy = false
        guard problem == nil else { return }
        dismiss()
        onSaved()
        withAnimation { ranker.notice = isNew ? "Review posted" : "Review saved" }
    }
}

/// Reviews on a title's page: mine first, then people I follow, then everyone else.
/// Only someone who ranked the title can review it.
struct TitleReviews: View {
    let title: Title
    let kind: MediaKind
    let isRanked: Bool
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var reviews: [Post]?
    @State private var failed = false
    @State private var isWriting = false
    @State private var reporting: Post?
    @State private var deleting: Post?
    @State private var generation = 0
    @State private var isPickingName = false
    @Environment(\.dynamicTypeSize) private var textSize

    private var theme: Theme { .of(kind) }

    var body: some View {
        let mine = reviews?.first { $0.uid == social.uid && social.uid != nil }
        let others = (reviews ?? []).filter { $0.uid != social.uid }
        let canWrite = isRanked && (social.state == .ready || social.state == .needsUsername)
        Group {
            if reviews == nil && failed {
                VStack(spacing: 10) {
                    Text("Couldn’t load reviews. Check your connection and try again.").foregroundStyle(theme.muted).multilineTextAlignment(.center)
                    Button("Try again") { failed = false; generation += 1 }.buttonStyle(.bordered)
                }
                .font(.subheadline)
            } else if reviews == nil {
                ProgressView().frame(maxWidth: .infinity)
            } else if mine != nil || !others.isEmpty || canWrite {
                VStack(alignment: .leading, spacing: 14) {
                    Text(reviews.map { $0.isEmpty ? "Reviews" : "Reviews (\($0.count))" } ?? "Reviews")
                        .font(.headline).accessibilityAddTraits(.isHeader)
                    if let mine {
                        row(mine, isMine: true)
                    } else if canWrite {
                        Button("Write a review", systemImage: "square.and.pencil") {
                            if social.state == .ready { isWriting = true } else { isPickingName = true }
                        }
                        .buttonStyle(.bordered)
                    }
                    ForEach(others) { row($0, isMine: false) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task(id: "\(title.id) \(kind) \(generation) \(social.uid ?? "")") { await load() }
        .sheet(isPresented: $isWriting) {
            ReviewEditor(title: title, kind: kind, mine: mine) { generation += 1 }
        }
        .sheet(isPresented: $isPickingName) { UsernameView(current: nil) }
        .sheet(item: $reporting) { post in
            if let person = social.people[post.uid] {
                ReportView(person: person, post: post.id) { withAnimation { ranker.notice = "Thanks. We’ll take a look." } }
            }
        }
        .alert("Delete your review?", isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, presenting: deleting) { post in
            Button("Delete", role: .destructive) {
                Task {
                    let said = await social.deleteReview(post)
                    withAnimation { ranker.notice = said ?? "Review deleted" }
                    if said == nil { generation += 1 }
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Its likes go with it.")
        }
    }

    private func load() async {
        do {
            let found = try await social.reviews(of: title.id, isTV: kind == .tv)
            withAnimation { reviews = found }
            failed = false
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    private var more: some View { Image(systemName: "ellipsis").frame(width: 24, height: 24).tapArea(10, 10) }

    @ViewBuilder private func row(_ post: Post, isMine: Bool) -> some View {
        if case .review(_, let review) = post.event {
            let person = social.people[post.uid], name = isMine ? "You" : person?.displayName ?? post.displayName
            VStack(alignment: .leading, spacing: 8) {
                let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6)) : AnyLayout(HStackLayout(spacing: 10))
                layout {
                    NavigationLink(value: post.uid) {
                        HStack(spacing: 8) {
                            Avatar(name: person?.displayName ?? post.displayName, photo: person?.photo ?? post.photo, size: 28)
                            Text(name).font(.subheadline.bold())
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Shows \(person?.displayName ?? post.displayName)’s rankings")
                    if let rank = review.rank { Text("\(isMine ? "rank" : "ranks") it #\(rank)").font(.caption).foregroundStyle(theme.muted) }
                    if !textSize.isAccessibilitySize { Spacer(minLength: 0) }
                    Text(timeAgo(post.date) + (review.edited ? " · edited" : "")).font(.caption).foregroundStyle(theme.muted)
                    if isMine {
                        Menu {
                            Button("Edit", systemImage: "pencil") { isWriting = true }
                            Button("Delete", systemImage: "trash", role: .destructive) { deleting = post }
                        } label: { more }
                            .accessibilityLabel("Your review")
                    } else if social.state == .ready, person != nil {
                        Menu {
                            Button("Report review", systemImage: "flag") { reporting = post }
                        } label: { more }
                            .accessibilityLabel("More for \(person?.displayName ?? post.displayName)’s review")
                    }
                }
                ReviewWords(review: review, isMine: isMine, theme: theme)
                if isMine && review.spoilers { Text("Marked as having spoilers").font(.caption).foregroundStyle(theme.muted) }
            }
            .padding(12)
            .background(theme.surface, in: .rect(cornerRadius: 14))
        }
    }
}
