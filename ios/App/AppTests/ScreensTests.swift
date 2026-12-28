import XCTest

@MainActor
final class ScreensTests: XCTestCase {
    private let play = "document.querySelector('.ride-play')?.textContent.trim()"
    /// Controls and tiles of the ride screen that are cut off or outside the display.
    private let cutOff = """
        [...document.querySelectorAll('.ride-tile, .ride-power, .ride-chart, .ride-status, .ride button')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 ||
              r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
          }).map((e) => {
            const r = e.getBoundingClientRect();
            return `${e.className} "${e.textContent}" ${e.scrollWidth}×${e.scrollHeight} in ` +
              `${e.clientWidth}×${e.clientHeight} at ${[r.left, r.top, r.right, r.bottom].map(Math.round)} of ${innerWidth}×${innerHeight}`;
          }).join('; ')
        """

    func testEveryTabFitsBothWays() async throws {
        let app = try await AppScreen()
        try await tabsFit(app, last: "Devices", "")
        try await app.space(true)
        try await tabsFit(app, last: "Ship", " in space")
        try await app.space(false)
    }

    private func tabsFit(_ app: AppScreen, last: String, _ space: String) async throws {
        for landscape in [false, true] {
            try await app.turn(landscape: landscape)
            for tab in ["Today", "Library", "Calendar", "Plan", last] {
                let button = "[...document.querySelectorAll('.nav-bar button')].find((b) => b.textContent.includes('\(tab)'))"
                try await app.waitFor("Boolean(\(button))", "true")
                try await app.run("\(button).click()")
                try await app.waitFor("document.querySelector('h1')?.textContent", tab)
                // The Plan tab asks step by step first.
                try await app.run("document.querySelector('.welcome .icon-button')?.click()")
                try await app.waitFor("Boolean(document.querySelector('.welcome'))", "false")
                let place = tab + (landscape ? " landscape" : " portrait") + space
                try await app.picture(place)
                let wide = try await app.value("Math.max(0, document.documentElement.scrollWidth - innerWidth)")
                XCTAssertEqual(wide, "0", "\(place) scrolls sideways")
                for element in ["h1", ".nav-bar button:first-child .nav-pill", ".nav-bar button:last-child .nav-pill"] {
                    let clear = try await app.clear(element)
                    XCTAssertTrue(clear, "\(place): \(element) is under the edge of the screen")
                }
            }
        }
        try await app.turn(landscape: false)
    }

    func testARideTurnsAndPausesWhenTheRiderLeaves() async throws {
        let app = try await AppScreen()
        try await app.restart()
        try await app.turn(landscape: false)
        try await app.startRide()
        XCTAssertTrue(UIApplication.shared.isIdleTimerDisabled, "The screen could go off")
        XCTAssertEqual(app.window.rootViewController?.prefersStatusBarHidden, true)
        XCTAssertEqual(app.window.rootViewController?.preferredScreenEdgesDeferringSystemGestures, [.top, .bottom])
        for landscape in [false, true] {
            try await app.turn(landscape: landscape)
            // The buttons slide away while riding. A touch brings them back.
            try await app.run("document.dispatchEvent(new PointerEvent('pointerdown'))")
            try await AppScreen.sleep(0.5)
            let hidden = try await app.value(cutOff)
            XCTAssertEqual(hidden, "")
            try await app.picture(landscape ? "Ride landscape" : "Ride portrait")
        }
        try await app.turn(landscape: false)
        try await app.waitFor(play, "Pause")

        // Looking at the notifications is not leaving.
        let center = NotificationCenter.default
        center.post(name: UIApplication.willResignActiveNotification, object: UIApplication.shared)
        center.post(name: UIApplication.didBecomeActiveNotification, object: UIApplication.shared)
        try await AppScreen.sleep(1.5)
        try await app.waitFor(play, "Pause", 1)

        center.post(name: UIApplication.didEnterBackgroundNotification, object: UIApplication.shared)
        try await app.waitFor(play, "Resume", 5)
        center.post(name: UIApplication.willEnterForegroundNotification, object: UIApplication.shared)
        try await AppScreen.sleep(2)
        // Only the rider starts it again.
        try await app.waitFor(play, "Resume", 1)
        try await app.picture("Ride paused")

        // iOS can also restart the page, when the memory runs low.
        try await app.restart()
        try await AppScreen.sleep(1)
        XCTAssertFalse(UIApplication.shared.isIdleTimerDisabled)
        XCTAssertEqual(app.window.rootViewController?.prefersStatusBarHidden, false)
    }

    func testWorkoutsComeWithTheApp() async throws {
        let app = try await AppScreen()
        let shown = "parseInt(document.querySelector('.library .menu-status')?.textContent.replace(/\\D/g, ''))"
        let catalog = { (on: Bool) in
            "localStorage.setItem('aero:profile', JSON.stringify({ ...JSON.parse(localStorage.getItem('aero:profile')), fullCatalog: \(on) }))"
        }
        try await app.restart(catalog(true))
        try await app.press("Library")
        // More than 4,000 files, packed. The same workout is listed once.
        try await app.waitFor("\(shown) > 3500", "true")
        try await app.restart(catalog(false))
        try await app.press("Library")
        // Aero's own workouts with the style variants, and rides made for this rider.
        try await app.waitFor("\(shown) > 298 && \(shown) < 1000", "true")
    }
}
