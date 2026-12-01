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
        if person.uid != social.uid, social.state == .ready, !isBlocked {
            Button {
                if isFollowing && person.isPrivate { isLeaving = true } else { act(isFollowing || isRequested) }
            } label: {
                Text(isFollowing ? "Following" : isRequested ? "Requested" : social.connections.followers[person.uid] != nil ? "Follow back" : person.isPrivate ? "Request" : "Follow")
                    .font(.subheadline.bold())
                    .foregroundStyle(isFollowing || isRequested ? theme.text : .white)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(isFollowing || isRequested ? AnyShapeStyle(.quaternary) : AnyShapeStyle(theme.accent), in: .capsule)
                    .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .disabled(isBusy)
            .opacity(isBusy ? 0.5 : 1)
            .accessibilityHint(person.displayName)
            .confirmationDialog("Unfollow \(person.displayName)?", isPresented: $isLeaving, titleVisibility: .visible) {
                Button("Unfollow", role: .destructive) { act(true) }
            } message: {
                Text("You'd need to ask again to see their rankings.")
            }
        }
    }

    private func act(_ isEnding: Bool) {
        isBusy = true
        // Or the keyboard covers what is said.
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        Task {
            let said = isEnding ? await social.unfollow(person) : await social.follow(person)
            if let said { withAnimation { ranker.notice = said } }
            isBusy = false
        }
    }
}

/// A person, which opens their profile.
struct PersonRow<Trailing: View>: View {
    let person: Person
    let theme: Theme
    @ViewBuilder let trailing: Trailing

    var body: some View {
        HStack(spacing: 12) {
            NavigationLink(value: person.uid) {
                HStack(spacing: 12) {
                    Avatar(name: person.displayName, photo: person.photo)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(person.displayName)\(person.isPrivate ? Text(" \(Image(systemName: "lock.fill"))").font(.caption) : Text(""))").font(.headline)
                        Text("@\(person.username)").font(.caption).foregroundStyle(theme.muted)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(.rect)
            }
            .navigationLinkIndicatorVisibility(.hidden)
            .accessibilityLabel("\(person.displayName), @\(person.username)\(person.isPrivate ? ", private account" : "")")
            trailing
        }
        .listRowBackground(theme.surface)
    }
}

/// People waiting for approval, and people who followed since the last visit. Empty
/// until their cards are loaded, so whatever holds it has to load them.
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
                ForEach(new) { person in PersonRow(person: person, theme: theme) { FollowButton(person: person, theme: theme) } }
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

/// Search by name or username, and invite.
struct FindPeople: View {
    let theme: Theme
    @Environment(Social.self) private var social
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
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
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
                ShareLink(item: link, message: Text("Follow me on Movi: @\(person.username)")) {
                    Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).controlSize(.large)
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
