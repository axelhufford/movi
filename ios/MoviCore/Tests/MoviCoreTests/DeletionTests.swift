import Testing
@testable import MoviCore

/// A pretend account. `fails` names steps that fail; "erase answer" loses only the answer.
@MainActor private final class FakeAccount {
    struct Failed: Error {}
    var log: [String] = []
    var data = true, posts = true, login = true, lists = true, syncing = true
    var fails: Set<String>

    init(_ fails: String...) { self.fails = Set(fails) }

    private func step(_ name: String) throws {
        log.append(name)
        if fails.contains(name) { throw Failed() }
    }

    var deletion: AccountDeletion {
        AccountDeletion(
            reauthenticate: { try self.step("reauthenticate") },
            pause: { self.log.append("pause"); self.syncing = false },
            sweep: {
                try self.step("sweep")
                self.posts = false
            },
            erase: {
                try self.step("erase")
                self.data = false
                if self.fails.contains("erase answer") { throw Failed() }
            },
            isErased: { try self.step("isErased"); return !self.data },
            removeLogin: { try self.step("removeLogin"); self.login = false },
            forget: { self.log.append("forget"); self.lists = false },
            resume: { self.log.append("resume"); self.syncing = true })
    }
}

@MainActor struct DeletionTests {
    @Test func everythingGoesInOrder() async throws {
        let a = FakeAccount()
        #expect(try await a.deletion.run() == .deleted)
        #expect(a.log == ["reauthenticate", "pause", "erase", "forget", "sweep", "removeLogin"])
        #expect(!a.data && !a.posts && !a.login && !a.lists)
    }

    @Test func notProvingItsThemChangesNothing() async {
        let a = FakeAccount("reauthenticate")
        await #expect(throws: FakeAccount.Failed.self) { try await a.deletion.run() }
        #expect(a.log == ["reauthenticate"])
        #expect(a.data && a.posts && a.login && a.lists && a.syncing)
    }

    @Test func untilTheCommitNothingIsTouched() async throws {
        let a = FakeAccount("erase")
        await #expect(throws: FakeAccount.Failed.self) { try await a.deletion.run() }
        #expect(a.data && a.posts && a.login && a.lists && a.syncing)
        // Trying again works.
        a.fails = []
        #expect(try await a.deletion.run() == .deleted)
    }

    @Test func anAnswerLostOnTheWayIsFoundOut() async throws {
        let a = FakeAccount("erase answer")
        #expect(try await a.deletion.run() == .deleted)
        #expect(!a.data && !a.login && !a.lists)
    }

    @Test func anAnswerLostAndThenNoConnectionKeepsTheLists() async throws {
        let a = FakeAccount("erase answer", "isErased")
        await #expect(throws: FakeAccount.Failed.self) { try await a.deletion.run() }
        #expect(!a.data && a.login && a.lists && a.syncing)
        a.fails = []
        #expect(try await a.deletion.finishIfStarted() == .deleted)
        #expect(!a.login && !a.posts && a.lists)
    }

    @Test func anotherPhoneThatFinishesItKeepsItsLists() async throws {
        let there = FakeAccount()
        there.data = false
        #expect(try await there.deletion.finishIfStarted() == .deleted)
        #expect(there.lists && !there.log.contains("forget"))
    }

    @Test func theSignInNotGoingLeavesItUnfinished() async throws {
        let a = FakeAccount("removeLogin")
        #expect(try await a.deletion.run() == .unfinished)
        #expect(!a.data && a.login && !a.lists && !a.syncing)
        a.fails = []
        #expect(try await a.deletion.finishIfStarted() == .deleted)
        #expect(!a.login)
    }

    @Test func anythingLeftBehindHoldsTheSignIn() async throws {
        let a = FakeAccount("sweep")
        #expect(try await a.deletion.run() == .unfinished)
        #expect(!a.data && a.posts && a.login && !a.lists)
        a.fails = []
        #expect(try await a.deletion.finishIfStarted() == .deleted)
        #expect(!a.posts && !a.login)
    }

    @Test func signingInToAnOrdinaryAccountDoesNothing() async throws {
        let a = FakeAccount()
        #expect(try await a.deletion.finishIfStarted() == nil)
        #expect(a.log == ["isErased"])
        let b = FakeAccount("isErased") // couldn't tell: nothing is touched
        await #expect(throws: FakeAccount.Failed.self) { try await b.deletion.finishIfStarted() }
        #expect(b.data && b.posts && b.login && b.lists && b.syncing)
    }

    @Test func whatHasToBeTyped() {
        #expect(deletionPhrase("ann") == "ann")
        #expect(deletionPhrase(nil) == "DELETE" && deletionPhrase("") == "DELETE")
        for ok in ["ann", "@ann", " Ann "] { #expect(confirmsDeletion(ok, "ann"), "\(ok)") }
        for bad in ["", "an", "ann2", "DELETE", "bob"] { #expect(!confirmsDeletion(bad, "ann"), "\(bad)") }
        #expect(confirmsDeletion(" DELETE ", nil))
        for bad in ["", "delete", "yes", "nil"] { #expect(!confirmsDeletion(bad, nil), "\(bad)") }
    }
}
