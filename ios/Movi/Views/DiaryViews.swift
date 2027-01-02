import MoviCore
import SwiftUI

/// "Dec 5, 2026", from a stored day.
/// Days are kept in this calendar, whichever one the phone shows.
private let stored = Date.FormatStyle(calendar: .stored)

private func shown(_ day: String) -> String {
    dateOf(day)?.formatted(stored.month(.abbreviated).day().year()) ?? day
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
    /// Watches it already has, when that isn't on the screen behind.
    var earlier: [DiaryEntry] = []
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date.now
    @State private var rewatch = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Watched", selection: $date, in: (dateOf("1888-01-01") ?? .distantPast)...Date.now, displayedComponents: .date)
                    Toggle("Seen it before", isOn: $rewatch)
                } footer: {
                    if let last = earlier.first {
                        Text("In your diary already: \(shown(last.day))\(earlier.count > 1 ? " and \(earlier.count - 1) more" : "").")
                    }
                }
                if case .existing(let entry) = editing {
                    Section {
                        Button("Remove from diary", role: .destructive) { run { await ranker.takeOut(entry) ?? "Taken out of your diary" } }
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

/// From the notice after ranking: the watch just added, to change or take out, or a new one.
struct NotedWatch: View {
    let note: DiaryNote
    @Environment(Social.self) private var social
    @Environment(\.dismiss) private var dismiss
    @State private var failed = false

    var body: some View {
        if let entry = note.entry {
            LogWatch(title: note.title, kind: note.kind, editing: .existing(entry))
        } else if let diary = social.diary {
            LogWatch(title: note.title, kind: note.kind, editing: .new(rewatch: seenBefore(diary, title: note.title.id, isTV: note.kind == .tv)),
                     earlier: watchesOf(diary, title: note.title.id, isTV: note.kind == .tv))
        } else {
            // Whether it was watched before takes the diary to know.
            NavigationStack {
                Group {
                    if failed { LoadFailed(title: "Couldn’t load your diary") { await load() } } else { ProgressView() }
                }
                .navigationTitle(note.title.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            }
            .task { await load() }
        }
    }

    private func load() async {
        await social.loadDiary()
        failed = social.diary == nil
    }
}

/// Everything someone has logged: a calendar for each month, and each year in full.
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
    @State private var byYear = false
    /// The month looked at, once it's been changed.
    @State private var chosen: String?
    /// The one day of it shown.
    @State private var day: String?
    @State private var addsLately = false

    private static let dayShown = "the day shown"

    private var isMe: Bool { uid == social.uid }
    private var entries: [DiaryEntry]? { isMe ? social.diary : theirs }
    private var theme: Theme { .of(ranker.kind) }
    private var today: String { dayOf(.now) }
    private var thisMonth: String { String(today.prefix(7)) }

    var body: some View {
        ScrollViewReader { screen in
            List {
                if entries != nil && failed {
                    Label("Couldn’t refresh. Pull down to try again.", systemImage: "wifi.slash").font(.footnote).foregroundStyle(theme.muted)
                        .listRowBackground(theme.background)
                }
                if let entries { content(entries) }
            }
            // What was watched that day is below the calendar, out of sight on most phones.
            .onChange(of: day) { if day != nil { withAnimation { screen.scrollTo(Self.dayShown, anchor: .center) } } }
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
        .sheet(isPresented: $addsLately) { RankedLatelyView() }
    }

    @ViewBuilder private func content(_ entries: [DiaryEntry]) -> some View {
        let months = diaryMonths(entries)
        // Mine opens on this month; someone else's on the last one with something in it.
        let month = chosen ?? (isMe ? thisMonth : months.first?.month ?? thisMonth), year = String(month.prefix(4))
        let inMonth = months.first { $0.month == month }?.entries ?? []
        let dayShown = day.flatMap { day in inMonth.contains { $0.day == day } ? day : nil }
        Section {
            VStack(spacing: 10) {
                if entries.isEmpty {
                    Text(isMe ? "Nothing logged yet. Rank a new movie, or log a watch from any title’s page." : "Nothing logged yet.")
                        .font(.subheadline).foregroundStyle(theme.muted).multilineTextAlignment(.center)
                }
                Picker("Show", selection: $byYear.animation()) {
                    Text("Month").tag(false)
                    Text("Year").tag(true)
                }
                .pickerStyle(.segmented)
                steps(entries, months: months.map(\.month), month: month, year: year)
                if byYear {
                    yearView(entries, year: year)
                } else {
                    DiaryCalendar(month: month, entries: inMonth, today: today, theme: theme, day: Binding { dayShown } set: { day = $0 })
                }
                if isMe {
                    Button("Add movies you ranked this past week", systemImage: "calendar.badge.plus") { addsLately = true }
                        .font(.subheadline).buttonStyle(.bordered).tint(theme.accent)
                }
            }
            .listRowBackground(theme.background).listRowSeparator(.hidden)
        }
        if byYear {
            let shown = months.filter { $0.month.hasPrefix(year + "-") }
            if shown.isEmpty && !entries.isEmpty { nothing(in: year) }
            ForEach(shown, id: \.month) { section(name($0.month), $0.entries) }
        } else if let dayShown {
            section(shown(dayShown), inMonth.filter { $0.day == dayShown }, showsAll: true)
        } else if !inMonth.isEmpty {
            section(name(month), inMonth)
        } else if !entries.isEmpty {
            nothing(in: name(month))
        }
        if isMe { setting }
    }

    private func name(_ month: String) -> String { dateOf(month + "-01")?.formatted(stored.month(.wide).year()) ?? month }

    private func nothing(in when: String) -> some View {
        Text("Nothing logged in \(when).").font(.subheadline).foregroundStyle(theme.muted)
            .frame(maxWidth: .infinity).listRowBackground(theme.background).listRowSeparator(.hidden)
    }

    private func section(_ name: String, _ entries: [DiaryEntry], showsAll: Bool = false) -> some View {
        Section {
            ForEach(entries) { entry in row(entry).id(showsAll && entry.id == entries.first?.id ? Self.dayShown : entry.id) }
        } header: {
            HStack {
                Text(name).font(.subheadline.bold()).foregroundStyle(theme.text)
                if showsAll {
                    Spacer()
                    Button("Show the whole month") { withAnimation { day = nil } }.font(.footnote).foregroundStyle(theme.accentText)
                }
            }
        }
        .listRowBackground(theme.background)
    }

    /// Back and forward, by a month or a year.
    private func steps(_ entries: [DiaryEntry], months: [String], month: String, year: String) -> some View {
        // One with nothing in it isn't listed.
        let years = diaryYears(entries, today: today), before = years.first { $0 < year }, after = years.last { $0 > year }
        let earlier = byYear ? before.map { $0 + "-12" } : month > (months.last ?? thisMonth) ? monthAfter(month, -1) : nil
        let later = byYear ? after.map { min($0 + "-12", thisMonth) } : month < thisMonth ? monthAfter(month, 1) : nil
        let what = byYear ? "year" : "month"
        func step(_ label: String, _ image: String, _ to: String?) -> some View {
            Button { show(to ?? month) } label: {
                Image(systemName: image).font(.body.bold()).foregroundStyle(theme.accentText).frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.borderless).disabled(to == nil).opacity(to == nil ? 0.3 : 1)
            .accessibilityLabel(label)
        }
        return HStack {
            step("Earlier \(what)", "chevron.left", earlier)
            Text(byYear ? year : name(month)).font(.headline).multilineTextAlignment(.center).frame(maxWidth: .infinity).accessibilityAddTraits(.isHeader)
            step("Later \(what)", "chevron.right", later)
        }
    }

    private func show(_ month: String) {
        withAnimation { (chosen, day) = (month, nil) }
    }

    private func yearView(_ entries: [DiaryEntry], year: String) -> some View {
        VStack(spacing: 10) {
            Text(YearTotals(entries, year: year).line).font(.subheadline).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                ForEach(0..<12, id: \.self) { n in
                    let month = monthAfter(year + "-01", n), count = entries.count { $0.day.hasPrefix(month) }
                    Button {
                        show(month)
                        withAnimation { byYear = false }
                    } label: {
                        VStack(spacing: 2) {
                            Text(dateOf(month + "-01")?.formatted(stored.month(.abbreviated)) ?? month).font(.caption)
                            Text(count == 0 ? "–" : "\(count)").font(.subheadline.bold())
                        }
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .foregroundStyle(count == 0 ? theme.muted : theme.text)
                        .background(theme.surface, in: .rect(cornerRadius: 8))
                    }
                    .buttonStyle(.borderless).disabled(count == 0)
                    .accessibilityLabel("\(name(month)): \(count)")
                }
            }
        }
    }

    private var setting: some View {
        Section {
            Toggle(isOn: Binding { ranker.fill.choice(uid) != .off } set: { ranker.fill.choose($0 ? .on : .off, for: uid) }) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Add new movies when I rank them").font(.subheadline.bold())
                    Text("For the day you rank them, on this phone. From the third in a day, you’re asked instead. Anyone who can see your lists can see your diary.")
                        .font(.caption).foregroundStyle(theme.muted)
                }
            }
            .tint(theme.accent)
            .listRowBackground(theme.background)
        }
    }

    private func row(_ entry: DiaryEntry) -> some View {
        let kind: MediaKind = entry.isTV ? .tv : .movies
        return Button { opened = TitleRef(title: entry.title, kind: kind, isWhole: false) } label: {
            HStack(spacing: 12) {
                VStack(spacing: 0) {
                    Text(dateOf(entry.day)?.formatted(stored.day()) ?? "").font(.system(.title3, design: .serif, weight: .bold)).fixedSize()
                    Text(dateOf(entry.day)?.formatted(stored.weekday(.abbreviated)) ?? "").font(.caption2).foregroundStyle(theme.muted).fixedSize()
                }
                .frame(minWidth: 36)
                Poster(title: entry.title, size: "w154").frame(width: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.title.title).font(.system(.body, design: .serif, weight: .semibold)).lineLimit(2)
                    Text(watchFacts(entry))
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
                    Task { if let problem = await ranker.takeOut(entry) { withAnimation { ranker.notice = problem } } }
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

/// A month of posters. Tapping a day shows only what was watched on it.
private struct DiaryCalendar: View {
    let month: String
    let entries: [DiaryEntry]
    let today: String
    let theme: Theme
    @Binding var day: String?

    private let first = Calendar.current.firstWeekday - 1
    private var weekdays: [(short: String, full: String)] {
        let calendar = Calendar.current
        return (0..<7).map { (calendar.shortStandaloneWeekdaySymbols[($0 + first) % 7], calendar.standaloneWeekdaySymbols[($0 + first) % 7]) }
    }

    var body: some View {
        let byDay = Dictionary(grouping: entries, by: \.day)
        Grid(horizontalSpacing: 4, verticalSpacing: 4) {
            GridRow {
                ForEach(weekdays, id: \.full) { name in
                    Text(name.short).font(.caption2).foregroundStyle(theme.muted).lineLimit(1).minimumScaleFactor(0.6).accessibilityHidden(true)
                }
            }
            ForEach(Array(monthWeeks(month, firstWeekday: first).enumerated()), id: \.offset) { _, week in
                GridRow {
                    ForEach(Array(week.enumerated()), id: \.offset) { _, day in
                        if let day { cell(day, byDay[day] ?? []) } else { Color.clear.aspectRatio(2 / 3, contentMode: .fit) }
                    }
                }
            }
        }
        // The days are as wide as the screen allows, whatever the text size.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    @ViewBuilder private func cell(_ date: String, _ watched: [DiaryEntry]) -> some View {
        let number = Text("\(Int(date.suffix(2)) ?? 0)").font(.caption2.bold())
        if let top = watched.first(where: { $0.title.poster != nil }) ?? watched.first {
            Button { withAnimation { day = day == date ? nil : date } } label: {
                Poster(title: top.title, size: "w154")
                    .overlay(alignment: .topLeading) { badge(number).padding(2) }
                    .overlay(alignment: .bottomTrailing) { if watched.count > 1 { badge(Text("\(watched.count)").font(.caption2.bold())).padding(2) } }
                    .overlay { frame(date) }
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("\(shown(date)): \(watched.map(\.title.title).formatted(.list(type: .and, width: .narrow)))")
            .accessibilityAddTraits(day == date ? .isSelected : [])
        } else {
            RoundedRectangle(cornerRadius: 6).fill(theme.surface).aspectRatio(2 / 3, contentMode: .fit)
                .overlay(alignment: .topLeading) { number.foregroundStyle(theme.muted).padding(5) }
                .overlay { frame(date) }
                .accessibilityHidden(true)
        }
    }

    private func badge(_ text: Text) -> some View {
        text.foregroundStyle(.white).padding(.horizontal, 4).padding(.vertical, 1).background(.black.opacity(0.72), in: .rect(cornerRadius: 4))
    }

    @ViewBuilder private func frame(_ date: String) -> some View {
        if day == date { RoundedRectangle(cornerRadius: 6).strokeBorder(theme.accentText, lineWidth: 3) }
        else if date == today { RoundedRectangle(cornerRadius: 6).strokeBorder(theme.accent, lineWidth: 2) }
    }
}

/// Movies ranked in the past week that aren't in the diary, each with the day it was
/// probably ranked, to add or leave out one by one.
private struct RankedLatelyView: View {
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @Environment(LibraryStore.self) private var store
    @Environment(Account.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var copies: [RankedCopy]?
    @State private var failed = false
    /// Changed here.
    @State private var days: [TitleID: Date] = [:]
    @State private var problem: String?

    private var theme: Theme { .of(.movies) }

    var body: some View {
        let ranked = store.ranked(.movies)
        let found = rankedLately(ranked.map(\.id), copies: copies ?? [], entries: social.diary ?? [], leftOut: social.uid.map(ranker.fill.leftOut) ?? [], today: dayOf(.now))
        NavigationStack {
            List {
                if let problem { Text(problem).font(.footnote).foregroundStyle(Theme.problem) }
                if !found.isEmpty {
                    Section {
                        ForEach(found) { item in
                            if let title = ranked.first(where: { $0.id == item.id }) { row(title, guess: item.day) }
                        }
                    } header: {
                        Text("The days are our best guess. Change any that are off.").font(.footnote).foregroundStyle(theme.muted).textCase(nil)
                    }
                    .listRowBackground(theme.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .overlay {
                if copies == nil {
                    if failed { LoadFailed(title: "Couldn’t load your recent rankings") { await load() } } else { ProgressView() }
                } else if found.isEmpty {
                    ContentUnavailableView("Nothing more from the past week to add", systemImage: "calendar")
                }
            }
            .navigationTitle("Ranked this past week")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .tint(theme.accent)
        .announces(problem)
        .task { if copies == nil { await load() } }
    }

    private func row(_ title: Title, guess: String) -> some View {
        let date = Binding { days[title.id] ?? dateOf(guess) ?? .now } set: { days[title.id] = $0 }
        return HStack(alignment: .top, spacing: 12) {
            Poster(title: title, size: "w154").frame(width: 44)
            VStack(alignment: .leading, spacing: 8) {
                Text(title.title).font(.system(.body, design: .serif, weight: .semibold))
                DatePicker("Day you watched \(title.title)", selection: date, in: (dateOf("1888-01-01") ?? .distantPast)...Date.now, displayedComponents: .date)
                    .labelsHidden()
                HStack {
                    Button { add(title, day: dayOf(date.wrappedValue)) } label: { Text("Add").foregroundStyle(.white) }.prominent(theme).accessibilityLabel("Add \(title.title)")
                    Button("Leave out") { if let uid = social.uid { withAnimation { ranker.fill.leaveOut(title.id, for: uid) } } }
                        .buttonStyle(.bordered).accessibilityLabel("Leave out \(title.title)")
                }
                .font(.subheadline)
            }
        }
        .padding(.vertical, 4)
    }

    /// Goes from the list at once, and comes back with why if it couldn't be saved.
    private func add(_ title: Title, day: String) {
        Task {
            let said = await social.logWatch(title, isTV: false, day: day, rewatch: false)
            withAnimation { problem = said }
            if said == nil { announce("Added to your diary") }
        }
    }

    private func load() async {
        failed = false
        do { copies = try await account.rankedCopies() } catch is CancellationError {} catch { failed = true }
    }
}
