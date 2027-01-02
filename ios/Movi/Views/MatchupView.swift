import MoviCore
import SwiftUI

struct MatchupView: View {
    @State var session: RankingSession
    let kind: MediaKind
    /// Nil when the title is ranked or on the watchlist already.
    let onWatchLater: (() -> Void)?
    let onDone: (RankingSession) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var picked: TitleID?
    @State private var choices = 0
    @State private var glance: TitleRef?
    /// The cards come from the other side when going back.
    @State private var isGoingBack = false
    /// A choice being shown before it counts.
    @State private var settling: Task<Void, Never>?

    private var theme: Theme { .of(kind) }

    var body: some View {
        VStack(spacing: 20) {
            ZStack {
                Logo(kind: kind, size: 22)
                HStack {
                    Button("Cancel") {
                        settling?.cancel()
                        dismiss()
                    }
                    Spacer()
                    Text("\(min(session.step + 1, max(session.maxSteps, 1))) of \(max(session.maxSteps, 1))")
                        .font(.subheadline.monospacedDigit()).foregroundStyle(theme.muted)
                        .accessibilityLabel("Matchup \(min(session.step + 1, max(session.maxSteps, 1))) of \(max(session.maxSteps, 1))")
                }
            }
            // The logo keeps its size, so larger words than this would run into it.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            filmStrip
            // Scrolls only when large text makes the cards too tall to fit.
            ScrollView {
                VStack(spacing: 20) {
                    Text("Which do you prefer?")
                        .font(.system(.title, design: .serif, weight: .bold)).multilineTextAlignment(.center)
                    if let opponent = session.opponent {
                        HStack(alignment: .top, spacing: 16) {
                            card(session.newTitle, score: nil, preferNew: true)
                            card(opponent, score: session.opponentIndex.map { score(index: $0, total: session.list.count) }, preferNew: false)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        .id(session.step)
                        .transition(reduceMotion ? .opacity : .push(from: isGoingBack ? .leading : .trailing))
                    }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            // Side by side, without pictures or in two rows when they don't fit, or stacked
            // when large text needs it.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { back; cannotDecide; watchLater }
                HStack(spacing: 8) { back; cannotDecide; watchLater }.labelStyle(.titleOnly)
                VStack(spacing: 12) {
                    HStack(spacing: 12) { back; cannotDecide }
                    watchLater
                }
                VStack(spacing: 12) { back; cannotDecide; watchLater }
            }
            .buttonStyle(.bordered)
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.background)
        .foregroundStyle(theme.text)
        .tint(theme.accent)
        .sensoryFeedback(.impact(weight: .medium), trigger: choices)
        .interactiveDismissDisabled()
        .sheet(item: $glance) { ref in
            NavigationStack {
                TitlePage(ref: ref, isGlance: true).toolbar { Button("Done") { glance = nil } }
            }
        }
    }

    /// Not on the first matchup: there's nothing to take back.
    @ViewBuilder private var back: some View {
        if session.previous != nil {
            Button("Back", systemImage: "arrow.backward", action: goBack).accessibilityLabel("Back to the matchup before")
        }
    }

    private var cannotDecide: some View {
        Button("Can’t decide", systemImage: "dice") { choose(Bool.random()) }
    }

    @ViewBuilder private var watchLater: some View {
        if let onWatchLater {
            Button("Add to watchlist", systemImage: "bookmark") {
                settling?.cancel()
                onWatchLater()
            }
        }
    }

    private var filmStrip: some View {
        HStack(spacing: 4) {
            ForEach(0..<max(session.maxSteps, 1), id: \.self) { cell in
                RoundedRectangle(cornerRadius: 2)
                    .fill(cell < session.step ? theme.accent : theme.muted.opacity(0.25))
                    .frame(height: 8)
            }
        }
        .accessibilityHidden(true)
    }

    private func card(_ title: Title, score: Double?, preferNew: Bool) -> some View {
        Button { choose(preferNew) } label: {
            VStack(spacing: 8) {
                Poster(title: title, size: "w500")
                Text(title.title).font(.system(.headline, design: .serif)).multilineTextAlignment(.center).lineLimit(5)
                Text([title.year, title.genre].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(theme.muted).multilineTextAlignment(.center)
                if let score {
                    Text(formatScore(score)).font(.subheadline.bold()).foregroundStyle(theme.score(score))
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(theme.surface, in: .rect(cornerRadius: 14))
            .overlay { RoundedRectangle(cornerRadius: 14).stroke(theme.accent, lineWidth: picked == title.id ? 3 : 0) }
            .opacity(picked == nil || picked == title.id ? 1 : 0.45)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("I prefer \(title.title)")
        .accessibilityAction(named: "About this \(kind.noun)") { glance = TitleRef(title: title, kind: kind) }
        .overlay(alignment: .topTrailing) {
            Button { glance = TitleRef(title: title, kind: kind) } label: {
                Image(systemName: "info").font(.footnote.bold()).foregroundStyle(.white)
                    .frame(width: 30, height: 30).background(.black.opacity(0.6), in: .circle).overlay { Circle().strokeBorder(.white.opacity(0.7), lineWidth: 1) }
                    .padding(14)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            .accessibilityHidden(true) // the card's own action does this
        }
    }

    /// Takes back one answer: the one still being shown, if there is one.
    private func goBack() {
        settling?.cancel()
        guard picked == nil else { return picked = nil }
        guard let previous = session.previous else { return }
        isGoingBack = true
        withAnimation(.snappy) { session = previous }
    }

    private func choose(_ preferNew: Bool) {
        guard picked == nil, let opponent = session.opponent else { return }
        picked = preferNew ? session.newTitle.id : opponent.id
        choices += 1
        isGoingBack = false
        settling = Task {
            guard (try? await Task.sleep(for: .milliseconds(220))) != nil else { return }
            withAnimation(.snappy) {
                session.choose(preferNew: preferNew)
                picked = nil
            }
            if session.isDone { onDone(session) }
        }
    }
}
