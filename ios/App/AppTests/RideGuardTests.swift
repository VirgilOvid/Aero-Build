import XCTest

/// When the trainer is released without the page. A fake stands in for Bluetooth.
final class RideGuardTests: XCTestCase {
    private final class Attempt: Release {
        let answer: (Bool) -> Void
        var cancelled = false
        init(_ answer: @escaping (Bool) -> Void) { self.answer = answer }
        func cancel() { cancelled = true }
    }

    private let lock = NSLock()
    private var tries: [Attempt] = []
    private var results: [Bool] = []
    /// What the trainer answers to each attempt. Without an answer, it stays silent.
    private var answers: [Bool] = []
    private let trainer = UUID().uuidString
    private var rider: RideGuard!

    override func setUp() {
        rider = RideGuard(
            attempt: { [self] _, queue, result in
                locked {
                    let attempt = Attempt(result)
                    tries.append(attempt)
                    if !answers.isEmpty {
                        let answer = answers.removeFirst()
                        queue.async { result(answer) }
                    }
                    return attempt
                }
            },
            result: { [self] confirmed in locked { results.append(confirmed) } }
        )
        rider.silence = 0.4
        rider.leaving = 0.2
        rider.pause = 0.05
    }

    private func locked<T>(_ work: () -> T) -> T {
        lock.lock()
        defer { lock.unlock() }
        return work()
    }

    private func after(_ seconds: Double) -> (tries: Int, results: [Bool]) {
        Thread.sleep(forTimeInterval: seconds)
        return locked { (tries.count, results) }
    }

    func testReleasesAfterSilence() {
        answers = [true]
        rider.hold(trainer)
        XCTAssertEqual(after(0.2).tries, 0)
        let end = after(0.4)
        XCTAssertEqual(end.tries, 1)
        XCTAssertEqual(end.results, [true])
    }

    func testAHeartbeatPutsItOff() {
        for _ in 0..<5 {
            rider.hold(trainer)
            XCTAssertEqual(after(0.2).tries, 0)
        }
        rider.letGo()
        XCTAssertEqual(after(0.6).tries, 0)
    }

    func testTriesThreeTimesAndSaysSo() {
        answers = [false, false, false]
        rider.hold(trainer)
        let end = after(1)
        XCTAssertEqual(end.tries, 3)
        XCTAssertEqual(end.results, [false])
    }

    func testThePageTakesOverAgain() {
        rider.hold(trainer)
        XCTAssertEqual(after(0.6).tries, 1)
        rider.hold(trainer)
        XCTAssertEqual(after(0.1).tries, 1)
        XCTAssertTrue(locked { tries[0].cancelled })
    }

    func testLeavingGivesThePageAMoment() {
        rider.hold(trainer)
        let done = expectation(description: "The page released it")
        rider.leave { outcome in
            XCTAssertEqual(outcome, .released)
            done.fulfill()
        }
        rider.letGo()
        wait(for: [done], timeout: 1)
        XCTAssertEqual(after(0.4).tries, 0)
    }

    func testLeavingReleasesEvenIfThePageGoesOn() {
        answers = [true]
        rider.hold(trainer)
        let done = expectation(description: "Released")
        rider.leave { outcome in
            XCTAssertEqual(outcome, .released)
            done.fulfill()
        }
        for _ in 0..<4 {
            rider.hold(trainer)
            Thread.sleep(forTimeInterval: 0.04)
        }
        wait(for: [done], timeout: 1)
        XCTAssertEqual(locked { tries.count }, 1)
    }

    func testAStartAfterLeavingIsReleasedToo() {
        answers = [true]
        rider.leave { XCTAssertEqual($0, .nothing) }
        rider.hold(trainer)
        XCTAssertEqual(after(0.35).results, [true])
        rider.comeBack()
        rider.hold(trainer)
        XCTAssertEqual(after(0.25).tries, 1)
        rider.letGo()
    }

    func testClosingWaitsForTheAnswer() {
        answers = [false, true]
        rider.hold(trainer)
        rider.close(within: 1)
        XCTAssertEqual(locked { results }, [true])
    }

    func testClosingEndsWithoutAnAnswer() {
        rider.hold(trainer)
        let start = Date()
        rider.close(within: 0.3)
        XCTAssertLessThan(Date().timeIntervalSince(start), 0.6)
        XCTAssertEqual(locked { tries.count }, 1)
    }

    func testNothingToRelease() {
        let start = Date()
        rider.close(within: 1)
        XCTAssertLessThan(Date().timeIntervalSince(start), 0.5)
        // An ANT+ trainer has a number, not an address on this phone.
        rider.hold("ant:12345")
        XCTAssertEqual(after(0.6).tries, 0)
    }
}
