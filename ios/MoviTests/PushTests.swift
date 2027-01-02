import Foundation
import Testing
@testable import Movi

@MainActor
struct PushTests {
    /// iOS closes the app if it's answered from any other thread.
    @Test func aTapIsAnsweredOnTheMainThread() async {
        let push = Push(isAvailable: false), link = URL(string: "https://movirank.com/movie/949")
        let (wasMain, opened) = await withCheckedContinuation { answer in
            DispatchQueue.global().async {
                push.tapped(link) { answer.resume(returning: (pthread_main_np() == 1, push.opened)) }
            }
        }
        #expect(wasMain)
        #expect(opened == link)
    }
}
