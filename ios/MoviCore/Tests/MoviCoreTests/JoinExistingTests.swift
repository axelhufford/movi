import Foundation
import MoviCore
import Testing

@MainActor struct JoinExistingTests {
    private struct Failed: Error {}
    private final class Log { var steps: [String] = [] }

    private func run(empty: Bool? = true, signIn: Bool? = true, removes: Bool = true) async -> (result: Result<JoinExisting.Outcome, any Error>, steps: [String]) {
        let log = Log()
        let join = JoinExisting(
            isEmpty: { log.steps.append("check"); guard let empty else { throw Failed() }; return empty },
            signIn: { log.steps.append("sign in"); guard let signIn else { throw Failed() }; return signIn },
            undo: { log.steps.append("undo") },
            removeEmpty: { log.steps.append("remove"); if !removes { throw Failed() } })
        do { return (.success(try await join.run()), log.steps) } catch { return (.failure(error), log.steps) }
    }

    @Test func movesToTheExistingAccount() async throws {
        let (result, steps) = await run()
        #expect(try result.get() == .joined(cleared: true))
        #expect(steps == ["check", "sign in", "remove"])
    }

    // Ranked on another device since: removing it would lose those rankings.
    @Test func anAccountWithAProfileIsNeverRemoved() async throws {
        let (result, steps) = await run(empty: false)
        #expect(try result.get() == .inUse)
        #expect(steps == ["check"])
    }

    @Test func notKnowingIsNotEmpty() async {
        let (result, steps) = await run(empty: nil)
        #expect(throws: Failed.self) { try result.get() }
        #expect(steps == ["check"])
    }

    @Test func changingTheirMindLeavesEverything() async {
        let (result, steps) = await run(signIn: nil)
        #expect(throws: Failed.self) { try result.get() }
        #expect(steps == ["check", "sign in"])
    }

    @Test func anotherNewAccountIsUndone() async throws {
        let (result, steps) = await run(signIn: false)
        #expect(try result.get() == .notFound)
        #expect(steps == ["check", "sign in", "undo"])
    }

    @Test func aLeftoverDoesNotStopThem() async throws {
        let (result, _) = await run(removes: false)
        #expect(try result.get() == .joined(cleared: false))
    }

    @Test func proofs() {
        #expect(AccountProof(providers: ["google.com"]) == .google)
        #expect(AccountProof(providers: ["password", "google.com"]) == .password)
        #expect(AccountProof(providers: ["google.com", "apple.com", "password"]) == .apple)
        #expect(AccountProof(providers: []) == .google)
    }

    @Test func relayAddresses() {
        #expect(isRelayAddress("x7@privaterelay.appleid.com"))
        #expect(isRelayAddress("X7@PrivateRelay.AppleID.com"))
        #expect(!isRelayAddress("ann@example.test"))
        #expect(!isRelayAddress(nil))
    }
}
