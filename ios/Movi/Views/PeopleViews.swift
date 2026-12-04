import ContactsUI
import MessageUI
import MoviCore
import SwiftUI

/// Follow, Following, Requested…
struct FollowButton: View {
    let person: Person
    let theme: Theme
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var isBusy = false
    @State private var isLeaving = false

    var body: some View {
        let isFollowing = social.following.contains(person.uid), isRequested = social.requested.contains(person.uid)
        let isBlocked = social.connections.blocked.contains(person.uid)
        let isOn = isFollowing || isRequested || isBlocked
        if person.uid != social.uid, social.state == .ready {
            Button {
                if isBlocked { act { await social.unblock(person) } }
                else if isFollowing && person.isPrivate { isLeaving = true }
                else if isOn { act { await social.unfollow(person) } }
                else { act { await social.follow(person) } }
            } label: {
                Text(isBlocked ? "Unblock" : isFollowing ? "Following" : isRequested ? "Requested" : social.connections.followers[person.uid] != nil ? "Follow back" : person.isPrivate ? "Request" : "Follow")
                    .font(.subheadline.bold())
                    .foregroundStyle(isOn ? theme.text : .white)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(isOn ? AnyShapeStyle(.quaternary) : AnyShapeStyle(theme.accent), in: .capsule)
                    .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .disabled(isBusy)
            .opacity(isBusy ? 0.5 : 1)
            .accessibilityHint(person.displayName)
            .confirmationDialog("Unfollow \(person.displayName)?", isPresented: $isLeaving, titleVisibility: .visible) {
                Button("Unfollow", role: .destructive) { act { await social.unfollow(person) } }
            } message: {
                Text("You'd need to ask again to see their rankings.")
            }
        }
    }

    private func act(_ action: @escaping () async -> String?) {
        isBusy = true
        // Or the keyboard covers what is said.
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        Task {
            if let said = await action() { withAnimation { ranker.notice = said } }
            isBusy = false
        }
    }
}

/// A person, which opens their profile.
struct PersonRow<Trailing: View>: View {
    let person: Person
    let theme: Theme
    var note: String?
    /// An award among the people you follow, explained on a tap.
    var badge: Awards.Badge?
    @ViewBuilder let trailing: Trailing

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                NavigationLink(value: person.uid) {
                    HStack(spacing: 12) {
                        Avatar(name: person.displayName, photo: person.photo)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(person.displayName)\(person.isPrivate ? Text(" \(Image(systemName: "lock.fill"))").font(.caption) : Text(""))").font(.headline)
                            Text("@\(person.username)").font(.caption).foregroundStyle(theme.muted)
                            if let note { Text(note).font(.caption).foregroundStyle(theme.muted) }
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(.rect)
                }
                .navigationLinkIndicatorVisibility(.hidden)
                .accessibilityLabel("\(person.displayName), @\(person.username)\(person.isPrivate ? ", private account" : "")\(note.map { ", \($0)" } ?? "")")
                // Beside the name, under the avatar's width.
                if let badge { BadgeChip(badge: badge, theme: theme).padding(.leading, 52) }
            }
            trailing
        }
        .listRowBackground(theme.surface)
    }
}

/// An award: tap it to see what it means.
struct BadgeChip: View {
    let badge: Awards.Badge
    let theme: Theme
    @State private var isShown = false

    var body: some View {
        Button { isShown = true } label: {
            Text("\(badge.emoji) \(badge.label)").font(.caption.bold()).foregroundStyle(theme.text).lineLimit(1)
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background(.quaternary, in: .capsule)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("Award: \(badge.label)")
        .accessibilityHint("Shows what it means.")
        .popover(isPresented: $isShown) {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(badge.emoji) \(badge.label)").font(.system(.headline, design: .serif, weight: .bold))
                Text(badge.tooltip).font(.subheadline)
                Text("An award among the people you follow.").font(.caption).foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 280, alignment: .leading)
            .padding()
            .presentationCompactAdaptation(.popover)
        }
    }
}

