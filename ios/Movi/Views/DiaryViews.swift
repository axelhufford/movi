import MoviCore
import SwiftUI

/// "Dec 5, 2026", from a stored day.
private func shown(_ day: String) -> String {
    dateOf(day)?.formatted(.dateTime.month(.abbreviated).day().year()) ?? day
}

/// On a title's page: when you watched it, and a way to add another.
struct TitleDiary: View {
    let title: Title
    let kind: MediaKind
    @Environment(Social.self) private var social
    @State private var editing: LogWatch.Editing?
    @State private var isLoading = false

    private var theme: Theme { .of(kind) }

    var body: some View {
        let watches = watchesOf(social.diary ?? [], title: title.id, isTV: kind == .tv)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Diary").font(.headline).accessibilityAddTraits(.isHeader)
                Spacer()
                Button("Log a watch", systemImage: "calendar.badge.plus") {
                    editing = .new(rewatch: seenBefore(social.diary ?? [], title: title.id, isTV: kind == .tv))
                }
                .font(.subheadline.bold())
                // Whether it was watched before takes the diary to know.
                .disabled(social.diary == nil && (isLoading || !social.diaryFailed))
            }
            if social.diary == nil && social.diaryFailed && !isLoading {
                Text("Couldn’t load your diary. Check your connection and try again.").font(.subheadline).foregroundStyle(theme.muted)
                Button("Try again") { Task { await load() } }.font(.subheadline).buttonStyle(.bordered)
            } else if social.diary == nil {
                ProgressView()
            } else if watches.isEmpty {
                Text("Keep track of when you watched it.").font(.subheadline).foregroundStyle(theme.muted)
            }
            ForEach(watches.prefix(5)) { entry in
                Button { editing = .existing(entry) } label: {
                    HStack {
                        Text(shown(entry.day))
                        if entry.rewatch { Text("Rewatch").font(.caption.bold()).foregroundStyle(theme.muted) }
                        Spacer()
                        Image(systemName: "pencil").foregroundStyle(theme.muted).imageScale(.small)
                    }
                    .font(.subheadline)
                    .tapArea(0, 4)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Watched \(shown(entry.day))\(entry.rewatch ? ", rewatch" : "")")
                .accessibilityHint("Change or remove")
            }
            if watches.count > 5 { Text("and \(watches.count - 5) more").font(.caption).foregroundStyle(theme.muted) }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface, in: .rect(cornerRadius: 14))
        .task(id: social.state) { if social.diary == nil { await load() } }
        .sheet(item: $editing) { LogWatch(title: title, kind: kind, editing: $0).presentationDetents([.medium, .large]) }
    }

    private func load() async {
        isLoading = true
        await social.loadDiary()
        isLoading = false
    }
}

/// Adding a watch, or changing one.
struct LogWatch: View {
    enum Editing: Identifiable {
        case new(rewatch: Bool)
        case existing(DiaryEntry)
        var id: String {
            switch self {
            case .new: "new"
            case .existing(let entry): entry.id
            }
        }
    }

    let title: Title
    let kind: MediaKind
    let editing: Editing
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date.now
    @State private var rewatch = false

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Watched", selection: $date, in: (dateOf("1888-01-01") ?? .distantPast)...Date.now, displayedComponents: .date)
                Toggle("Seen it before", isOn: $rewatch)
                if case .existing(let entry) = editing {
                    Section {
                        Button("Remove from diary", role: .destructive) { run { await social.deleteWatch(entry) ?? "Taken out of your diary" } }
                            .foregroundStyle(Theme.problem)
                    }
                }
            }
            .navigationTitle(title.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).bold() }
            }
        }
        .tint(Theme.of(kind).accent)
        .keepsOpen()
        .onAppear {
            switch editing {
            case .new(let seen): rewatch = seen
            case .existing(let entry):
                date = dateOf(entry.day) ?? .now
                rewatch = entry.rewatch
            }
        }
    }

    private func save() {
        let day = dayOf(date)
        switch editing {
        case .new: run { await social.logWatch(title, isTV: kind == .tv, day: day, rewatch: rewatch) ?? "Added to your diary" }
        case .existing(let entry): run { await social.changeWatch(entry, day: day, rewatch: rewatch) ?? "Diary updated" }
        }
    }

    /// Closes at once; the diary shows the change straight away, and the notice says
    /// if it didn't go through.
    private func run(_ action: @escaping () async -> String) {
        dismiss()
        Task {
            let said = await action()
            withAnimation { ranker.notice = said }
        }
    }
}

