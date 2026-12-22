import MoviCore
import Photos
import SwiftUI
import UniformTypeIdentifiers

/// A card of where a title ranks, to post or send.
struct ShareCardView: View {
    let item: ShareItem
    @Environment(Account.self) private var account
    @Environment(Social.self) private var social
    @Environment(LibraryStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var textSize
    @AppStorage("shareFormat") private var format = ShareCard.Format.feed
    @State private var posters: ShareCard.Posters?
    @State private var drawn: CardFile?
    @State private var said: String?
    @State private var isBusy = false

    /// Nil until the shape chosen has been drawn, so no button uses the other one.
    private var card: CardFile? { drawn?.format == format ? drawn : nil }
    private var theme: Theme { .of(item.isTV ? .tv : .movies) }
    private var link: URL {
        rankingsLink(username: social.me?.username ?? account.username, uid: account.uid, isPrivate: store.library.isPrivate, isTV: item.isTV)
    }
    private var caption: String { item.caption(name: name, link: link) }
    /// Nil rather than an email address.
    private var name: String? { social.me?.displayName }

    private struct Drawing: Equatable { let format: ShareCard.Format, name: String?, isLoaded: Bool, isComplete: Bool }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    Picker("Shape", selection: $format) { ForEach(ShareCard.Format.allCases) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented)
                    preview
                    if let posters, !posters.isComplete(for: item) {
                        Button("Some posters didn’t load. Try again", systemImage: "arrow.clockwise") { Task { await load() } }.font(.footnote)
                    }
                    buttons
                    note
                    Text(caption).font(.footnote).foregroundStyle(theme.muted).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12).background(theme.surface, in: .rect(cornerRadius: 12))
                }
                .padding()
            }
            .background { theme.background.ignoresSafeArea(.all) }
            .foregroundStyle(theme.text)
            .navigationTitle("Share your ranking")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .safeAreaInset(edge: .bottom) {
                if let said {
                    Text(said).font(.subheadline.bold()).foregroundStyle(.white).multilineTextAlignment(.center)
                        .padding(.horizontal, 18).padding(.vertical, 12).background(theme.fill, in: .capsule).padding(.horizontal).padding(.bottom, 8)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
        }
        .tint(theme.accent)
        .task { await load() }
        .task(id: Drawing(format: format, name: name, isLoaded: posters != nil, isComplete: posters?.isComplete(for: item) ?? false)) { await draw() }
        .task(id: said) {
            guard said != nil, (try? await Task.sleep(for: .seconds(4))) != nil else { return }
            withAnimation { said = nil }
        }
        .announces(said)
        .sensoryFeedback(.success, trigger: said) { $1 != nil }
    }

    private func load() async { posters = await ShareCard.Posters.load(for: item) }

    private func draw() async {
        guard let posters else { return }
        let format = format
        let image = await ShareCard(item, name: name, format: format, posters: posters).image()
        if !Task.isCancelled { drawn = CardFile(image: image, format: format, name: item.fileName) }
    }

    private var preview: some View {
        Group {
            if let card {
                Image(uiImage: card.image).resizable().scaledToFit()
                    .clipShape(.rect(cornerRadius: 14)).shadow(color: .black.opacity(0.2), radius: 12, y: 6)
                    .accessibilityLabel("Card: \(item.title.title), number \(item.rank) of \(item.total), score \(item.score.formatted(.number.precision(.fractionLength(1))))")
            } else {
                RoundedRectangle(cornerRadius: 14).fill(theme.surface).overlay { ProgressView("Building your card…") }
            }
        }
        .aspectRatio(format == .feed ? 4 / 5 : 9 / 16, contentMode: .fit)
        .frame(maxHeight: 440)
    }

    private var buttons: some View {
        VStack(spacing: 10) {
            if let card {
                ShareLink(item: card, message: Text(caption), preview: SharePreview(item.title.title, image: Image(uiImage: card.image))) {
                    Label("Share", systemImage: "square.and.arrow.up").foregroundStyle(.white).frame(maxWidth: .infinity)
                }
                .prominent(theme)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: textSize.isAccessibilitySize ? 280 : 150), spacing: 10)], spacing: 10) {
                if Instagram.isInstalled { choice("Instagram", "camera") { await openInstagram() } }
                choice("Save image", "square.and.arrow.down") { if await save() != nil { say("Saved to your photos") } }
                choice("Copy image", "photo.on.rectangle") {
                    UIPasteboard.general.image = card?.image
                    say("Image copied")
                }
                choice("Copy caption", "doc.on.doc") {
                    UIPasteboard.general.string = caption
                    say("Caption copied")
                }
                // For a Story's link sticker: a link in a caption can't be tapped there.
                choice("Copy link", "link") {
                    UIPasteboard.general.string = link.absoluteString
                    say("Link copied")
                }
            }
        }
        .controlSize(.large)
        .disabled(card == nil || isBusy)
    }

    private func choice(_ label: String, _ image: String, _ run: @escaping () async -> Void) -> some View {
        Button {
            isBusy = true
            Task { await run(); isBusy = false }
        } label: { Label(label, systemImage: image).frame(maxWidth: .infinity) }
        .buttonStyle(.bordered)
    }

    @ViewBuilder private var note: some View {
        if account.uid == nil {
            Text("Sign in to link people straight to your own list.").font(.footnote).foregroundStyle(theme.muted)
        } else if store.library.isPrivate {
            Text("Your account is private, so the caption links to movirank.com instead of your list.").font(.footnote).foregroundStyle(theme.muted)
        }
    }

    private func say(_ text: String) { withAnimation { said = text } }

    /// The saved photo's id, or nil after saying why not.
    private func save() async -> String? {
        guard let data = card?.image.jpegData(compressionQuality: 0.92) else { return nil }
        do { return try await PhotoSaver.save(data) } catch PhotoSaver.Problem.notAllowed {
            say("Allow Movirank to add photos in Settings")
        } catch {
            say("Couldn’t save the image")
        }
        return nil
    }

    /// Instagram takes a picture only from the photo library or the share sheet.
    private func openInstagram() async {
        guard let id = await save() else { return }
        UIPasteboard.general.string = caption
        say("Image saved and caption copied")
        try? await Task.sleep(for: .milliseconds(700))
        if !(await Instagram.open(photo: id)) { say("Couldn’t open Instagram. The image is in your photos.") }
    }
}

