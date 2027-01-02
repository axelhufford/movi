import MoviCore
import SwiftUI

/// What a ranking does to the diary, for as long as its message is there.
@Observable
final class DiaryNote: Identifiable {
    let title: Title
    let kind: MediaKind
    let step: DiaryStep
    /// The ranking, as the message says it.
    var said = ""
    /// The watch, once it's in.
    var entry: DiaryEntry?

    init(title: Title, kind: MediaKind, step: DiaryStep) { (self.title, self.kind, self.step) = (title, kind, step) }
}

/// Kept on this phone for each account: whether new movies go in the diary by themselves,
/// how many were ranked today, and the ones from the past week not to offer again.
@Observable
final class DiaryFill {
    @ObservationIgnored private let defaults: UserDefaults
    /// Goes up with each change, so what shows these is drawn again.
    private var changes = 0

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    /// All that's kept for an account.
    static func keys(_ uid: String) -> [String] { ["diaryFill-\(uid)", "diaryRanked-\(uid)", "diaryLeftOut-\(uid)"] }

    /// Nil before it was explained.
    func choice(_ uid: String) -> DiaryChoice? {
        _ = changes
        return defaults.string(forKey: "diaryFill-\(uid)").flatMap(DiaryChoice.init)
    }

    func choose(_ choice: DiaryChoice, for uid: String) {
        defaults.set(choice.rawValue, forKey: "diaryFill-\(uid)")
        changes += 1
    }

    /// Notes another new movie, and says how many there were before it today.
    func countNew(_ uid: String, day: String) -> Int {
        let before = ranked(uid, day: day)
        defaults.set(try? JSONEncoder().encode(RankedOn(day: day, count: before + 1)), forKey: "diaryRanked-\(uid)")
        return before
    }

    func ranked(_ uid: String, day: String) -> Int {
        rankedOn(defaults.data(forKey: "diaryRanked-\(uid)").flatMap { try? JSONDecoder().decode(RankedOn.self, from: $0) }, day)
    }

    func leftOut(_ uid: String) -> Set<String> {
        _ = changes
        return Set(defaults.stringArray(forKey: "diaryLeftOut-\(uid)") ?? [])
    }

    func leaveOut(_ id: TitleID, for uid: String) {
        let all = (defaults.stringArray(forKey: "diaryLeftOut-\(uid)") ?? []) + [id.description]
        defaults.set(Array(all.suffix(300)), forKey: "diaryLeftOut-\(uid)")
        changes += 1
    }
}

extension Ranker {
    /// What ranking this does to the diary. Nil without an account. `before` is how many
    /// were ranked, without this one.
    func newNote(_ title: Title, in kind: MediaKind, isNew: Bool, before: Int) -> DiaryNote? {
        guard let uid = social?.uid else { return nil }
        let day = dayOf(.now), today = isNew && kind == .movies ? fill.countNew(uid, day: day) : fill.ranked(uid, day: day)
        return DiaryNote(title: title, kind: kind, step: afterRanking(isNew: isNew, isTV: kind == .tv, before: before, today: today,
                                                                      choice: fill.choice(uid), isLogged: false))
    }

    /// Puts it in for today, unless the diary has it already. Shows at once, and the
    /// message says so if it didn't go through.
    func addToDiary(_ note: DiaryNote) async {
        guard let social, let uid = social.uid else { return }
        // Again each time: it may have been logged on another device.
        await social.loadDiary()
        guard social.uid == uid else { return }
        guard social.keepsDiary, !social.diaryFailed, let diary = social.diary else { return problem(note, "Couldn’t update your diary. Check your connection and try again.") }
        guard !seenBefore(diary, title: note.title.id, isTV: note.kind == .tv), let id = social.newWatchID() else { return }
        let entry = DiaryEntry(id: id, title: note.title, isTV: note.kind == .tv, day: dayOf(.now), rewatch: false, at: .now)
        note.entry = entry
        if self.note === note { say("\(note.said) Added to your diary for today.", about: note) }
        if let failed = await social.logWatch(note.title, isTV: entry.isTV, day: entry.day, rewatch: false, id: id) {
            note.entry = nil
            problem(note, failed)
        }
    }

    private func problem(_ note: DiaryNote, _ problem: String) {
        if self.note === note { say("\(note.said) \(problem)", about: note) }
        else { withAnimation { notice = "\(note.title.title) isn’t in your diary. \(problem)" } }
    }

    /// Explains what ranking a new movie does, unless this one is in the diary already, which
    /// isn't added. Next time, if that can't be seen or something else has been opened meanwhile.
    func explainDiary(_ note: DiaryNote) async {
        if social?.diary == nil { await social?.loadDiary() }
        guard self.note === note, matchup == nil, sharing == nil, reviewing == nil, logging == nil,
              let diary = social?.diary, !seenBefore(diary, title: note.title.id, isTV: note.kind == .tv) else { return }
        explaining = note
    }

    /// The answer to what was explained: nil leaves it for next time.
    func answerDiary(_ choice: DiaryChoice, for note: DiaryNote) {
        guard let uid = social?.uid else { return }
        fill.choose(choice, for: uid)
        if choice == .on { Task { await addToDiary(note) } }
    }

    /// Nil once it's out. The past week's list then doesn't offer it again.
    func takeOut(_ entry: DiaryEntry) async -> String? {
        guard let social, let uid = social.uid else { return Social.failed }
        if let problem = await social.deleteWatch(entry) { return problem }
        if !entry.isTV { fill.leaveOut(entry.title.id, for: uid) }
        return nil
    }

    /// Opens the watch just added, or a new one.
    func openDiary(_ note: DiaryNote) {
        withAnimation { notice = nil }
        logging = note
    }
}