/// People waiting for approval, and people who followed since the last visit. Empty
/// until their cards are loaded, so whatever holds it has to load them.
extension Social.Suggested.Kind {
    var heading: String {
        switch self {
        case .back: "Follows you"
        case .friends: "Friends of friends"
        case .alike: "Follows the same people"
        case .taste: "Similar taste"
        case .fresh: "New on Movirank"
        }
    }
}

extension Social {
    /// Why someone is suggested, in a few words.
    func note(for item: Suggested) -> String {
        let names = item.via.compactMap { people[$0]?.displayName }.sorted()
        switch item.kind {
        case .back: return "Follows you"
        case .fresh:
            guard let joined = people[item.uid]?.joined else { return "" }
            let days = Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: joined), to: Calendar.current.startOfDay(for: .now)).day ?? 0
            return days < 1 ? "Joined today" : days == 1 ? "Joined yesterday" : "Joined \(days) days ago"
        case .taste: return "\(item.shared) shared \(item.shared == 1 ? "favorite" : "favorites")"
        case .alike:
            return switch names.count {
            case 0: ""
            case 1: "Follows \(names[0])"
            case 2: "Follows \(names[0]) and \(names[1]) too"
            default: "Follows \(names[0]) and \(names.count - 1) others you follow"
            }
        case .friends:
            return switch names.count {
            case 0: ""
            case 1: "Followed by \(names[0])"
            case 2: "Followed by \(names[0]) and \(names[1])"
            default: "Followed by \(names[0]) and \(names.count - 1) others"
            }
        }
    }
}

/// A few people to follow, at the top of the feed. ✕ stops suggesting someone.
struct SuggestedForYou: View {
    let theme: Theme
    let seeAll: () -> Void
    @Environment(Social.self) private var social