/// Everything someone has logged, by month.
struct DiaryView: View {
    let uid: String
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var theirs: [DiaryEntry]?
    @State private var failed = false
    /// They went private, or blocked this account.
    @State private var isHidden = false
    @State private var loaded = Loaded<Social.Standing>()
    @State private var editing: DiaryEntry?
    /// Its own destination, so rows open wherever the diary was pushed from.
    @State private var opened: TitleRef?

    private var isMe: Bool { uid == social.uid }
    private var entries: [DiaryEntry]? { isMe ? social.diary : theirs }
    private var theme: Theme { .of(ranker.kind) }

    var body: some View {
        List {
            if entries != nil && failed {
                Label("Couldn’t refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                    .listRowBackground(theme.background)
            }
            if let entries {
                ForEach(diaryMonths(entries), id: \.month) { month in
                    Section {
                        ForEach(month.entries) { entry in row(entry) }
                    } header: {
                        Text(dateOf(month.month + "-01")?.formatted(.dateTime.month(.wide).year()) ?? month.month)
                            .font(.subheadline.bold()).foregroundStyle(theme.text)
                    }
                    .listRowBackground(theme.background)
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { theme.background.ignoresSafeArea(.all) }
        .foregroundStyle(theme.text)
        .navigationTitle(isMe ? "My Diary" : "Diary")
        .navigationBarTitleDisplayMode(.inline)
        .overlay {
            if isHidden {
                ContentUnavailableView("Only approved followers can see this", systemImage: "lock")
            } else if entries?.isEmpty == true {
                ContentUnavailableView("Nothing logged yet", systemImage: "calendar",
                                       description: Text(isMe ? "Log a watch from any title’s page, or right after ranking it." : "Watches they log will show here."))
            } else if entries == nil {
                if failed {
                    LoadFailed(title: "Couldn’t load the diary") { await load() }
                } else {
                    ProgressView()
                }
            }
        }
        .navigationDestination(item: $opened) { TitlePage(ref: $0) }
        .noticeBar()
        // Again once the account is ready: until then its own diary can't be asked for.
        .task(id: isMe ? social.state : .ready) { if entries == nil || !loaded.isFresh(social.standing(with: uid)) { await load() } }
        .refreshable { await load() }
        .sheet(item: $editing) { entry in
            LogWatch(title: entry.title, kind: entry.isTV ? .tv : .movies, editing: .existing(entry)).presentationDetents([.medium, .large])
        }
    }

    private func row(_ entry: DiaryEntry) -> some View {
        let kind: MediaKind = entry.isTV ? .tv : .movies
        return Button { opened = TitleRef(title: entry.title, kind: kind, isWhole: false) } label: {
            HStack(spacing: 12) {
                VStack(spacing: 0) {
                    Text(dateOf(entry.day)?.formatted(.dateTime.day()) ?? "").font(.system(.title3, design: .serif, weight: .bold)).fixedSize()
                    Text(dateOf(entry.day)?.formatted(.dateTime.weekday(.abbreviated)) ?? "").font(.caption2).foregroundStyle(theme.muted).fixedSize()
                }
                .frame(minWidth: 36)
                Poster(title: entry.title, size: "w154").frame(width: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.title.title).font(.system(.body, design: .serif, weight: .semibold)).lineLimit(2)
                    Text([entry.title.year, entry.isTV ? "TV" : "", entry.rewatch ? "Rewatch" : ""].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(theme.muted)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(theme.muted)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(entry.title.title), watched \(shown(entry.day))\(entry.rewatch ? ", rewatch" : "")")
        .swipeActions {
            if isMe {
                Button("Remove", systemImage: "trash", role: .destructive) {
                    Task { if let problem = await social.deleteWatch(entry) { withAnimation { ranker.notice = problem } } }
                }
                Button("Change", systemImage: "pencil") { editing = entry }.tint(theme.accent)
            }
        }
    }

    private func load() async {
        let standing = social.standing(with: uid)
        loaded.forget()
        failed = false
        if isMe {
            await social.loadDiary()
            failed = social.diaryFailed || (social.diary == nil && social.state == .failed)
            if social.diary == nil { return }
        } else {
            do {
                theirs = try await social.diary(of: uid)
                isHidden = false
            } catch is CancellationError { return } catch SocialError.refused { (theirs, isHidden) = (nil, true) } catch { failed = true }
        }
        if !failed { loaded.note(standing) }
    }
}