/// The card as a picture file, for the share sheet.
private struct CardFile: Transferable {
    let image: UIImage
    let format: ShareCard.Format
    let name: String

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .jpeg) { card in
            guard let data = card.image.jpegData(compressionQuality: 0.92) else { throw CocoaError(.fileWriteUnknown) }
            return data
        }
        .suggestedFileName { $0.name }
    }
}

enum Instagram {
    static var isInstalled: Bool { UIApplication.shared.canOpenURL(URL(string: "instagram://app")!) }

    /// Starts a post with a picture from the photo library.
    static func open(photo id: String) async -> Bool {
        var parts = URLComponents(string: "instagram://library")!
        parts.queryItems = [URLQueryItem(name: "LocalIdentifier", value: id)]
        guard let url = parts.url else { return false }
        return await UIApplication.shared.open(url)
    }
}

nonisolated enum PhotoSaver {
    enum Problem: Error { case notAllowed, failed }

    /// Asks only to add photos, not to see any.
    @concurrent static func save(_ data: Data) async throws -> String {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw Problem.notAllowed }
        let saved = Saved()
        try await PHPhotoLibrary.shared().performChanges {
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: .photo, data: data, options: nil)
            saved.id = request.placeholderForCreatedAsset?.localIdentifier
        }
        guard let id = saved.id else { throw Problem.failed }
        return id
    }

    /// Written in the change above, which is over before it is read.
    private final class Saved: @unchecked Sendable { var id: String? }
}
