import Capacitor
import UIKit

/// Files that leave the app. The page writes one into the cache, piece by piece,
/// and then the rider shares it or picks a place to keep it.
@objc(FilesPlugin)
final class FilesPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "FilesPlugin"
    let jsName = "AeroFiles"
    let pluginMethods: [CAPPluginMethod] = ["write", "share", "save"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)!
    }

    /// An app that receives a file may read it some time after the share sheet closes.
    private static let keep: TimeInterval = 60 * 60
    private let files = FileManager.default
    private var saving: CAPPluginCall?

    override func load() {
        clean()
    }

    private var folder: URL {
        files.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("exports", isDirectory: true)
    }

    /// The name only, so a page can't reach the app's other files.
    private func file(_ call: CAPPluginCall) -> URL {
        let name = (call.getString("name", "") as NSString).lastPathComponent
        return folder.appendingPathComponent(name.isEmpty || name == "/" || name.hasPrefix(".") ? "Aero" : name)
    }

    private func clean() {
        let limit = Date(timeIntervalSinceNow: -Self.keep)
        let old = try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey])
        for file in old ?? [] {
            let changed = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            if (changed ?? .distantPast) < limit { try? files.removeItem(at: file) }
        }
    }

    @objc func write(_ call: CAPPluginCall) {
        let file = file(call)
        do {
            guard let data = Data(base64Encoded: call.getString("data", "")) else { throw CocoaError(.fileWriteUnknown) }
            if call.getBool("first", false) {
                clean()
                try files.createDirectory(at: folder, withIntermediateDirectories: true)
                try data.write(to: file, options: .atomic)
            } else {
                let end = try FileHandle(forWritingTo: file)
                defer { try? end.close() }
                try end.seekToEnd()
                try end.write(contentsOf: data)
            }
            call.resolve()
        } catch {
            try? files.removeItem(at: file)
            call.reject("Could not write the file. Check the free space on this device.")
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        let file = file(call)
        DispatchQueue.main.async {
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            // An iPad shows it as a popover, which needs a place.
            self.setCenteredPopover(sheet)
            self.bridge?.viewController?.present(sheet, animated: true)
            call.resolve()
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        let file = file(call)
        DispatchQueue.main.async {
            guard self.files.fileExists(atPath: file.path) else { return call.reject("Could not save the file") }
            self.answer(false)
            self.saving = call
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        answer(true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        answer(false)
    }

    private func answer(_ saved: Bool) {
        guard let saving else { return }
        self.saving = nil
        if saved { try? files.removeItem(at: file(saving)) }
        saving.resolve(["saved": saved])
    }
}
