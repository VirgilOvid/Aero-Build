import Network
import XCTest

/// The native parts, through the page, as the screens use them.
@MainActor
final class PluginTests: XCTestCase {
    func testKeysStayInTheKeychain() async throws {
        let app = try await AppScreen()
        let saved = "window.aero.secrets().then((d) => d.intervals)"
        try await app.waitFor("window.aero.save({ intervals: 'sample-key-é' }).then(() => \(saved))", "sample-key-é")
        try await app.waitFor("Capacitor.Plugins.KeyVault.get({ name: 'sync' }).then((d) => d.value)", "null")
        try await app.waitFor("Object.values(localStorage).join().includes('sample-key')", "false")
        var item: CFTypeRef?
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: "credentials",
            kSecReturnAttributes as String: true
        ]
        XCTAssertEqual(SecItemCopyMatching(query as CFDictionary, &item), errSecSuccess)
        XCTAssertEqual(
            (item as? [String: Any])?[kSecAttrAccessible as String] as? String,
            kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
        try await app.waitFor("window.aero.save(null).then(() => \(saved))", "undefined")
        XCTAssertEqual(SecItemCopyMatching(query as CFDictionary, nil), errSecItemNotFound)
    }

    func testAFileIsWrittenSharedAndSaved() async throws {
        let app = try await AppScreen()
        let files = FileManager.default
        let folder = files.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("exports")
        let file = folder.appendingPathComponent("Device test.fit")
        // Longer than one piece, so this also proves the order of the pieces.
        let written = "window.aero.exportFile('Device test.fit', new Uint8Array(1000000).map((_, i) => (i * 31) % 251)).then(() => 'written')"
        try await app.waitFor(written, "written")
        XCTAssertEqual(try Data(contentsOf: file), Data((0..<1_000_000).map { UInt8(($0 * 31) % 251) }))

        try await app.waitFor("window.aero.shareFile('Device test.fit').then(() => 'shared')", "shared")
        let sheet = try await app.shown(UIActivityViewController.self)
        try await app.picture("Share")
        sheet.dismiss(animated: false)
        try await AppScreen.sleep(1)

        for (saved, answer) in [
            ("false", { (picker: UIDocumentPickerViewController) in picker.delegate?.documentPickerWasCancelled?(picker) }),
            ("true", { (picker: UIDocumentPickerViewController) in picker.delegate?.documentPicker?(picker, didPickDocumentsAt: []) })
        ] {
            try await app.run("window.saved = null; window.aero.saveFile('Device test.fit').then((r) => (window.saved = r.saved))")
            let picker = try await app.shown(UIDocumentPickerViewController.self)
            try await app.picture("Save")
            answer(picker)
            picker.dismiss(animated: false)
            try await app.waitFor("window.saved", saved)
            XCTAssertEqual(files.fileExists(atPath: file.path), saved == "false")
            try await AppScreen.sleep(1)
        }
    }