    var body: some View {
        let shown = social.feedSuggestions.compactMap { item in social.people[item.uid].map { (item: item, person: $0) } }
        if !shown.isEmpty {
            Text("Suggested for you").font(.system(.headline, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
                .listRowBackground(theme.background).listRowSeparator(.hidden)
            ForEach(shown, id: \.person.uid) { entry in
                PersonRow(person: entry.person, theme: theme, note: social.note(for: entry.item)) {
                    FollowButton(person: entry.person, theme: theme)
                    Button { withAnimation { social.hideSuggestion(entry.person.uid) } } label: {
                        Image(systemName: "xmark").font(.caption.bold()).foregroundStyle(theme.muted)
                            .frame(width: 32, height: 32).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Stop suggesting \(entry.person.displayName)")
                }
            }
            Button("See more people", action: seeAll).font(.subheadline.weight(.semibold)).foregroundStyle(theme.accentText)
                .listRowBackground(theme.surface)
        }
    }
}

struct NewConnections: View {
    let theme: Theme
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var busy: Set<String> = []

    var body: some View {
        let requests = social.connections.requests.sorted { ($0.value, $0.key) > ($1.value, $1.key) }.compactMap { social.people[$0.key] }
        let new = social.newFollowers.prefix(5).compactMap { social.people[$0] }
        Group {
            if !requests.isEmpty {
                heading("Follow requests")
                ForEach(requests) { person in
                    PersonRow(person: person, theme: theme) {
                        Button { act(person) { await social.approve(person) } } label: { Text("Approve").foregroundStyle(.white) }.buttonStyle(.borderedProminent)
                        Button("Decline") { act(person) { await social.decline(person) } }.buttonStyle(.bordered)
                    }
                    .font(.subheadline.bold()).controlSize(.small)
                    .disabled(busy.contains(person.uid))
                }
            }
            if !new.isEmpty {
                heading("New followers")
                ForEach(new) { person in
                    PersonRow(person: person, theme: theme) {
                        FollowButton(person: person, theme: theme)
                        Button { withAnimation { social.dismissFollower(person.uid) } } label: {
                            Image(systemName: "xmark").font(.caption.bold()).foregroundStyle(theme.muted)
                                .frame(width: 32, height: 32).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Dismiss \(person.displayName)")
                        .accessibilityHint("They still follow you.")
                    }
                }
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.system(.headline, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
            .listRowBackground(theme.background).listRowSeparator(.hidden)
    }

    private func act(_ person: Person, _ action: @escaping () async -> String) {
        busy.insert(person.uid)
        Task {
            let said = await action()
            withAnimation { ranker.notice = said }
            busy.remove(person.uid)
        }
    }
}

/// Search by name or username, invite, and people you may know.
struct FindPeople: View {
    let theme: Theme
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @State private var text = ""
    @State private var found: [Person]?
    @State private var failed = false
    @State private var isInviting = false

    var body: some View {
        List {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(theme.muted)
                TextField("Name or @username", text: $text)
                    .autocorrectionDisabled().textInputAutocapitalization(.never).submitLabel(.search)
                if !text.isEmpty {
                    Button("Clear", systemImage: "xmark.circle.fill") { text = "" }.labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(theme.muted)
                }
            }
            .listRowBackground(theme.surface)
            if let found {
                ForEach(found) { person in PersonRow(person: person, theme: theme) { FollowButton(person: person, theme: theme) } }
                if found.isEmpty {
                    Text(failed ? "Couldn't search. Check your connection." : "No one found. Check the spelling, or invite them.")
                        .foregroundStyle(theme.muted).listRowBackground(theme.background).listRowSeparator(.hidden)
                }
            } else {
                Button { isInviting = true } label: { Label("Invite friends", systemImage: "qrcode").foregroundStyle(theme.accentText) }
                    .listRowBackground(theme.surface)
                if social.suggestions != nil {
                    let shown = social.shownSuggestions
                    ForEach(Social.Suggested.Kind.allCases, id: \.self) { kind in
                        section(kind.heading, shown.filter { $0.kind == kind }.map { ($0.uid, kind == .back ? nil : social.note(for: $0)) })
                    }
                    if !shown.contains(where: { social.people[$0.uid] != nil }) {
                        Text("No suggestions yet. Search for friends, or invite them.")
                            .foregroundStyle(theme.muted).listRowBackground(theme.background).listRowSeparator(.hidden)
                    }
                } else {
                    ProgressView().frame(maxWidth: .infinity).listRowBackground(theme.background).listRowSeparator(.hidden)
                }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await social.loadSuggestions(store.library, force: true) }
        .task { await social.loadSuggestions(store.library) }
        .scrollDismissesKeyboard(.interactively)
        .sheet(isPresented: $isInviting) { if let me = social.me { InviteView(person: me) } }
        .task(id: text) {
            guard text.trimmingCharacters(in: .whitespaces).count >= 2 else { return found = nil }
            // Waits for a pause in typing.
            guard (try? await Task.sleep(for: .milliseconds(350))) != nil else { return }
            do {
                let people = try await social.search(text)
                guard !Task.isCancelled else { return }
                found = people
                failed = false
            } catch {
                guard !Task.isCancelled else { return }
                found = []
                failed = true
            }
        }
    }

    @ViewBuilder private func section(_ title: String, _ found: [(uid: String, note: String?)]) -> some View {
        let visible = found.compactMap { item in social.people[item.uid].map { (person: $0, note: item.note) } }
            .filter { !social.connections.blocked.contains($0.person.uid) }
        if !visible.isEmpty {
            Text(title).font(.system(.headline, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
                .listRowBackground(theme.background).listRowSeparator(.hidden)
            ForEach(visible, id: \.person.uid) { item in
                PersonRow(person: item.person, theme: theme, note: item.note) { FollowButton(person: item.person, theme: theme) }
            }
        }
    }
}

/// People you've blocked.
struct BlockedView: View {
    @Environment(Social.self) private var social
    @State private var problem: String?
    @State private var busy: Set<String> = []

    var body: some View {
        let blocked = social.connections.blocked
        List {
            Section {
                ForEach(blocked.compactMap { social.people[$0] }.sorted { $0.displayName < $1.displayName }) { person in
                    HStack(spacing: 12) {
                        Avatar(name: person.displayName, photo: person.photo)
                        VStack(alignment: .leading) {
                            Text(person.displayName)
                            Text("@\(person.username)").font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button("Unblock") {
                            busy.insert(person.uid)
                            Task {
                                let said = await social.unblock(person)
                                problem = social.connections.blocked.contains(person.uid) ? said : nil
                                busy.remove(person.uid)
                            }
                        }
                        .buttonStyle(.bordered).disabled(busy.contains(person.uid))
                    }
                }
                if blocked.isEmpty { Text("You haven't blocked anyone.").foregroundStyle(.secondary) }
                if let problem { Text(problem).foregroundStyle(.red) }
            } footer: {
                Text("They can't follow you or see your rankings while signed in, and aren't told.")
            }
        }
        .navigationTitle("Blocked people")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: blocked) { await social.load(blocked) }
    }
}

/// Tells Movi about an account.
struct ReportView: View {
    let person: Person
    /// The review being reported, when it's one.
    var post: String? = nil
    let onSent: () -> Void
    @Environment(Social.self) private var social
    @Environment(\.dismiss) private var dismiss
    @State private var reason: ReportReason
    @State private var details = ""
    @State private var problem: String?
    @State private var isBusy = false

    init(person: Person, post: String? = nil, onSent: @escaping () -> Void) {
        self.person = person
        self.post = post
        self.onSent = onSent
        _reason = State(initialValue: post == nil ? .name : .review)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("What's wrong?") {
                    Picker("What's wrong?", selection: $reason) { ForEach(ReportReason.offered(forReview: post != nil)) { Text($0.text).tag($0) } }
                        .pickerStyle(.inline).labelsHidden()
                }
                Section("Anything else? (optional)") { TextField("Details", text: $details, axis: .vertical).lineLimit(3...8) }
                if let problem { Section { Text(problem).foregroundStyle(.red) } }
                Section {} footer: { Text("They aren't told. You can also block them.") }
            }
            .disabled(isBusy)
            .navigationTitle("Report \(person.displayName)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Send") {
                        isBusy = true
                        Task {
                            problem = await social.report(person, reason, details: details, post: post)
                            isBusy = false
                            if problem == nil { dismiss(); onSent() }
                        }
                    }
                    .disabled(isBusy)
                }
            }
        }
        .interactiveDismissDisabled(isBusy)
    }
}

/// Someone's followers, or whom they follow.
struct FollowList: Hashable {
    let uid: String
    let side: FollowSide
}

struct FollowListView: View {
    let list: FollowList
    @Environment(Social.self) private var social
    @Environment(Ranker.self) private var ranker
    @State private var uids: [String]?
    @State private var isHidden = false
    @State private var failed = false

    var body: some View {
        let theme = Theme.of(ranker.kind)
        let people = (uids ?? []).compactMap { social.people[$0] }.sorted { ($0.displayName.lowercased(), $0.uid) < ($1.displayName.lowercased(), $1.uid) }
        List(people) { person in PersonRow(person: person, theme: theme) { FollowButton(person: person, theme: theme) } }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .navigationTitle(list.side == .followers ? "Followers" : "Following")
            .navigationBarTitleDisplayMode(.inline)
            .overlay {
                if isHidden {
                    ContentUnavailableView("Only approved followers can see this", systemImage: "lock")
                } else if failed {
                    ContentUnavailableView("Couldn't load", systemImage: "wifi.slash", description: Text("Check your connection and try again."))
                } else if uids == nil {
                    ProgressView()
                } else if people.isEmpty {
                    ContentUnavailableView("Nobody yet", systemImage: "person.2")
                }
            }
            .noticeBar()
            .task { await load() }
            .refreshable { await load() }
    }

    private func load() async {
        do {
            let found = try await social.follows(of: list.uid, list.side)
            isHidden = found == nil
            failed = false
            await social.load(found ?? [])
            uids = found ?? []
        } catch { failed = uids == nil }
    }
}

/// Your link and its QR code.
struct InviteView: View {
    let person: Person
    @Environment(\.dismiss) private var dismiss
    @State private var isPickingContacts = false

    private var link: URL { URL(string: "https://movirank.com/u/\(person.username)")! }

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                Text("They'll see your profile with a Follow button.").foregroundStyle(.secondary).multilineTextAlignment(.center)
                if let code = Self.code(link.absoluteString) {
                    Image(uiImage: code).interpolation(.none).resizable().scaledToFit().frame(maxWidth: 240)
                        .padding(16).background(.white, in: .rect(cornerRadius: 16))
                        .accessibilityLabel("QR code for your link")
                }
                Text(link.absoluteString.replacingOccurrences(of: "https://", with: "")).font(.headline).textSelection(.enabled)
                ShareLink(item: link, message: Text("Follow me on Movirank: @\(person.username)")) {
                    Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large)
                Button { isPickingContacts = true } label: {
                    Label("Invite from Contacts", systemImage: "person.crop.circle.badge.plus").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered).controlSize(.large)
                .background(ContactInviter(isPresented: $isPickingContacts,
                                            message: "Follow me on Movirank, where I rank the movies and shows I've seen: \(link.absoluteString)"))
                Text("Pick people to text your link to. Movirank doesn't see or keep your contacts.")
                    .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                Spacer()
            }
            .padding()
            .navigationTitle("Invite friends")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
        .presentationDetents([.large])
    }

    static func code(_ text: String) -> UIImage? {
        guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(Data(text.utf8), forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let image = filter.outputImage, let drawn = CIContext().createCGImage(image, from: image.extent) else { return nil }
        return UIImage(cgImage: drawn)
    }
}

/// Picks people from Contacts, then writes them a text with your link to send.
/// The picker runs outside the app, which sees only the numbers picked, and those
/// go only into a message the person sends themself. Without Messages (an iPad,
/// or the simulator), the share sheet offers the same message.
struct ContactInviter: UIViewControllerRepresentable {
    @Binding var isPresented: Bool
    let message: String

    func makeUIViewController(context: Context) -> UIViewController { UIViewController() }

    func updateUIViewController(_ host: UIViewController, context: Context) {
        context.coordinator.parent = self
        guard isPresented, !context.coordinator.isShowing else { return }
        context.coordinator.isShowing = true
        let picker = CNContactPickerViewController()
        picker.delegate = context.coordinator
        picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        context.coordinator.host = host
        host.present(picker, animated: true)
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    @MainActor final class Coordinator: NSObject, @preconcurrency CNContactPickerDelegate, @preconcurrency MFMessageComposeViewControllerDelegate {
        var parent: ContactInviter
        weak var host: UIViewController?
        var isShowing = false

        init(parent: ContactInviter) { self.parent = parent }

        func contactPickerDidCancel(_ picker: CNContactPickerViewController) { finish() }

        // Choosing several at once, with a Done button.
        func contactPicker(_ picker: CNContactPickerViewController, didSelect contacts: [CNContact]) {
            let numbers = contacts.compactMap { contact in
                (contact.phoneNumbers.first { $0.label == CNLabelPhoneNumberMobile || $0.label == CNLabelPhoneNumberiPhone } ?? contact.phoneNumbers.first)?.value.stringValue
            }
            // The picker closes itself; write once it has gone.
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(600))
                self.write(to: numbers)
            }
        }

        private func write(to numbers: [String]) {
            guard let host, !numbers.isEmpty else { return finish() }
            if MFMessageComposeViewController.canSendText() {
                let compose = MFMessageComposeViewController()
                compose.messageComposeDelegate = self
                compose.recipients = numbers
                compose.body = parent.message
                host.present(compose, animated: true)
            } else {
                let share = UIActivityViewController(activityItems: [parent.message], applicationActivities: nil)
                share.completionWithItemsHandler = { [weak self] _, _, _, _ in self?.finish() }
                share.popoverPresentationController?.sourceView = host.view
                host.present(share, animated: true)
            }
        }

        func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
            controller.dismiss(animated: true)
            finish()
        }

        private func finish() {
            isShowing = false
            parent.isPresented = false
        }
    }
}
