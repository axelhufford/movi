import MoviCore
import SwiftUI

/// The daily question about a place in the ranking, or what came of the answer.
struct PlaceCheckCard: View {
    let kind: MediaKind
    @Environment(PlaceQuestions.self) private var questions
    @Environment(LibraryStore.self) private var store
    @Environment(Ranker.self) private var ranker
    @Environment(\.dynamicTypeSize) private var textSize

    private var theme: Theme { .of(kind) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Does this look right?").font(.system(.title3, design: .serif, weight: .semibold)).accessibilityAddTraits(.isHeader)
            if let answer = questions.answer {
                words(answer.text)
                buttons {
                    if questions.canUndo { Button("Undo") { withAnimation { questions.undo() } } }
                    if questions.hasMore { Button("One more") { withAnimation { questions.oneMore() } } }
                    Button("Done") { withAnimation { questions.notNow() } }
                }
            } else {
                switch questions.current {
                case .rough(let title):
                    words("\(title.title) was placed quickly, at about #\(place(of: title)). A few more matchups find its exact spot.")
                    buttons {
                        Button("Find its spot") { if let title = questions.findSpot() { ranker.start(title, in: kind) } }
                        notNow
                    }
                case .pair(let above, let below):
                    words("These two are next to each other on your list. Which do you prefer?")
                    let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
                    layout {
                        choice(above, lower: false)
                        choice(below, lower: true)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    buttons { notNow }
                case nil:
                    EmptyView()
                }
            }
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .announces(questions.answer?.text)
    }

    private func place(of title: Title) -> Int { (store.ranked(kind).firstIndex { $0.id == title.id } ?? 0) + 1 }

    private func words(_ text: String) -> some View {
        Text(text).font(.subheadline).foregroundStyle(theme.muted).fixedSize(horizontal: false, vertical: true)
    }

    private var notNow: some View { Button("Not now") { withAnimation { questions.notNow() } } }

    /// In a row, or one under another when the words are large.
    private func buttons(@ViewBuilder _ content: () -> some View) -> some View {
        let content = content()
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) { content }
            VStack(alignment: .leading, spacing: 10) { content }
        }
        // Each by itself: a row in a list is otherwise one button.
        .buttonStyle(.bordered).tint(theme.accentText)
    }

    private func choice(_ title: Title, lower: Bool) -> some View {
        Button { withAnimation { questions.prefer(lower: lower) } } label: {
            HStack(spacing: 10) {
                Poster(title: title, size: "w154").frame(width: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title.title).font(.system(.subheadline, design: .serif, weight: .semibold)).lineLimit(textSize.isAccessibilitySize ? nil : 3)
                    Text([title.year, "#\(place(of: title))"].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(theme.muted)
                }
                Spacer(minLength: 0)
            }
            .multilineTextAlignment(.leading)
            .padding(8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .background(theme.background, in: .rect(cornerRadius: 12))
            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(theme.muted.opacity(0.4)) }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("I prefer \(title.title)")
    }
}