    /// Against sync.py on the Mac that runs the simulator (tests/sync_server.py).
    func testSyncsOnlyWithTheComputerItPairedWith() async throws {
        guard let host = ProcessInfo.processInfo.environment["COMPUTER"] else { throw XCTSkip("No computer") }
        let app = try await AppScreen()
        let result = ".then((r) => [r.received, r.sent, r.skipped].join())"
        let pair = { (code: String) in "aero.sync.pair('\(host)', '\(code)')" }
        try await app.waitFor(pair("0000-0000-0000"), "Error: That code isn’t right", 60)
        try await app.waitFor(pair("test-code-1234") + ".then((c) => c.host)", host)
        try await app.run("""
            await __aeroService.call('record', { action: 'finish', id: 'from-the-phone', data: {
              samples: Array.from({ length: 3600 }, (_, s) => [1782100000000 + s * 1000, 150 + s % 50, 140, 90, 30]),
              workout: null, log: { id: 'from-the-phone', name: 'From the phone', dateLabel: '2026-06-22',
              start: 1782100000000, seconds: 3600 } } })
            """)
        let first = try await app.value("aero.sync.run()" + result)
        XCTAssertEqual(first, "1,1,0")
        let again = try await app.value("aero.sync.run()" + result)
        XCTAssertEqual(again, "0,0,0")
        let samples = try await app.value(
            "__aeroService.call('record', { action: 'get', id: 'from-the-computer' }).then((r) => r.samples.length)")
        XCTAssertEqual(samples, "3600")

        // Another certificate at the same address. Nothing may reach it.
        try await app.run("""
            const c = JSON.parse(localStorage.getItem('aero:sync'));
            localStorage.setItem('aero:sync', JSON.stringify({ ...c, fingerprint: '0'.repeat(64) }))
            """)
        let other = try await app.value("aero.sync.run()")
        XCTAssertEqual(other, "Error: This isn’t the paired computer. Disconnect, then pair again.")
        for id in ["from-the-phone", "from-the-computer"] {
            _ = try await app.value("__aeroService.call('record', { action: 'delete', id: '\(id)' })")
        }
        try await app.run("localStorage.removeItem('aero:sync')")
    }

    func testTheCoachAsksThisPhoneAndNeverFollowsARedirect() async throws {
        let server = try await ModelServer()
        let app = try await AppScreen()
        let ask = { (path: String) in
            "__aeroService.call('coach', { provider: 'Compatible', model: 'own', key: 'sample-key'," +
                " note: 'easy', endpoint: 'http://127.0.0.1:\(server.port)\(path)' })"
        }
        let answer = try await app.value(ask("/v1/") + ".then((d) => d.model + d.minutes + d.focus)")
        XCTAssertEqual(answer, "own45over")
        XCTAssertTrue(server.heads[0].contains("Authorization: Bearer sample-key"), server.heads[0])
        let moved = try await app.value(ask("/moved"))
        XCTAssertTrue(moved.contains("HTTP 302"), moved)
        XCTAssertEqual(server.heads.count, 2)
    }
}

/// A model server on this phone. It answers every address except /moved with 45 minutes.
@MainActor
private final class ModelServer {
    private(set) var heads: [String] = []
    private let listener: NWListener
    var port: UInt16 { listener.port?.rawValue ?? 0 }

    init() async throws {
        listener = try NWListener(using: .tcp)
        listener.newConnectionHandler = { [weak self] connection in
            MainActor.assumeIsolated { self?.serve(connection) }
        }
        listener.start(queue: .main)
        for _ in 0..<50 where port == 0 { try await AppScreen.sleep(0.1) }
    }

    private func serve(_ connection: NWConnection) {
        connection.start(queue: .main)
        read(connection, Data())
    }

    private func read(_ connection: NWConnection, _ before: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, done, _ in
            MainActor.assumeIsolated {
                let all = before + (data ?? Data())
                let text = String(decoding: all, as: UTF8.self)
                guard let end = text.range(of: "\r\n\r\n") else { return done ? () : self.read(connection, all) }
                let head = String(text[..<end.lowerBound])
                let length = head.split(separator: "\r\n")
                    .first { $0.lowercased().hasPrefix("content-length:") }
                    .flatMap { Int($0.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) } ?? 0
                if text[end.upperBound...].utf8.count < length && !done { return self.read(connection, all) }
                self.heads.append(head)
                self.answer(connection, moved: head.hasPrefix("POST /moved"))
            }
        }
    }

    private func answer(_ connection: NWConnection, moved: Bool) {
        let body = moved ? "" :
            #"{"choices":[{"message":{"content":"{\"minutes\":45,\"focus\":\"over\"}"}}]}"#
        let head = moved
            ? "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:\(port)/elsewhere\r\n"
            : "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
        let all = head + "Connection: close\r\nContent-Length: \(body.utf8.count)\r\n\r\n" + body
        connection.send(content: Data(all.utf8), completion: .contentProcessed { _ in connection.cancel() })
    }
}
