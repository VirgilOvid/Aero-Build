import Foundation

/// One attempt to release the trainer.
protocol Release {
    func cancel()
}

/// The last line of defence for the rider, as RideGuard.java on Android. The page
/// releases the trainer itself after 4 seconds without a workout heartbeat. If the
/// page stops responding altogether, a trainer in ERG would hold its last target.
/// This class then releases it without the page.
///
/// iOS also stops the page soon after the rider leaves Aero. Then the page gets
/// only a moment.
final class RideGuard {
    enum Outcome {
        /// No trainer was held.
        case nothing
        /// The trainer confirmed it, to the page or to this class.
        case released
        case unknown
    }

    typealias Attempt = (_ trainer: UUID, _ queue: DispatchQueue, _ result: @escaping (Bool) -> Void) -> Release

    /// Leaves the page time for its own 4-second watchdog and a 3-second command.
    var silence = 8.0
    /// iOS gives an app about 30 seconds after the rider has left. All attempts fit in.
    var leaving = 2.0
    var pause = 1.0
    static let attempts = 3

    private let queue = DispatchQueue(label: "app.aero.trainer.guard", qos: .userInitiated)
    private let attempt: Attempt
    private let result: (Bool) -> Void
    private var trainer: UUID?
    private var release: Release?
    private var timer: DispatchWorkItem?
    private var away = false
    private var outcome = Outcome.nothing
    private var waiting: [(Outcome) -> Void] = []

    /// The result says whether the trainer confirmed a release by this class.
    init(attempt: @escaping Attempt, result: @escaping (Bool) -> Void) {
        self.attempt = attempt
        self.result = result
    }

    /// The page is alive and controls this trainer. Call at every heartbeat.
    func hold(_ address: String) {
        queue.async { [self] in
            // A page that goes on after the rider has left can't put off the release.
            if away && busy { return }
            clear()
            guard let trainer = UUID(uuidString: address) else { return }
            self.trainer = trainer
            wait(away ? leaving : silence) { [self] in releaseNow() }
        }
    }

    /// The trainer is released, or its rider has started a new command.
    func letGo() {
        queue.async { [self] in
            if busy { outcome = .released }
            clear()
            settle()
        }
    }

    /// The rider has left Aero. The answer comes when no trainer is held any more.
    func leave(_ done: @escaping (Outcome) -> Void) {
        queue.async { [self] in
            away = true
            outcome = .nothing
            waiting.append(done)
            if trainer != nil { wait(leaving) { [self] in releaseNow() } }
            settle()
        }
    }

    func comeBack() {
        queue.async { [self] in
            away = false
        }
    }

    /// Aero is closing. Blocks until the trainer has answered or the time is up.
    func close(within limit: TimeInterval) {
        let done = DispatchSemaphore(value: 0)
        queue.async { [self] in
            waiting.append { _ in done.signal() }
            releaseNow()
            settle()
        }
        _ = done.wait(timeout: .now() + limit)
    }

    private var busy: Bool { trainer != nil || release != nil || timer != nil }

    private func clear() {
        trainer = nil
        timer?.cancel()
        timer = nil
        release?.cancel()
        release = nil
    }

    private func settle() {
        guard !busy else { return }
        let done = waiting
        waiting = []
        for work in done { work(outcome) }
    }

    private func wait(_ seconds: TimeInterval, _ work: @escaping () -> Void) {
        timer?.cancel()
        let timer = DispatchWorkItem { [weak self] in
            self?.timer = nil
            work()
        }
        self.timer = timer
        queue.asyncAfter(deadline: .now() + seconds, execute: timer)
    }

    private func releaseNow() {
        guard let trainer else { return }
        timer?.cancel()
        timer = nil
        self.trainer = nil
        tryRelease(trainer, left: Self.attempts)
    }

    private func tryRelease(_ trainer: UUID, left: Int) {
        release = attempt(trainer, queue) { [weak self] confirmed in
            guard let self else { return }
            release = nil
            if !confirmed && left > 1 {
                wait(pause) { [weak self] in self?.tryRelease(trainer, left: left - 1) }
                return
            }
            outcome = confirmed ? .released : .unknown
            result(confirmed)
            settle()
        }
    }
}
