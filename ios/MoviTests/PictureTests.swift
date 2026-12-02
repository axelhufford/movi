import MoviCore
import SwiftUI
import Testing
import UIKit
@testable import Movi

/// Answers for "pictures.test" instead of the internet.
private nonisolated final class FakeServer: URLProtocol {
    private static let lock = NSLock()
    private nonisolated(unsafe) static var answers: [String: [Int]] = [:]
    private nonisolated(unsafe) static var asked: [String: Int] = [:]
    private nonisolated(unsafe) static var picture = Data()

    static func set(_ path: String, _ statuses: [Int], _ data: Data) { lock.withLock { answers[path] = statuses; asked[path] = 0; picture = data } }
    static func count(_ path: String) -> Int { lock.withLock { asked[path] ?? 0 } }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host() == "pictures.test" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let path = request.url!.path()
        let (status, data) = Self.lock.withLock {
            Self.asked[path, default: 0] += 1
            var left = Self.answers[path] ?? [404]
            let status = left.count > 1 ? left.removeFirst() : left[0]
            Self.answers[path] = left
            return (status, Self.picture)
        }
        guard status > 0 else { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)); return }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: status == 200 ? data : Data("no".utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

@MainActor @Suite(.serialized)
struct PictureTests {
    private let red = UIGraphicsImageRenderer(size: CGSize(width: 20, height: 30)).pngData { UIColor.red.setFill(); $0.fill(CGRect(x: 0, y: 0, width: 20, height: 30)) }
    private func url(_ path: String) -> URL { URL(string: "https://pictures.test\(path)")! }

    init() {
        let settings = URLSessionConfiguration.ephemeral
        settings.protocolClasses = [FakeServer.self]
        Pictures.session = URLSession(configuration: settings)
    }

    @Test func aPictureSeenIsKept() async throws {
        FakeServer.set("/kept", [200], red)
        #expect(Pictures.kept(url("/kept")) == nil)
        _ = try await Pictures.load(url("/kept"))
        #expect(Pictures.kept(url("/kept")) != nil)
        _ = try await Pictures.load(url("/kept"))
        #expect(FakeServer.count("/kept") == 1)
    }

    @Test func aSavedCopyNeverGoesOnline() async throws {
        FakeServer.set("/small", [200], red)
        #expect(await Pictures.saved(url("/small")) == nil)
        #expect(FakeServer.count("/small") == 0)
        _ = try await Pictures.load(url("/small"))
        #expect(await Pictures.saved(url("/small")) != nil)
        #expect(FakeServer.count("/small") == 1)
    }

    @Test func missingIsToldFromUnreachable() async {
        FakeServer.set("/gone", [404], red)
        await #expect(throws: Pictures.Missing.self) { try await Pictures.load(url("/gone")) }
        FakeServer.set("/broken", [200], Data("not a picture".utf8))
        await #expect(throws: Pictures.Missing.self) { try await Pictures.load(url("/broken")) }
        FakeServer.set("/busy", [503], red)
        await #expect(throws: URLError.self) { try await Pictures.load(url("/busy")) }
        FakeServer.set("/offline", [0], red)
        await #expect(throws: URLError.self) { try await Pictures.load(url("/offline")) }
    }

    /// As when the connection comes back while a poster is on screen.
    @Test func onScreenItIsTriedAgain() async throws {
        FakeServer.set("/later", [0, 503, 200], red)
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 40, height: 60))
        window.windowScene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        window.rootViewController = UIHostingController(rootView: Picture(url: url("/later")) { Color.blue }.frame(width: 40, height: 60).ignoresSafeArea())
        window.isHidden = false
        defer { window.isHidden = true }
        for _ in 0..<120 where Pictures.kept(url("/later")) == nil { try await Task.sleep(for: .milliseconds(100)) }
        #expect(FakeServer.count("/later") == 3)
        #expect(Pictures.kept(url("/later")) != nil)
    }
}
