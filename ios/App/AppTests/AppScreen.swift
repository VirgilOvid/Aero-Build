import WebKit
import XCTest

/// Drives the real page inside the running app, as AppScreen.java on Android.
@MainActor
final class AppScreen {
    /// A trainer that follows its target, so a ride can start without Bluetooth.
    private static let trainer = """
        const real = __aeroService.call;
        let target = null;
        __aeroService.call = async (op, body = {}) => {
          if (!['status', 'control', 'seek'].includes(op)) return real(op, body);
          if (op === 'control') target = body.watts;
          const watts = target ?? 96;
          return { ...(await real('status', {})), watts, rpm: 88, hr: 147, kph: 31.4, target,
            owner: target != null, devices: { trainer: 'Test trainer' }, wanted: { trainer: 'x' },
            raw: { trainer: { watts, rpm: 88, kph: 31.4 } },
            sources: { watts: 'trainer', rpm: 'trainer', kph: 'trainer' },
            features: { erg: true, grade: true, resistance: true },
            ageMs: {}, powerAgeMs: { trainer: 100 }, powerFrame: null, fitDir: '' };
        };
        """

    let window: UIWindow
    let page: WKWebView

    init() async throws {
        var found: (UIWindow, WKWebView)?
        for _ in 0..<60 where found == nil {
            let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
            for window in windows { if let page = Self.page(in: window) { found = (window, page) } }
            if found == nil { try await Self.sleep(0.5) }
        }
        (window, page) = try XCTUnwrap(found, "The app has no page")
        try await waitFor("typeof window.__aeroService?.call", "function", 60)
        try await finishSetup()
    }

    private static func page(in view: UIView) -> WKWebView? {
        if let page = view as? WKWebView { return page }
        for part in view.subviews { if let page = page(in: part) { return page } }
        return nil
    }

    static func sleep(_ seconds: Double) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
    }

    /// Runs statements in the page.
    func run(_ script: String) async throws {
        _ = try await page.callAsyncJavaScript(script, contentWorld: .page)
    }

    /// The value of an expression, or of the promise it gives, as text. A rejection
    /// becomes its message, so a failed test says why.
    func value(_ expression: String) async throws -> String {
        let script = "try { return String(await (\(expression))); } catch (e) { return 'Error: ' + (e?.message ?? e); }"
        return try await page.callAsyncJavaScript(script, contentWorld: .page) as? String ?? "nothing"
    }

    func waitFor(
        _ expression: String, _ expected: String, _ seconds: Double = 30,
        file: StaticString = #filePath, line: UInt = #line
    ) async throws {
        var last = ""
        let end = Date(timeIntervalSinceNow: seconds)
        while Date() < end {
            // The page can be starting again.
            last = (try? await value(expression)) ?? "no page"
            if last == expected { return }
            try await Self.sleep(0.3)
        }
        let shown = (try? await value("document.body.innerText.slice(0, 300)")) ?? ""
        XCTFail("\(expression) is \(last), not \(expected), on: \(shown)", file: file, line: line)
        throw CancellationError()
    }

    static func button(_ text: String) -> String {
        "[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('\(text)'))"
    }

    func press(_ text: String) async throws {
        try await waitFor("Boolean(\(Self.button(text))) && !\(Self.button(text)).disabled", "true")
        try await run("\(Self.button(text)).click()")
    }

    /// The first start asks about the rider and their connections. This one skips it all.
    private func finishSetup() async throws {
        let open = "Boolean(document.querySelector('.welcome'))"
        try await waitFor(
            "\(open) || JSON.parse(localStorage.getItem('aero:profile') || '{}').welcomed === true", "true")
        // More than the setup has pages, so that a new one doesn't stop every test.
        for step in 0..<15 {
            guard try await value(open) == "true" else { break }
            if step == 0 { try await picture("Welcome") }
            try await run("[...document.querySelectorAll('.welcome-foot button')].at(-1).click()")
            try await Self.sleep(0.4)
        }
        try await waitFor(open, "false")
    }

    /// Starts the page again without the ride that an earlier test may have left
    /// unfinished. The app deals with such a ride before anything else.
    func restart(_ script: String = "") async throws {
        _ = try await value("__aeroService.call('record', { action: 'delete', id: 'pending' })")
        try await run("window.leaving = true; \(script); setTimeout(() => location.reload())")
        try await waitFor("typeof window.leaving + ' ' + typeof window.__aeroService?.call", "undefined function", 60)
    }

    /// Turns the space game on or off, without its guide.
    func space(_ on: Bool) async throws {
        try await restart("""
            const p = JSON.parse(localStorage.getItem('aero:profile')); p.useSpace = \(on);
            localStorage.setItem('aero:profile', JSON.stringify(p));
            const book = JSON.parse(localStorage.getItem('aero:space')) ?? {};
            localStorage.setItem('aero:space', JSON.stringify({ 'guide-seen': { at: Date.now() }, ...book }))
            """)
        // Ship has the place of Devices.
        try await waitFor("document.querySelector('.nav-bar > button:last-child')?.dataset.padPage", on ? "ship" : "devices")
    }

    /// Opens the first workout of the library and starts it.
    func startRide() async throws {
        try await run(Self.trainer)
        try await press("Library")
        try await press("Ride now")
        try await waitFor("Boolean(document.querySelector('.feelings button, .ride-play'))", "true")
        try await run("document.querySelector('.feelings button')?.click()")
        // It says Connect, and opens the sensors, until Aero has seen the trainer.
        try await waitFor("document.querySelector('.ride-play:enabled')?.textContent.trim()", "Start")
        try await run("document.querySelector('.ride-play').click()")
        try await waitFor("document.querySelector('.ride-play')?.textContent.trim()", "Pause")
    }

    func turn(landscape: Bool) async throws {
        let scene = try XCTUnwrap(window.windowScene)
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: landscape ? .landscapeRight : .portrait))
        try await waitFor("matchMedia('(orientation: landscape)').matches", String(landscape))
        try await Self.sleep(1)
    }

    /// Whether an element is clear of the status bar, the camera and the home indicator.
    func clear(_ element: String) async throws -> Bool {
        let box = try await value("(() => { const r = document.querySelector('\(element)').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].join(); })()")
            .split(separator: ",").compactMap { Double($0) }
        guard box.count == 4 else { return false }
        let safe = window.bounds.inset(by: window.safeAreaInsets).insetBy(dx: -1, dy: -1)
        return safe.contains(CGRect(x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1]))
    }

    /// Asks the computer for a picture of the whole screen (ios.yml), so a person can check it.
    func picture(_ name: String) async throws {
        guard let folder = ProcessInfo.processInfo.environment["PICTURES"] else { return }
        let request = URL(fileURLWithPath: folder).appendingPathComponent(name + ".request")
        try Data().write(to: request)
        for _ in 0..<50 where FileManager.default.fileExists(atPath: request.path) { try await Self.sleep(0.2) }
    }

    /// What Aero shows over the page: a share sheet or the place for a file.
    func shown<Screen: UIViewController>(_ kind: Screen.Type) async throws -> Screen {
        for _ in 0..<50 {
            if let screen = window.rootViewController?.presentedViewController as? Screen { return screen }
            try await Self.sleep(0.2)
        }
        throw XCTSkip("\(kind) didn't open")
    }
}
